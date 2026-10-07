"""Dò vùng chữ (chỉ detection) bằng PP-OCRv5 mobile det dạng ONNX + hậu xử lý DB.

Thay cho PaddleOCR/PaddlePaddle (nặng, khó cài trên macOS arm64) — xem plan GĐ2.
"""
from pathlib import Path

import cv2
import numpy as np

Box = tuple[int, int, int, int]  # x, y, w, h

_MEAN = np.array([0.485, 0.456, 0.406], np.float32)
_STD = np.array([0.229, 0.224, 0.225], np.float32)


def db_postprocess(prob: np.ndarray, thresh: float = 0.3, box_thresh: float = 0.5,
                   unclip_ratio: float = 1.6, min_size: int = 3) -> list[Box]:
    """prob: HxW xác suất "là chữ" ∈ [0,1] → các hộp (đã nới theo DB unclip) trong toạ độ của prob."""
    h, w = prob.shape
    binary = (prob > thresh).astype(np.uint8)
    contours, _ = cv2.findContours(binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    boxes: list[Box] = []
    for c in contours:
        x, y, bw, bh = cv2.boundingRect(c)
        if min(bw, bh) < min_size:
            continue
        m = np.zeros((bh, bw), np.uint8)
        cv2.drawContours(m, [c - [x, y]], -1, 1, thickness=-1)
        if m.sum() == 0 or float(prob[y:y + bh, x:x + bw][m > 0].mean()) < box_thresh:
            continue
        area, perim = cv2.contourArea(c), cv2.arcLength(c, True)
        d = int(round(area * unclip_ratio / perim)) if perim > 0 else 0
        x0, y0 = max(0, x - d), max(0, y - d)
        x1, y1 = min(w, x + bw + d), min(h, y + bh + d)
        boxes.append((x0, y0, x1 - x0, y1 - y0))
    return boxes


class TextDetector:
    def __init__(self, model_path: Path, max_side: int = 960):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        self._sess = ort.InferenceSession(str(model_path), opts, providers=["CPUExecutionProvider"])
        self._input = self._sess.get_inputs()[0].name
        self.max_side = max_side

    def _prepare(self, img: np.ndarray) -> tuple[np.ndarray, float, float]:
        h, w = img.shape[:2]
        s = min(1.0, self.max_side / max(h, w))
        nh, nw = max(32, int(round(h * s / 32)) * 32), max(32, int(round(w * s / 32)) * 32)
        x = cv2.resize(img, (nw, nh)).astype(np.float32) / 255.0
        x = (x - _MEAN) / _STD
        return x.transpose(2, 0, 1)[None], w / nw, h / nh

    def detect(self, img_bgr: np.ndarray) -> list[Box]:
        """Hộp chữ (toạ độ ảnh gốc) trong ảnh BGR."""
        if img_bgr.size == 0:
            return []
        x, sx, sy = self._prepare(img_bgr)
        prob = self._sess.run(None, {self._input: x})[0][0, 0]
        H, W = img_bgr.shape[:2]
        out = []
        for bx, by, bw, bh in db_postprocess(prob):
            x0, y0 = int(bx * sx), int(by * sy)
            x1, y1 = min(W, int(np.ceil((bx + bw) * sx))), min(H, int(np.ceil((by + bh) * sy)))
            if x1 > x0 and y1 > y0:
                out.append((x0, y0, x1 - x0, y1 - y0))
        return out

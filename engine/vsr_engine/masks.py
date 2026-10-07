import base64

import cv2
import numpy as np

from vsr_engine.errors import EngineError
from vsr_engine.project import Region

Box = tuple[int, int, int, int]


def active_regions(regions: list[Region], t: float) -> list[Region]:
    return [r for r in regions if r.time_range is None or r.time_range[0] <= t < r.time_range[1]]


def decode_mask(b64: str, w: int, h: int) -> np.ndarray:
    """PNG base64 (cỡ bất kỳ) → mask uint8 h×w 0/255."""
    try:
        img = cv2.imdecode(np.frombuffer(base64.b64decode(b64), np.uint8), cv2.IMREAD_GRAYSCALE)
    except (ValueError, TypeError):
        img = None
    if img is None:
        raise EngineError("Mask của vùng không hợp lệ")
    if img.shape != (h, w):
        img = cv2.resize(img, (w, h), interpolation=cv2.INTER_NEAREST)
    return np.where(img > 127, 255, 0).astype(np.uint8)


def encode_mask(mask: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", mask)
    if not ok:
        raise EngineError("Không mã hoá được mask")
    return base64.b64encode(buf.tobytes()).decode()


def _rect(mask: np.ndarray, box: Box, d: int) -> None:
    h, w = mask.shape
    x, y, bw, bh = box
    x0, y0 = max(0, x - d), max(0, y - d)
    x1, y1 = min(w, x + bw + d), min(h, y + bh + d)
    if x1 > x0 and y1 > y0:
        mask[y0:y1, x0:x1] = 255


def _paste_mask(mask: np.ndarray, region: Region, d: int) -> None:
    h, w = mask.shape
    x, y, bw, bh = region.bbox
    m = decode_mask(region.mask, bw, bh)
    if d > 0:
        m = cv2.copyMakeBorder(m, d, d, d, d, cv2.BORDER_CONSTANT, value=0)
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * d + 1, 2 * d + 1)))
        x, y = x - d, y - d
    mh, mw = m.shape
    x0, y0, x1, y1 = max(0, x), max(0, y), min(w, x + mw), min(h, y + mh)
    if x1 > x0 and y1 > y0:
        mask[y0:y1, x0:x1] |= m[y0 - y:y1 - y, x0 - x:x1 - x]


def build_mask(regions: list[Region], size: tuple[int, int], dilate_px: int,
               boxes: dict[str, list[Box]] | None = None) -> np.ndarray:
    """size = (width, height). Trả về mask uint8 HxW, 255 = vùng cần xoá.

    `boxes[region_id]` (nếu có) thay bbox của region đó — dùng cho subtitle auto (hộp chữ OCR theo frame).
    """
    w, h = size
    mask = np.zeros((h, w), np.uint8)
    for r in regions:
        if boxes is not None and r.id in boxes:
            for b in boxes[r.id]:
                _rect(mask, b, dilate_px)
        elif r.mask:
            _paste_mask(mask, r, dilate_px)
        else:
            _rect(mask, r.bbox, dilate_px)
    return mask

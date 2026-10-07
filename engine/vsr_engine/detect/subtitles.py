"""Subtitle tự động: lấy mẫu OCR mỗi N frame trong bbox → hộp chữ cho từng frame."""
import bisect
from collections.abc import Iterable

import numpy as np

Box = tuple[int, int, int, int]


def _clip(b: Box, area: Box) -> Box | None:
    x0, y0 = max(b[0], area[0]), max(b[1], area[1])
    x1, y1 = min(b[0] + b[2], area[0] + area[2]), min(b[1] + b[3], area[1] + area[3])
    return (x0, y0, x1 - x0, y1 - y0) if x1 > x0 and y1 > y0 else None


def detect_text_boxes(frames: Iterable[tuple[int, np.ndarray]], detector, bbox: Box | None = None) -> dict[int, list[Box]]:
    """frames: (index, BGR). Trả {index: [hộp chữ toạ độ frame, đã cắt theo bbox]}."""
    out: dict[int, list[Box]] = {}
    for idx, frame in frames:
        if bbox is None:
            out[idx] = [tuple(map(int, b)) for b in detector.detect(frame)]
            continue
        x, y, w, h = bbox
        crop = frame[max(0, y):y + h, max(0, x):x + w]
        ox, oy = max(0, x), max(0, y)
        found = []
        for bx, by, bw, bh in detector.detect(crop):
            c = _clip((bx + ox, by + oy, bw, bh), bbox)
            if c:
                found.append(c)
        out[idx] = found
    return out


class SubtitleTrack:
    """Nội suy hộp chữ giữa các frame mẫu: frame i dùng hộp của mẫu gần trước ∪ mẫu gần sau."""

    def __init__(self, samples: dict[int, list[Box]], step: int):
        self.samples = samples
        self.keys = sorted(samples)
        self.step = max(1, step)

    def boxes_at(self, i: int) -> list[Box]:
        if not self.keys:
            return []
        out: list[Box] = []
        k = bisect.bisect_right(self.keys, i)
        if k > 0 and i - self.keys[k - 1] <= 2 * self.step:
            out += self.samples[self.keys[k - 1]]
        if k < len(self.keys) and self.keys[k] != i and self.keys[k] - i <= 2 * self.step:
            out += self.samples[self.keys[k]]
        return out

    def has_text(self, i: int) -> bool:
        return bool(self.boxes_at(i))


def suggest_subtitle_bbox(samples: dict[int, list[Box]], width: int, height: int,
                          min_ratio: float = 0.2, cell: int = 8) -> Box | None:
    """Vùng phụ đề đề xuất: điểm có chữ ở ≥ min_ratio số mẫu có chữ; ưu tiên nửa dưới khung hình."""
    with_text = [b for b in samples.values() if b]
    if not with_text:
        return None
    gw, gh = max(1, width // cell), max(1, height // cell)
    heat = np.zeros((gh, gw), np.int32)
    for boxes in with_text:
        m = np.zeros((gh, gw), bool)
        for x, y, w, h in boxes:
            m[y // cell:(y + h + cell - 1) // cell, x // cell:(x + w + cell - 1) // cell] = True
        heat += m
    hot = heat >= max(1, int(np.ceil(min_ratio * len(with_text))))
    lower = hot.copy()
    lower[: gh // 2] = False
    if lower.any():
        hot = lower
    if not hot.any():
        return None
    ys, xs = np.nonzero(hot)
    pad = max(2, height // 50)
    x0, y0 = max(0, xs.min() * cell - pad), max(0, ys.min() * cell - pad)
    x1, y1 = min(width, (xs.max() + 1) * cell + pad), min(height, (ys.max() + 1) * cell + pad)
    return (int(x0), int(y0), int(x1 - x0), int(y1 - y0))

import numpy as np

from vsr_engine.project import Region


def active_regions(regions: list[Region], t: float) -> list[Region]:
    return [r for r in regions if r.time_range is None or r.time_range[0] <= t < r.time_range[1]]


def build_mask(regions: list[Region], size: tuple[int, int], dilate_px: int) -> np.ndarray:
    """size = (width, height). Trả về mask uint8 HxW, 255 = vùng cần xoá."""
    w, h = size
    mask = np.zeros((h, w), np.uint8)
    for r in regions:
        x, y, bw, bh = r.bbox
        x0, y0 = max(0, x - dilate_px), max(0, y - dilate_px)
        x1, y1 = min(w, x + bw + dilate_px), min(h, y + bh + dilate_px)
        if x1 > x0 and y1 > y0:
            mask[y0:y1, x0:x1] = 255
    return mask

"""'Tinh chỉnh' logo tĩnh: pixel logo gần như không đổi theo thời gian trong khi nền thay đổi."""
import cv2
import numpy as np


def refine_logo_mask(crops: np.ndarray, min_contrast: float = 6.0) -> np.ndarray | None:
    """crops: (k, h, w, 3) cùng vùng bbox ở k thời điểm. Trả mask (h, w) 0/255, hoặc None nếu không tách được."""
    if crops.ndim != 4 or crops.shape[0] < 3:
        return None
    gray = crops.astype(np.float32).mean(axis=3)
    std = gray.std(axis=0)
    std8 = np.clip(std * (255.0 / max(float(std.max()), 1e-6)), 0, 255).astype(np.uint8)
    thr, _ = cv2.threshold(std8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    static = std8 <= thr
    # Nền cũng gần như tĩnh → không phân biệt được logo với nền.
    if static.all() or float(std[~static].mean()) < min_contrast or float(std[static].mean()) * 2 > float(std[~static].mean()):
        return None
    mask = static.astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    keep = np.zeros_like(mask)
    min_area = max(4, int(0.005 * mask.size))
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] >= min_area:
            keep[labels == i] = 255
    coverage = float((keep > 0).mean())
    if coverage < 0.01 or coverage > 0.95:
        return None
    return cv2.dilate(keep, np.ones((3, 3), np.uint8))

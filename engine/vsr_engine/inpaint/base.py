from typing import Protocol

import numpy as np


class Inpainter(Protocol):
    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        """frames: BGR uint8 HxWx3; mask: uint8 HxW (255 = cần xoá). Trả về list cùng độ dài."""
        ...


def composite(src: np.ndarray, filled: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Chỉ lấy pixel inpaint trong mask; ngoài mask giữ nguyên frame gốc."""
    out = src.copy()
    sel = mask > 0
    out[sel] = filled[sel]
    return out

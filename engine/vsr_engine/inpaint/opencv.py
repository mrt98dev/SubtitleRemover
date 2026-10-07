import cv2
import numpy as np

from vsr_engine.inpaint.base import composite


class OpenCVInpainter:
    def __init__(self, radius: int = 3):
        self.radius = radius

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        return [composite(f, cv2.inpaint(f, mask, self.radius, cv2.INPAINT_TELEA), mask) for f in frames]

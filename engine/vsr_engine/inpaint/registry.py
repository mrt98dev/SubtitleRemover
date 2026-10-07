from pathlib import Path

from vsr_engine.config import Settings
from vsr_engine.device import DeviceInfo
from vsr_engine.errors import ModelMissing
from vsr_engine.inpaint.base import Inpainter

_BY_QUALITY = {
    "fast": {"subtitle": "sttn", "static_logo": "opencv", "moving_watermark": "opencv"},
    "balanced": {"subtitle": "sttn", "static_logo": "lama", "moving_watermark": "lama"},
    "high": {"subtitle": "propainter", "static_logo": "propainter", "moving_watermark": "propainter"},
}

MODEL_FILES = {
    "sttn": Path("sttn-det") / "sttn.pth",
    "lama": Path("big-lama") / "big-lama.pt",
    "ppocr-det": Path("ppocr-det") / "ppocrv5_mobile_det.onnx",
    "propainter": Path("propainter") / "propainter.pth",
}


def inpainter_name(quality: str, kind: str) -> str:
    return _BY_QUALITY[quality][kind]


class InpainterPool:
    """Tạo inpainter lười và cache theo tên (model nặng chỉ load một lần mỗi tiến trình)."""

    def __init__(self, settings: Settings, device: DeviceInfo):
        self.settings = settings
        self.device = device
        self._cache: dict[str, Inpainter] = {}

    def model_path(self, name: str) -> Path:
        return self.settings.models_dir / MODEL_FILES[name]

    def missing_models(self, names: set[str]) -> list[str]:
        return sorted(n for n in names if n in MODEL_FILES and not self.model_path(n).exists())

    def text_detector(self):
        """Detector OCR (PP-OCRv5 det ONNX), cache như inpainter."""
        if "ppocr-det" not in self._cache:
            if self.missing_models({"ppocr-det"}):
                raise ModelMissing(f"Thiếu model OCR tại {self.model_path('ppocr-det')}")
            from vsr_engine.detect.ocr import TextDetector

            self._cache["ppocr-det"] = TextDetector(self.model_path("ppocr-det"))
        return self._cache["ppocr-det"]

    def get(self, name: str) -> Inpainter:
        if name not in self._cache:
            self._cache[name] = self._create(name)
        return self._cache[name]

    def _create(self, name: str) -> Inpainter:
        if name == "opencv":
            from vsr_engine.inpaint.opencv import OpenCVInpainter

            return OpenCVInpainter()
        if self.missing_models({name}):
            raise ModelMissing(f"Thiếu model '{name}' tại {self.model_path(name)}")
        if name == "sttn":
            from vsr_engine.inpaint.sttn import SttnInpainter

            return SttnInpainter(self.model_path(name), self.device.torch_device)
        if name == "lama":
            from vsr_engine.inpaint.lama import LamaInpainter

            # Upstream: LAMA (torch.jit) chỉ chạy CUDA/MPS, DirectML dùng CPU.
            dev = self.device.torch_device if self.device.kind in ("cuda", "mps") else "cpu"
            return LamaInpainter(self.model_path(name), dev)
        if name == "propainter":
            from vsr_engine.inpaint.propainter import ProPainterInpainter
            dev = self.device.torch_device if self.device.kind in ("cuda", "mps") else "cpu"
            return ProPainterInpainter(self.model_path(name), dev)
        raise ValueError(f"Inpainter không xác định: {name}")

import os
import shutil
import sys
from dataclasses import dataclass, field, replace
from pathlib import Path

from vsr_engine.errors import EngineError

_EXE = ".exe" if sys.platform == "win32" else ""


def _bundled_dir() -> Path:
    # PyInstaller (GĐ1) giải nén vào sys._MEIPASS; dev mode không có.
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent)) / "bin"


def find_tool(name: str) -> str:
    """Tìm ffmpeg/ffprobe: env VSR_<NAME> → thư mục bundled → PATH."""
    env = os.environ.get(f"VSR_{name.upper()}")
    if env and Path(env).exists():
        return env
    bundled = _bundled_dir() / f"{name}{_EXE}"
    if bundled.exists():
        return str(bundled)
    found = shutil.which(name)
    if found:
        return found
    raise EngineError(f"Không tìm thấy {name}. Cài ffmpeg hoặc đặt biến VSR_{name.upper()}.")


def default_models_dir() -> Path:
    env = os.environ.get("VSR_MODELS_DIR")
    if env:
        return Path(env)
    return Path.home() / ".subtitle-remover" / "models"


def default_cache_dir() -> Path:
    env = os.environ.get("VSR_CACHE_DIR")
    if env:
        return Path(env)
    return Path.home() / ".subtitle-remover" / "cache"


@dataclass(frozen=True)
class Settings:
    ffmpeg: str
    ffprobe: str
    models_dir: Path
    cache_dir: Path = field(default_factory=default_cache_dir)  # proxy, preview, file tạm
    device: str = "auto"      # auto | cpu | cuda | mps | dml
    encoder: str = "auto"     # auto | libx264 | h264_videotoolbox | h264_nvenc
    chunk_size: int = 50      # số frame tối đa mỗi lần inpaint
    overlap: int = 10         # context frames từ chunk trước
    dilate_px: int = 4
    ocr_step_seconds: float = 0.2  # subtitle auto: lấy mẫu OCR mỗi bấy nhiêu giây

    @classmethod
    def load(cls, **overrides) -> "Settings":
        base = cls(
            ffmpeg=find_tool("ffmpeg"),
            ffprobe=find_tool("ffprobe"),
            models_dir=default_models_dir(),
        )
        return replace(base, **overrides)

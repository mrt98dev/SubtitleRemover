import subprocess

import numpy as np

from vsr_engine.config import Settings
from vsr_engine.errors import MediaError
from vsr_engine.media.probe import VideoInfo


def sample_crops(info: VideoInfo, bbox: tuple[int, int, int, int], n: int, settings: Settings,
                 time_range: tuple[float, float] | None = None) -> np.ndarray:
    """Lấy ~n frame rải đều (trong time_range nếu có), chỉ phần bbox → mảng (k, h, w, 3) BGR."""
    x, y, w, h = bbox
    x, y = max(0, x), max(0, y)
    w, h = min(w, info.width - x), min(h, info.height - y)
    if w <= 0 or h <= 0:
        raise MediaError("Vùng nằm ngoài khung hình")
    start, end = time_range if time_range else (0.0, info.duration)
    dur = max(end - start, 0.1)
    cmd = [settings.ffmpeg, "-v", "error", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", info.path,
           "-map", "0:v:0", "-vf", f"fps={n / dur:.6f},crop={w}:{h}:{x}:{y}",
           "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    proc = subprocess.run(cmd, capture_output=True)
    if proc.returncode != 0:
        raise MediaError(f"Không lấy được mẫu frame: {proc.stderr.decode(errors='replace').strip()[-300:]}")
    size = w * h * 3
    k = len(proc.stdout) // size
    if k == 0:
        raise MediaError("Không lấy được mẫu frame")
    return np.frombuffer(proc.stdout[: k * size], np.uint8).reshape(k, h, w, 3)

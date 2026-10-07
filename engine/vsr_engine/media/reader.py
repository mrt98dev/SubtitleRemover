import subprocess
from collections.abc import Iterator

import numpy as np

from vsr_engine.config import Settings
from vsr_engine.errors import MediaError
from vsr_engine.media.probe import VideoInfo


def read_frames(info: VideoInfo, settings: Settings) -> Iterator[np.ndarray]:
    """Decode thành frame BGR24 ở CFR = info.fps (khớp với writer → audio không lệch)."""
    cmd = [
        settings.ffmpeg, "-v", "error", "-i", info.path,
        "-map", "0:v:0", "-fps_mode", "cfr", "-r", f"{info.fps}",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-",
    ]
    frame_bytes = info.width * info.height * 3
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        while True:
            buf = proc.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                break
            yield np.frombuffer(buf, np.uint8).reshape(info.height, info.width, 3).copy()
        proc.stdout.close()
        rc = proc.wait()
        if rc != 0:
            raise MediaError(f"Lỗi decode video: {proc.stderr.read().decode(errors='replace').strip()}")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def read_frame_jpeg(path: str, t: float, settings: Settings) -> bytes:
    proc = subprocess.run(
        [settings.ffmpeg, "-v", "error", "-ss", f"{max(t, 0.0)}", "-i", path,
         "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "3", "-"],
        capture_output=True,
    )
    if proc.returncode != 0 or not proc.stdout:
        raise MediaError(f"Không lấy được frame tại {t:.2f}s")
    return proc.stdout

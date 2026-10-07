import os
import subprocess
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np

from vsr_engine.config import Settings
from vsr_engine.errors import MediaError
from vsr_engine.media.probe import VideoInfo

# Codec audio được copy thẳng vào mp4/mov; khác thì encode lại AAC.
_MP4_AUDIO_COPY = {"aac", "mp3", "alac", "ac3", "eac3", "opus"}


@lru_cache
def _available_encoders(ffmpeg: str) -> str:
    return subprocess.run([ffmpeg, "-hide_banner", "-encoders"], capture_output=True, text=True).stdout


def resolve_encoder(settings: Settings, info: VideoInfo, cuda: bool = False) -> tuple[str, list[str]]:
    name = settings.encoder
    if name == "auto":
        encoders = _available_encoders(settings.ffmpeg)
        if sys.platform == "darwin" and "h264_videotoolbox" in encoders:
            name = "h264_videotoolbox"
        elif cuda and "h264_nvenc" in encoders:
            name = "h264_nvenc"
        else:
            name = "libx264"
    if name == "h264_videotoolbox":
        bitrate = info.bit_rate or 8_000_000
        return name, ["-b:v", str(bitrate)]
    if name == "h264_nvenc":
        return name, ["-preset", "p5", "-cq", "19"]
    return "libx264", ["-crf", "18", "-preset", "medium"]


class VideoWriter:
    """Ghi frame BGR vào file tạm `<name>.part<ext>`; close() thành công mới rename sang tên thật."""

    def __init__(self, out_path: str, info: VideoInfo, settings: Settings, cuda: bool = False):
        self.out_path = Path(out_path)
        self.tmp_path = self.out_path.with_name(f"{self.out_path.stem}.part{self.out_path.suffix}")
        self._shape = (info.height, info.width, 3)
        encoder, enc_args = resolve_encoder(settings, info, cuda)
        cmd = [
            settings.ffmpeg, "-y", "-v", "error",
            "-f", "rawvideo", "-pix_fmt", "bgr24",
            "-s", f"{info.width}x{info.height}", "-r", f"{info.fps}", "-i", "-",
        ]
        if info.has_audio:
            copy = self.out_path.suffix.lower() not in {".mp4", ".m4v", ".mov"} or info.audio_codec in _MP4_AUDIO_COPY
            cmd += ["-i", info.path, "-map", "0:v:0", "-map", "1:a?",
                    "-c:a", "copy" if copy else "aac", "-shortest"]
        cmd += ["-c:v", encoder, *enc_args, "-pix_fmt", "yuv420p", str(self.tmp_path)]
        self._stderr = tempfile.TemporaryFile()
        self._proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=self._stderr)

    def write(self, frame: np.ndarray) -> None:
        if frame.shape != self._shape:
            raise MediaError(f"Frame sai kích thước {frame.shape}, cần {self._shape}")
        try:
            self._proc.stdin.write(np.ascontiguousarray(frame, dtype=np.uint8).tobytes())
        except BrokenPipeError:
            raise MediaError(f"Encoder dừng đột ngột: {self._read_stderr()}") from None

    def close(self) -> None:
        self._proc.stdin.close()
        rc = self._proc.wait()
        if rc != 0:
            msg = self._read_stderr()
            self._cleanup()
            raise MediaError(f"Lỗi encode video: {msg}")
        os.replace(self.tmp_path, self.out_path)
        self._stderr.close()

    def abort(self) -> None:
        if self._proc.poll() is None:
            self._proc.kill()
            self._proc.wait()
        self._cleanup()

    def _cleanup(self) -> None:
        self.tmp_path.unlink(missing_ok=True)
        self._stderr.close()

    def _read_stderr(self) -> str:
        self._stderr.seek(0)
        return self._stderr.read().decode(errors="replace").strip()

    def __enter__(self) -> "VideoWriter":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if exc_type is None:
            self.close()
        else:
            self.abort()

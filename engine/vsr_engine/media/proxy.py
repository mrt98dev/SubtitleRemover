import os
import subprocess
import threading
from collections.abc import Callable
from pathlib import Path

from vsr_engine.cache import cache_subdir, proxy_key
from vsr_engine.config import Settings
from vsr_engine.errors import Cancelled, MediaError
from vsr_engine.media.probe import VideoInfo

PROXY_MAX_HEIGHT = 540


def _run_with_progress(cmd: list[str], duration: float, on_progress: Callable[[int, int], None] | None,
                       cancel: threading.Event | None) -> None:
    """Chạy ffmpeg với `-progress pipe:1`, báo tiến độ theo phần nghìn thời lượng; huỷ → kill."""
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    total = max(int(duration * 1000), 1)
    try:
        for line in proc.stdout:
            if cancel is not None and cancel.is_set():
                proc.kill()
                proc.wait()
                raise Cancelled("Đã huỷ")
            if line.startswith("out_time_us=") and on_progress:
                v = line.split("=", 1)[1].strip()
                if v.isdigit():
                    on_progress(min(int(v) // 1000, total), total)
        rc = proc.wait()
        if rc != 0:
            raise MediaError(f"ffmpeg lỗi: {proc.stderr.read().strip()[-500:]}")
        if on_progress:
            on_progress(total, total)
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def proxy_path(path: str, settings: Settings) -> Path:
    return cache_subdir(settings, "proxy") / f"{proxy_key(path)}.mp4"


def make_proxy(info: VideoInfo, settings: Settings, on_progress=None, cancel=None) -> Path:
    """Bản H.264 nhẹ (cao ≤ 540px, keyframe mỗi giây) để tua mượt trong app; có cache."""
    out = proxy_path(info.path, settings)
    if out.exists():
        return out
    tmp = out.with_name(f"{out.stem}.part.mp4")
    gop = max(1, round(info.fps))
    cmd = [settings.ffmpeg, "-y", "-v", "error", "-nostats", "-progress", "pipe:1", "-i", info.path,
           "-map", "0:v:0", "-vf", f"scale=-2:'min({PROXY_MAX_HEIGHT},ih)'",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-g", str(gop), "-pix_fmt", "yuv420p",
           "-an", str(tmp)]
    try:
        _run_with_progress(cmd, info.duration, on_progress, cancel)
        os.replace(tmp, out)
    finally:
        tmp.unlink(missing_ok=True)
    return out


def cut_clip(src: str, start: float, duration: float, out: Path, settings: Settings) -> Path:
    """Cắt chính xác theo frame (encode lại x264 chất lượng cao), giữ audio nếu có."""
    cmd = [settings.ffmpeg, "-y", "-v", "error", "-ss", f"{max(start, 0.0):.3f}", "-i", src,
           "-t", f"{duration:.3f}", "-map", "0:v:0", "-map", "0:a?",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p",
           "-c:a", "aac", str(out)]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise MediaError(f"Không cắt được đoạn video: {proc.stderr.strip()[-500:]}")
    return out

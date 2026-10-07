import json
import subprocess
from dataclasses import asdict, dataclass
from fractions import Fraction

from vsr_engine.config import Settings
from vsr_engine.errors import MediaError


@dataclass(frozen=True)
class VideoInfo:
    path: str
    width: int          # sau khi áp rotation (ffmpeg auto-rotate khi decode)
    height: int
    fps: float
    duration: float
    frame_count: int    # = round(duration * fps), khớp với reader CFR
    codec: str
    bit_rate: int | None
    has_audio: bool
    audio_codec: str | None

    def to_dict(self) -> dict:
        return asdict(self)


def _rotation(stream: dict) -> int:
    for sd in stream.get("side_data_list", []):
        if "rotation" in sd:
            return int(sd["rotation"])
    return int(stream.get("tags", {}).get("rotate", 0))


def probe(path: str, settings: Settings) -> VideoInfo:
    proc = subprocess.run(
        [settings.ffprobe, "-v", "error", "-print_format", "json",
         "-show_streams", "-show_format", path],
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        raise MediaError(f"Không đọc được file video: {proc.stderr.strip() or path}")
    data = json.loads(proc.stdout)
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if video is None:
        raise MediaError("File không có luồng video.")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)

    fps = float(Fraction(video.get("avg_frame_rate") or video.get("r_frame_rate") or "0/1"))
    if fps <= 0:
        fps = float(Fraction(video.get("r_frame_rate", "25/1")))
    duration = float(video.get("duration") or data.get("format", {}).get("duration") or 0)
    width, height = int(video["width"]), int(video["height"])
    if abs(_rotation(video)) in (90, 270):
        width, height = height, width
    bit_rate = video.get("bit_rate") or data.get("format", {}).get("bit_rate")

    return VideoInfo(
        path=path,
        width=width,
        height=height,
        fps=fps,
        duration=duration,
        frame_count=round(duration * fps),
        codec=video.get("codec_name", "unknown"),
        bit_rate=int(bit_rate) if bit_rate else None,
        has_audio=audio is not None,
        audio_codec=audio.get("codec_name") if audio else None,
    )

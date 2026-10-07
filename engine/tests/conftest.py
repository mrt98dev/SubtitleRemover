import subprocess

import pytest

from vsr_engine.config import Settings

# Logo giả: hộp trắng cố định trên nền testsrc2 chuyển động.
LOGO_BBOX = (240, 190, 60, 30)  # x, y, w, h


@pytest.fixture(scope="session")
def settings(tmp_path_factory):
    return Settings.load(
        models_dir=tmp_path_factory.mktemp("models"),
        cache_dir=tmp_path_factory.mktemp("cache"),
        device="cpu",
        encoder="libx264",
        chunk_size=12,
        overlap=3,
    )


@pytest.fixture(scope="session")
def sample_video(tmp_path_factory, settings):
    out = tmp_path_factory.mktemp("media") / "sample.mp4"
    x, y, w, h = LOGO_BBOX
    subprocess.run(
        [
            settings.ffmpeg, "-y", "-loglevel", "error",
            "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25:duration=2",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-vf", f"drawbox=x={x}:y={y}:w={w}:h={h}:color=white:t=fill",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "10",
            "-c:a", "aac", "-shortest", str(out),
        ],
        check=True,
    )
    return out

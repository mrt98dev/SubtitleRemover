# GĐ0 — Engine headless: Implementation Plan

> **Cho agent thực thi:** làm tuần tự từng Task, đánh dấu checkbox (`- [ ]` → `- [x]`) khi xong. Mỗi Task theo TDD: viết test → chạy thấy fail → code → chạy thấy pass → commit.

**Goal:** Package Python `vsr_engine` xoá được subtitle/logo tĩnh khỏi video (giữ audio) qua CLI và qua HTTP API local, chạy được trên macOS Apple Silicon và Windows.

**Architecture:** Vendor phần model của VSR (STTN-det, LAMA) vào `engine/vsr_engine/inpaint/_vendor/`, bỏ toàn bộ phụ thuộc Qt/config cũ. Đọc/ghi video bằng ffmpeg qua pipe (rawvideo BGR24, CFR). Pipeline stream theo chunk: frame không có Region active → copy thẳng; frame có Region → gom thành chunk (kèm context frames để tránh nhấp nháy) và chạy inpainter tương ứng. FastAPI bọc pipeline bằng JobManager một worker. Spec: `docs/superpowers/specs/2026-10-07-subtitle-remover-design.md`.

**Tech Stack:** Python 3.12 (uv), numpy, opencv-python-headless, torch/torchvision, Pillow, pydantic v2, FastAPI, uvicorn, pytest, httpx. ffmpeg/ffprobe hệ thống (dev) — đóng gói ở GĐ1.

**Upstream pin:** `YaoFANGUK/video-subtitle-remover@e109b9ddc1d0e8f153199dfa05c1d767546906d8`

**Ngoài phạm vi GĐ0:** OCR dò subtitle tự động, watermark động, ProPainter (chế độ `high`), downloader model trong app, đóng gói PyInstaller, Electron.

---

## Cấu trúc file

```
SubtitleRemover/
  .gitignore
  NOTICE                                  # attribution VSR
  .github/workflows/engine.yml            # CI macOS + Windows
  engine/
    pyproject.toml
    .python-version
    README.md
    scripts/
      vendor_vsr.sh                       # copy file model từ upstream (chạy 1 lần)
      fetch_models.py                     # tải + ghép weights STTN-det, LAMA
    vsr_engine/
      __init__.py                         # __version__
      __main__.py                         # CLI: serve | remove
      config.py                           # Settings, tìm ffmpeg
      errors.py                           # exception dùng chung
      device.py                           # chọn cuda/dml/mps/cpu
      project.py                          # Region, RemoveSpec (pydantic)
      masks.py                            # region active theo thời gian, dựng mask
      segments.py                         # chia stream frame thành chunk
      pipeline.py                         # run_removal()
      jobs.py                             # JobManager
      media/
        __init__.py
        probe.py                          # ffprobe → VideoInfo
        reader.py                         # đọc frame, lấy 1 frame JPEG
        writer.py                         # ghi frame + mux audio, file .part
      inpaint/
        __init__.py
        base.py                           # Inpainter Protocol
        opencv.py
        sttn.py
        lama.py
        registry.py                       # quality×kind → inpainter, pool có cache
        _vendor/                          # code upstream, chỉ sửa import
          __init__.py
          network_sttn.py
          spectral_norm.py
          lama_util.py
          area.py                         # get_inpaint_area_by_mask
      api/
        __init__.py
        app.py                            # create_app()
    tests/
      conftest.py
      test_config.py
      test_probe.py
      test_media_io.py
      test_masks.py
      test_segments.py
      test_device.py
      test_inpaint.py
      test_pipeline.py
      test_jobs.py
      test_api.py
      test_cli.py
```

Quy ước: interface inpainter giữ như VSR — `__call__(frames: list[np.ndarray BGR uint8], mask: np.ndarray uint8 HxW 0/255) -> list[np.ndarray BGR uint8]`, một mask cho cả chunk.

---

### Task 1: Scaffold repo & project engine

**Files:** Create `.gitignore`, `NOTICE`, `engine/pyproject.toml`, `engine/.python-version`, `engine/vsr_engine/__init__.py`, `engine/tests/conftest.py`, `engine/tests/test_config.py` (placeholder smoke).

- [x] **Step 1: Tạo file**

`.gitignore`:
```gitignore
__pycache__/
*.pyc
.venv/
.pytest_cache/
engine/models/
engine/.vendor-src/
*.part.*
dist/
build/
node_modules/
.DS_Store
```

`NOTICE`:
```
SubtitleRemover
Copyright 2026 SubtitleRemover contributors

This product includes software from video-subtitle-remover
(https://github.com/YaoFANGUK/video-subtitle-remover), licensed under the
Apache License, Version 2.0. Vendored files live in
engine/vsr_engine/inpaint/_vendor/ and are marked with their origin.

LaMa (https://github.com/advimman/lama) — Apache License 2.0.
STTN (https://github.com/researchmm/STTN) — see upstream license.
```

`engine/.python-version`:
```
3.12
```

`engine/pyproject.toml`:
```toml
[project]
name = "vsr-engine"
version = "0.1.0"
requires-python = ">=3.12,<3.13"
dependencies = [
  "numpy>=2.0",
  "opencv-python-headless>=4.10",
  "pillow>=10",
  "torch>=2.4",
  "torchvision>=0.19",
  "pydantic>=2.7",
  "fastapi>=0.115",
  "uvicorn>=0.30",
]

[dependency-groups]
dev = ["pytest>=8", "httpx>=0.27"]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["vsr_engine"]

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["."]  # cho phép `from tests.conftest import LOGO_BBOX`
markers = ["models: cần weights trong models_dir (chạy scripts/fetch_models.py)"]
```

`engine/vsr_engine/__init__.py`:
```python
__version__ = "0.1.0"
```

`engine/tests/conftest.py` (bản đầu, mở rộng ở Task 3):
```python
import pytest
```

- [x] **Step 2: Cài môi trường**

Run: `cd engine && uv sync`
Expected: tạo `.venv` Python 3.12, cài torch (macOS arm64 có MPS; Windows là bản CPU từ PyPI).

- [x] **Step 3: Smoke test**

`engine/tests/test_config.py`:
```python
import vsr_engine


def test_version():
    assert vsr_engine.__version__ == "0.1.0"
```
Run: `cd engine && uv run pytest -q` → `1 passed`.

- [x] **Step 4: Commit**
```bash
git add .gitignore NOTICE engine && git commit -m "chore(engine): scaffold vsr_engine package"
```

---

### Task 2: Settings & tìm ffmpeg

**Files:** Create `engine/vsr_engine/errors.py`, `engine/vsr_engine/config.py`; Modify `engine/tests/test_config.py`.

- [x] **Step 1: Viết test fail**

Thêm vào `engine/tests/test_config.py`:
```python
from pathlib import Path

import pytest

from vsr_engine.config import Settings, find_tool
from vsr_engine.errors import EngineError


def test_find_tool_prefers_env(monkeypatch, tmp_path):
    fake = tmp_path / "ffmpeg"
    fake.write_text("")
    monkeypatch.setenv("VSR_FFMPEG", str(fake))
    assert find_tool("ffmpeg") == str(fake)


def test_find_tool_missing(monkeypatch):
    monkeypatch.delenv("VSR_FFMPEG", raising=False)
    monkeypatch.setenv("PATH", "")
    with pytest.raises(EngineError, match="ffmpeg"):
        find_tool("ffmpeg")


def test_settings_load_defaults(monkeypatch, tmp_path):
    monkeypatch.setenv("VSR_MODELS_DIR", str(tmp_path))
    s = Settings.load()
    assert s.models_dir == Path(tmp_path)
    assert s.device == "auto"
    assert s.chunk_size > s.overlap >= 0


def test_settings_overrides(monkeypatch, tmp_path):
    monkeypatch.setenv("VSR_MODELS_DIR", str(tmp_path))
    s = Settings.load(device="cpu", encoder="libx264")
    assert (s.device, s.encoder) == ("cpu", "libx264")
```
Run: `uv run pytest tests/test_config.py -q` → FAIL (`ModuleNotFoundError: vsr_engine.config`).

- [x] **Step 2: Implement**

`engine/vsr_engine/errors.py`:
```python
class EngineError(Exception):
    """Lỗi có thông điệp hiển thị được cho người dùng."""


class MediaError(EngineError):
    pass


class DeviceUnavailable(EngineError):
    pass


class ModelMissing(EngineError):
    pass


class Cancelled(EngineError):
    pass
```

`engine/vsr_engine/config.py`:
```python
import os
import shutil
import sys
from dataclasses import dataclass, replace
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


@dataclass(frozen=True)
class Settings:
    ffmpeg: str
    ffprobe: str
    models_dir: Path
    device: str = "auto"      # auto | cpu | cuda | mps | dml
    encoder: str = "auto"     # auto | libx264 | h264_videotoolbox | h264_nvenc
    chunk_size: int = 50      # số frame tối đa mỗi lần inpaint
    overlap: int = 10         # context frames từ chunk trước
    dilate_px: int = 4

    @classmethod
    def load(cls, **overrides) -> "Settings":
        base = cls(
            ffmpeg=find_tool("ffmpeg"),
            ffprobe=find_tool("ffprobe"),
            models_dir=default_models_dir(),
        )
        return replace(base, **overrides)
```

Lưu ý: `find_tool("ffmpeg")` đọc env `VSR_FFMPEG`; `find_tool("ffprobe")` đọc `VSR_FFPROBE`.

- [x] **Step 3: Chạy test** → `uv run pytest tests/test_config.py -q` → `5 passed`.

- [x] **Step 4: Commit** `git commit -am "feat(engine): settings and ffmpeg discovery"` (thêm file mới bằng `git add engine`).

---

### Task 3: Probe video

**Files:** Create `engine/vsr_engine/media/__init__.py` (rỗng), `engine/vsr_engine/media/probe.py`, `engine/tests/test_probe.py`; Modify `engine/tests/conftest.py`.

- [ ] **Step 1: Fixture video mẫu**

`engine/tests/conftest.py`:
```python
import subprocess

import pytest

from vsr_engine.config import Settings

# Logo giả: hộp trắng cố định trên nền testsrc2 chuyển động.
LOGO_BBOX = (240, 190, 60, 30)  # x, y, w, h


@pytest.fixture(scope="session")
def settings(tmp_path_factory):
    return Settings.load(
        models_dir=tmp_path_factory.mktemp("models"),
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
```

- [ ] **Step 2: Viết test fail**

`engine/tests/test_probe.py`:
```python
import pytest

from vsr_engine.errors import MediaError
from vsr_engine.media.probe import probe


def test_probe_sample(sample_video, settings):
    info = probe(str(sample_video), settings)
    assert (info.width, info.height) == (320, 240)
    assert info.fps == pytest.approx(25.0)
    assert info.duration == pytest.approx(2.0, abs=0.1)
    assert info.frame_count == 50
    assert info.codec == "h264"
    assert info.has_audio and info.audio_codec == "aac"


def test_probe_not_video(tmp_path, settings):
    bad = tmp_path / "x.mp4"
    bad.write_text("not a video")
    with pytest.raises(MediaError):
        probe(str(bad), settings)
```
Run → FAIL (module chưa có).

- [ ] **Step 3: Implement** `engine/vsr_engine/media/probe.py`:
```python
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
```

- [ ] **Step 4: Chạy test** → `uv run pytest tests/test_probe.py -q` → `2 passed`.
- [ ] **Step 5: Commit** `git add engine && git commit -m "feat(engine): ffprobe-based video probe"`

---

### Task 4: Đọc & ghi video (giữ audio, file .part)

**Files:** Create `engine/vsr_engine/media/reader.py`, `engine/vsr_engine/media/writer.py`, `engine/tests/test_media_io.py`.

- [ ] **Step 1: Viết test fail**

`engine/tests/test_media_io.py`:
```python
from pathlib import Path

import numpy as np
import pytest

from vsr_engine.media.probe import probe
from vsr_engine.media.reader import read_frame_jpeg, read_frames
from vsr_engine.media.writer import VideoWriter, resolve_encoder


def test_read_frames_count_and_shape(sample_video, settings):
    info = probe(str(sample_video), settings)
    frames = list(read_frames(info, settings))
    assert len(frames) == info.frame_count
    assert frames[0].shape == (240, 320, 3) and frames[0].dtype == np.uint8


def test_roundtrip_keeps_audio(sample_video, settings, tmp_path):
    info = probe(str(sample_video), settings)
    out = tmp_path / "out.mp4"
    with VideoWriter(str(out), info, settings) as w:
        for f in read_frames(info, settings):
            w.write(f)
    assert out.exists()
    assert not list(tmp_path.glob("*.part.*"))
    o = probe(str(out), settings)
    assert (o.width, o.height, o.frame_count) == (320, 240, 50)
    assert o.has_audio


def test_abort_removes_partial(sample_video, settings, tmp_path):
    info = probe(str(sample_video), settings)
    out = tmp_path / "out.mp4"
    w = VideoWriter(str(out), info, settings)
    w.write(next(read_frames(info, settings)))
    w.abort()
    assert not out.exists()
    assert list(tmp_path.iterdir()) == []


def test_exception_in_context_aborts(sample_video, settings, tmp_path):
    info = probe(str(sample_video), settings)
    out = tmp_path / "out.mp4"
    with pytest.raises(RuntimeError):
        with VideoWriter(str(out), info, settings):
            raise RuntimeError("boom")
    assert list(tmp_path.iterdir()) == []


def test_read_frame_jpeg(sample_video, settings):
    data = read_frame_jpeg(str(sample_video), 1.0, settings)
    assert data[:2] == b"\xff\xd8"


def test_resolve_encoder_explicit(settings, sample_video):
    info = probe(str(sample_video), settings)
    name, args = resolve_encoder(settings, info)
    assert name == "libx264" and "-crf" in args
```
Run → FAIL.

- [ ] **Step 2: Implement reader** `engine/vsr_engine/media/reader.py`:
```python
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
```

- [ ] **Step 3: Implement writer** `engine/vsr_engine/media/writer.py`:
```python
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
```

- [ ] **Step 4: Chạy test** → `uv run pytest tests/test_media_io.py -q` → `6 passed`.
- [ ] **Step 5: Commit** `git add engine && git commit -m "feat(engine): ffmpeg frame reader and writer with audio mux"`

---

### Task 5: Region, RemoveSpec & mask

**Files:** Create `engine/vsr_engine/project.py`, `engine/vsr_engine/masks.py`, `engine/tests/test_masks.py`.

- [ ] **Step 1: Viết test fail**

`engine/tests/test_masks.py`:
```python
import numpy as np
import pytest
from pydantic import ValidationError

from vsr_engine.masks import active_regions, build_mask
from vsr_engine.project import Region, RemoveSpec


def R(id="r1", kind="static_logo", bbox=(10, 10, 20, 10), time_range=None):
    return Region(id=id, kind=kind, bbox=bbox, time_range=time_range)


def test_active_regions_time_range():
    a = R("a", time_range=(1.0, 2.0))
    b = R("b")
    assert [r.id for r in active_regions([a, b], 0.5)] == ["b"]
    assert [r.id for r in active_regions([a, b], 1.0)] == ["a", "b"]
    assert [r.id for r in active_regions([a, b], 2.0)] == ["b"]  # end exclusive


def test_build_mask_bbox_and_dilate():
    m = build_mask([R(bbox=(10, 10, 20, 10))], (100, 50), dilate_px=0)
    assert m.shape == (50, 100) and m.dtype == np.uint8
    assert m[10:20, 10:30].min() == 255 and m.sum() == 255 * 20 * 10
    d = build_mask([R(bbox=(10, 10, 20, 10))], (100, 50), dilate_px=2)
    assert d[8, 8] == 255 and d[7, 7] == 0


def test_build_mask_clips_to_frame():
    m = build_mask([R(bbox=(90, 45, 50, 50))], (100, 50), dilate_px=0)
    assert m[45:, 90:].min() == 255


def test_spec_rejects_unsupported():
    with pytest.raises(ValidationError, match="watermark"):
        RemoveSpec(source="a.mp4", output="b.mp4", regions=[R(kind="moving_watermark")])
    with pytest.raises(ValidationError, match="high"):
        RemoveSpec(source="a.mp4", output="b.mp4", quality="high", regions=[R()])
    with pytest.raises(ValidationError):
        RemoveSpec(source="a.mp4", output="a.mp4", regions=[R()])
    with pytest.raises(ValidationError):
        RemoveSpec(source="a.mp4", output="b.mp4", regions=[])
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/project.py`:
```python
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

RegionKind = Literal["subtitle", "static_logo", "moving_watermark"]
Quality = Literal["fast", "balanced", "high"]


class Region(BaseModel):
    id: str
    kind: RegionKind
    bbox: tuple[int, int, int, int]               # x, y, w, h theo độ phân giải gốc
    time_range: tuple[float, float] | None = None  # [start, end) giây; None = cả video

    @field_validator("bbox")
    @classmethod
    def _positive(cls, v):
        if v[2] <= 0 or v[3] <= 0:
            raise ValueError("bbox phải có w, h > 0")
        return v


class RemoveSpec(BaseModel):
    source: str
    output: str
    quality: Quality = "balanced"
    regions: list[Region] = Field(min_length=1)

    @model_validator(mode="after")
    def _supported(self):
        if self.source == self.output:
            raise ValueError("output phải khác source")
        if self.quality == "high":
            raise ValueError("Chế độ high (ProPainter) chưa hỗ trợ trong phiên bản này")
        if any(r.kind == "moving_watermark" for r in self.regions):
            raise ValueError("moving_watermark chưa hỗ trợ trong phiên bản này")
        return self
```

`engine/vsr_engine/masks.py`:
```python
import cv2
import numpy as np

from vsr_engine.project import Region


def active_regions(regions: list[Region], t: float) -> list[Region]:
    return [r for r in regions if r.time_range is None or r.time_range[0] <= t < r.time_range[1]]


def build_mask(regions: list[Region], size: tuple[int, int], dilate_px: int) -> np.ndarray:
    """size = (width, height). Trả về mask uint8 HxW, 255 = vùng cần xoá."""
    w, h = size
    mask = np.zeros((h, w), np.uint8)
    for r in regions:
        x, y, bw, bh = r.bbox
        x0, y0 = max(0, x - dilate_px), max(0, y - dilate_px)
        x1, y1 = min(w, x + bw + dilate_px), min(h, y + bh + dilate_px)
        if x1 > x0 and y1 > y0:
            mask[y0:y1, x0:x1] = 255
    return mask
```

- [ ] **Step 3: Chạy test** → `4 passed`.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): region model and mask building"`

---

### Task 6: Chia stream frame thành chunk

**Files:** Create `engine/vsr_engine/segments.py`, `engine/tests/test_segments.py`.

Logic: duyệt frame theo thứ tự; `key_fn(idx)` trả về khoá (frozenset id Region active, rỗng = passthrough). Frame liên tiếp cùng khoá được gom, tối đa `chunk_size`. Chunk tiếp nối cùng khoá nhận `overlap` frame gốc cuối của chunk trước làm context (inpainter chạy trên context+frames, chỉ giữ phần frames).

- [ ] **Step 1: Viết test fail**

`engine/tests/test_segments.py`:
```python
from vsr_engine.segments import Segment, segment_stream


def run(items, keys, chunk, overlap):
    return [
        (s.key, s.context, s.frames, s.start)
        for s in segment_stream(iter(items), lambda i: keys[i], chunk, overlap)
    ]


def test_passthrough_and_chunks():
    items = list(range(7))
    keys = ["", "", "a", "a", "a", "a", ""]
    out = run(items, keys, chunk=3, overlap=1)
    assert out == [
        ("", [], [0, 1], 0),
        ("a", [], [2, 3, 4], 2),
        ("a", [4], [5], 5),
        ("", [], [6], 6),
    ]


def test_context_resets_on_key_change():
    items = list(range(4))
    keys = ["a", "a", "b", "b"]
    out = run(items, keys, chunk=10, overlap=5)
    assert out == [("a", [], [0, 1], 0), ("b", [], [2, 3], 2)]


def test_empty_stream():
    assert run([], [], chunk=3, overlap=1) == []


def test_segment_is_dataclass():
    s = Segment(key="", context=[], frames=[1], start=0)
    assert s.frames == [1]
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/segments.py`:
```python
from collections.abc import Callable, Hashable, Iterator
from dataclasses import dataclass, field
from typing import Any


@dataclass
class Segment:
    key: Hashable
    context: list[Any]      # frame gốc trước đó (chỉ để tham chiếu, không ghi ra)
    frames: list[Any]
    start: int              # index frame đầu tiên của `frames`
    extra: dict = field(default_factory=dict)


def segment_stream(
    items: Iterator[Any],
    key_fn: Callable[[int], Hashable],
    chunk_size: int,
    overlap: int,
) -> Iterator[Segment]:
    buf: list[Any] = []
    buf_key: Hashable = None
    buf_start = 0
    context: list[Any] = []

    for idx, item in enumerate(items):
        key = key_fn(idx)
        if buf and (key != buf_key or len(buf) >= chunk_size):
            yield Segment(buf_key, context, buf, buf_start)
            context = buf[-overlap:] if (key == buf_key and overlap > 0) else []
            buf = []
        if not buf:
            buf_key, buf_start = key, idx
        buf.append(item)

    if buf:
        yield Segment(buf_key, context, buf, buf_start)
```

- [ ] **Step 3: Chạy test** → `4 passed`.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): chunked frame segmentation with context overlap"`

---

### Task 7: Chọn thiết bị

**Files:** Create `engine/vsr_engine/device.py`, `engine/tests/test_device.py`.

- [ ] **Step 1: Viết test fail**

`engine/tests/test_device.py`:
```python
import sys

import pytest
import torch

from vsr_engine.device import select_device
from vsr_engine.errors import DeviceUnavailable


def test_cpu():
    d = select_device("cpu")
    assert d.kind == "cpu" and str(d.torch_device) == "cpu"


def test_auto_returns_known_kind():
    assert select_device("auto").kind in {"cuda", "dml", "mps", "cpu"}


@pytest.mark.skipif(not (sys.platform == "darwin" and torch.backends.mps.is_available()), reason="cần Apple Silicon")
def test_auto_prefers_mps_on_mac():
    assert select_device("auto").kind == "mps"


def test_unavailable_raises():
    if torch.cuda.is_available():
        pytest.skip("máy có CUDA")
    with pytest.raises(DeviceUnavailable):
        select_device("cuda")


def test_unknown_raises():
    with pytest.raises(DeviceUnavailable):
        select_device("tpu")
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/device.py`:
```python
import importlib.util
from dataclasses import dataclass
from typing import Any

import torch

from vsr_engine.errors import DeviceUnavailable


@dataclass(frozen=True)
class DeviceInfo:
    kind: str           # cuda | dml | mps | cpu
    name: str
    torch_device: Any


def _cuda() -> DeviceInfo | None:
    if torch.cuda.is_available():
        return DeviceInfo("cuda", torch.cuda.get_device_name(0), torch.device("cuda:0"))
    return None


def _dml() -> DeviceInfo | None:
    if importlib.util.find_spec("torch_directml") is None:
        return None
    import torch_directml

    idx = torch_directml.default_device()
    return DeviceInfo("dml", torch_directml.device_name(idx), torch_directml.device(idx))


def _mps() -> DeviceInfo | None:
    if torch.backends.mps.is_available() and torch.backends.mps.is_built():
        return DeviceInfo("mps", "Apple GPU (MPS)", torch.device("mps"))
    return None


def _cpu() -> DeviceInfo:
    return DeviceInfo("cpu", "CPU", torch.device("cpu"))


_PROBES = {"cuda": _cuda, "dml": _dml, "mps": _mps, "cpu": _cpu}


def select_device(pref: str = "auto") -> DeviceInfo:
    if pref == "auto":
        for kind in ("cuda", "dml", "mps"):
            found = _PROBES[kind]()
            if found:
                return found
        return _cpu()
    if pref not in _PROBES:
        raise DeviceUnavailable(f"Thiết bị không hợp lệ: {pref}")
    found = _PROBES[pref]()
    if found is None:
        raise DeviceUnavailable(f"Thiết bị {pref} không khả dụng trên máy này")
    return found
```

- [ ] **Step 3: Chạy test** → pass (một số skip tuỳ máy).
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): compute device selection"`

---

### Task 8: Inpainter OpenCV + registry

**Files:** Create `engine/vsr_engine/inpaint/__init__.py` (rỗng), `inpaint/base.py`, `inpaint/opencv.py`, `inpaint/registry.py`, `engine/tests/test_inpaint.py`.

- [ ] **Step 1: Viết test fail**

`engine/tests/test_inpaint.py`:
```python
import numpy as np
import pytest

from vsr_engine.device import select_device
from vsr_engine.errors import ModelMissing
from vsr_engine.inpaint.opencv import OpenCVInpainter
from vsr_engine.inpaint.registry import InpainterPool, inpainter_name


def _frames_with_box(n=3):
    rng = np.random.default_rng(0)
    frames = []
    for _ in range(n):
        f = rng.integers(60, 90, (64, 96, 3), dtype=np.uint8)
        f[20:30, 40:60] = 255
        frames.append(f)
    mask = np.zeros((64, 96), np.uint8)
    mask[18:32, 38:62] = 255
    return frames, mask


def test_opencv_removes_box_and_keeps_outside():
    frames, mask = _frames_with_box()
    out = OpenCVInpainter()(frames, mask)
    assert len(out) == 3
    for src, dst in zip(frames, out):
        assert dst[20:30, 40:60].mean() < 150
        assert np.array_equal(dst[mask == 0], src[mask == 0])


def test_inpainter_name_mapping():
    assert inpainter_name("fast", "static_logo") == "opencv"
    assert inpainter_name("fast", "subtitle") == "sttn"
    assert inpainter_name("balanced", "static_logo") == "lama"
    assert inpainter_name("balanced", "subtitle") == "sttn"


def test_pool_caches_and_reports_missing(settings):
    pool = InpainterPool(settings, select_device("cpu"))
    assert pool.get("opencv") is pool.get("opencv")
    assert pool.missing_models({"opencv", "sttn", "lama"}) == ["lama", "sttn"]
    with pytest.raises(ModelMissing):
        pool.get("sttn")
```
Run → FAIL.

- [ ] **Step 2: Implement**

`engine/vsr_engine/inpaint/base.py`:
```python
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
```

`engine/vsr_engine/inpaint/opencv.py`:
```python
import cv2
import numpy as np

from vsr_engine.inpaint.base import composite


class OpenCVInpainter:
    def __init__(self, radius: int = 3):
        self.radius = radius

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        return [composite(f, cv2.inpaint(f, mask, self.radius, cv2.INPAINT_TELEA), mask) for f in frames]
```

`engine/vsr_engine/inpaint/registry.py`:
```python
from pathlib import Path

from vsr_engine.config import Settings
from vsr_engine.device import DeviceInfo
from vsr_engine.errors import ModelMissing
from vsr_engine.inpaint.base import Inpainter

_BY_QUALITY = {
    "fast": {"subtitle": "sttn", "static_logo": "opencv"},
    "balanced": {"subtitle": "sttn", "static_logo": "lama"},
}

MODEL_FILES = {
    "sttn": Path("sttn-det") / "sttn.pth",
    "lama": Path("big-lama") / "big-lama.pt",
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
        raise ValueError(f"Inpainter không xác định: {name}")
```

- [ ] **Step 3: Chạy test** → `4 passed`.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): inpainter protocol, OpenCV inpainter and registry"`

---

### Task 9: Vendor STTN-det & LAMA từ VSR

**Files:** Create `engine/scripts/vendor_vsr.sh`, `engine/scripts/fetch_models.py`, `engine/vsr_engine/inpaint/_vendor/*`, `engine/vsr_engine/inpaint/sttn.py`, `engine/vsr_engine/inpaint/lama.py`; Modify `engine/tests/test_inpaint.py`.

- [ ] **Step 1: Script vendor** `engine/scripts/vendor_vsr.sh`:
```bash
#!/usr/bin/env bash
# Copy code model từ VSR (pin commit) vào vsr_engine/inpaint/_vendor. Chạy từ thư mục engine/.
set -euo pipefail
COMMIT=e109b9ddc1d0e8f153199dfa05c1d767546906d8
SRC=.vendor-src
DST=vsr_engine/inpaint/_vendor
if [ ! -d "$SRC" ]; then
  git clone --filter=blob:none --no-checkout https://github.com/YaoFANGUK/video-subtitle-remover "$SRC"
  git -C "$SRC" sparse-checkout set --no-cone backend/inpaint backend/tools/inpaint_tools.py
  git -C "$SRC" checkout "$COMMIT"
fi
mkdir -p "$DST"
HDR="# Vendored from YaoFANGUK/video-subtitle-remover@$COMMIT (Apache-2.0)"
vend() { { echo "$HDR"; cat "$SRC/$1"; } > "$DST/$2"; }
vend backend/inpaint/sttn/network_sttn.py network_sttn.py
vend backend/inpaint/utils/spectral_norm.py spectral_norm.py
vend backend/inpaint/utils/lama_util.py lama_util.py
{ echo "$HDR"; echo "import cv2"; echo "import numpy as np"; echo;
  sed -n '/^def get_inpaint_area_by_mask/,/^def expand_frame_ranges/p' "$SRC/backend/tools/inpaint_tools.py" | sed '$d'; } > "$DST/area.py"
sed -i.bak 's/from backend\.inpaint\.utils\.spectral_norm/from vsr_engine.inpaint._vendor.spectral_norm/' "$DST/network_sttn.py"
rm -f "$DST"/*.bak
touch "$DST/__init__.py"
grep -rn "backend\." "$DST" && { echo "Còn import backend.*"; exit 1; } || echo "OK"
```

Run: `cd engine && bash scripts/vendor_vsr.sh` → in `OK`; 5 file trong `_vendor/`. Kiểm tra: `uv run python -c "import vsr_engine.inpaint._vendor.network_sttn, vsr_engine.inpaint._vendor.area, vsr_engine.inpaint._vendor.lama_util"` không lỗi.

- [ ] **Step 2: Script tải model** `engine/scripts/fetch_models.py`:
```python
"""Tải weights STTN-det và LAMA từ VSR (pin commit) vào models_dir, ghép file bị chia nhỏ."""
import csv
import io
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from vsr_engine.config import default_models_dir  # noqa: E402

COMMIT = "e109b9ddc1d0e8f153199dfa05c1d767546906d8"
RAW = f"https://raw.githubusercontent.com/YaoFANGUK/video-subtitle-remover/{COMMIT}/backend/models"


def get(url: str) -> bytes:
    print(f"  ↓ {url}")
    with urllib.request.urlopen(url) as r:
        return r.read()


def fetch_single(rel: str, dest: Path) -> None:
    if dest.exists():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(get(f"{RAW}/{rel}"))


def fetch_split(folder: str, dest: Path) -> None:
    """Upstream chia file >50MB thành phần _1, _2… theo fs_manifest.csv."""
    if dest.exists():
        return
    manifest = get(f"{RAW}/{folder}/fs_manifest.csv").decode()
    parts = [row["filename"] for row in csv.DictReader(io.StringIO(manifest))]
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".download")
    with tmp.open("wb") as out:
        for p in parts:
            out.write(get(f"{RAW}/{folder}/{p}"))
    tmp.rename(dest)


def main() -> None:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else default_models_dir()
    print(f"models_dir = {root}")
    fetch_single("sttn-det/sttn.pth", root / "sttn-det" / "sttn.pth")
    fetch_split("big-lama", root / "big-lama" / "big-lama.pt")
    print("Xong.")


if __name__ == "__main__":
    main()
```

Run: `cd engine && uv run python scripts/fetch_models.py` → tạo `~/.subtitle-remover/models/sttn-det/sttn.pth` (~66MB) và `big-lama/big-lama.pt` (~206MB).

- [ ] **Step 3: Viết test (đánh dấu `models`)** — thêm vào `engine/tests/test_inpaint.py`:
```python
from vsr_engine.config import default_models_dir
from vsr_engine.inpaint.registry import MODEL_FILES

_HAVE = {n: (default_models_dir() / p).exists() for n, p in MODEL_FILES.items()}


def _real_pool():
    from vsr_engine.config import Settings

    return InpainterPool(Settings.load(models_dir=default_models_dir()), select_device("auto"))


def _bigger_frames(n=12):
    rng = np.random.default_rng(1)
    frames = []
    for _ in range(n):
        f = rng.integers(60, 90, (240, 320, 3), dtype=np.uint8)
        f[200:225, 60:260] = 255  # "subtitle" trắng
        frames.append(f)
    mask = np.zeros((240, 320), np.uint8)
    mask[196:229, 56:264] = 255
    return frames, mask


@pytest.mark.models
@pytest.mark.parametrize("name", ["sttn", "lama"])
def test_model_inpainter(name):
    if not _HAVE[name]:
        pytest.skip(f"thiếu model {name}; chạy scripts/fetch_models.py")
    frames, mask = _bigger_frames()
    out = _real_pool().get(name)(frames, mask)
    assert len(out) == len(frames)
    for src, dst in zip(frames, out):
        assert dst.shape == src.shape and dst.dtype == np.uint8
        assert dst[200:225, 60:260].mean() < 180
        assert np.array_equal(dst[mask == 0], src[mask == 0])
```
Run: `uv run pytest tests/test_inpaint.py -q` → FAIL ở 2 test models (thiếu `vsr_engine.inpaint.sttn`/`lama`).

- [ ] **Step 4: Implement STTN** `engine/vsr_engine/inpaint/sttn.py` (chuyển từ `backend/inpaint/sttn_det_inpaint.py`, bỏ config Qt; khác upstream: (1) chiều cao dải lấy theo vùng thực tế thay vì `split_h` cố định — tránh lỗi khi video thấp; (2) chỉ ghép pixel trong mask, không ghi đè cả dải):
```python
import cv2
import numpy as np
import torch

from vsr_engine.inpaint._vendor.area import get_inpaint_area_by_mask
from vsr_engine.inpaint._vendor.network_sttn import InpaintGenerator
from vsr_engine.inpaint.base import composite

_W, _H = 432, 240  # kích thước input của model


def _to_tensor(arrs: list[np.ndarray]) -> torch.Tensor:
    """list HxWxC hoặc HxW uint8 → (1, L, C, H, W) float 0..1"""
    a = np.stack([x if x.ndim == 3 else x[:, :, None] for x in arrs])
    return torch.from_numpy(a).permute(0, 3, 1, 2).float().div(255).unsqueeze(0)


class SttnInpainter:
    def __init__(self, model_path, device, neighbor_stride: int = 5, ref_length: int = 10):
        self.device = device
        self.model = InpaintGenerator().to(device)
        self.model.load_state_dict(torch.load(model_path, map_location="cpu")["netG"])
        self.model.eval()
        self.neighbor_stride = neighbor_stride
        self.ref_length = ref_length

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        H, W = mask.shape
        split_h = int(H * 5 / 9) if H > W else int(W * 5 / 18)
        areas = get_inpaint_area_by_mask(W, H, split_h, mask[:, :, None])
        out = [f.copy() for f in frames]
        for ymin, ymax, _, _ in areas:
            band_h = ymax - ymin
            crops = [cv2.resize(f[ymin:ymax], (_W, _H)) for f in frames]
            m = cv2.resize(mask[ymin:ymax], (_W, _H), interpolation=cv2.INTER_NEAREST)
            filled = self._inpaint(crops, [m] * len(crops))
            band_mask = mask[ymin:ymax]
            for j, comp in enumerate(filled):
                comp = cv2.resize(comp, (W, band_h))
                out[j][ymin:ymax] = composite(out[j][ymin:ymax], comp, band_mask)
        return out

    def _ref_index(self, neighbor_ids: list[int], length: int) -> list[int]:
        return [i for i in range(0, length, self.ref_length) if i not in neighbor_ids]

    @torch.no_grad()
    def _inpaint(self, frames_bgr: list[np.ndarray], masks: list[np.ndarray]) -> list[np.ndarray]:
        n = len(frames_bgr)
        rgb = [cv2.cvtColor(f, cv2.COLOR_BGR2RGB) for f in frames_bgr]
        feats = (_to_tensor(rgb) * 2 - 1).to(self.device)
        masks_t = (_to_tensor(masks) > 0.5).float().to(self.device)
        bins = [(m > 0).astype(np.uint8)[:, :, None] for m in masks]
        feats = self.model.encoder((feats * (1 - masks_t)).view(n, 3, _H, _W))
        _, c, fh, fw = feats.size()
        feats = feats.view(1, n, c, fh, fw)
        comp: list[np.ndarray | None] = [None] * n
        for f in range(0, n, self.neighbor_stride):
            nb = list(range(max(0, f - self.neighbor_stride), min(n, f + self.neighbor_stride + 1)))
            ids = nb + self._ref_index(nb, n)
            pred = self.model.infer(feats[0, ids], masks_t[0, ids])
            pred = torch.tanh(self.model.decoder(pred[: len(nb)]))
            pred = ((pred + 1) / 2).cpu().permute(0, 2, 3, 1).numpy() * 255
            for i, idx in enumerate(nb):
                img = pred[i].astype(np.uint8) * bins[idx] + rgb[idx] * (1 - bins[idx])
                comp[idx] = img if comp[idx] is None else (comp[idx].astype(np.float32) + img) * 0.5
        return [cv2.cvtColor(np.clip(c, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR) for c in comp]
```

- [ ] **Step 5: Implement LAMA** `engine/vsr_engine/inpaint/lama.py` (chuyển từ `backend/inpaint/lama_inpaint.py`; khác upstream: đổi BGR↔RGB cho đúng model, chỉ ghép trong mask):
```python
import numpy as np
import cv2
import torch

from vsr_engine.inpaint._vendor.area import get_inpaint_area_by_mask
from vsr_engine.inpaint._vendor.lama_util import get_image, pad_img_to_modulo
from vsr_engine.inpaint.base import composite

_MINI_BATCH = 4


class LamaInpainter:
    def __init__(self, model_path, device):
        self.device = torch.device(device) if isinstance(device, str) else device
        self.model = torch.jit.load(str(model_path), map_location=self.device)
        self.model.eval()

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        H, W = mask.shape
        areas = get_inpaint_area_by_mask(W, H, int(W * 3 / 16), mask[:, :, None])
        out = [f.copy() for f in frames]
        for ymin, ymax, _, _ in areas:
            band_mask = mask[ymin:ymax]
            crops = [cv2.cvtColor(f[ymin:ymax], cv2.COLOR_BGR2RGB) for f in frames]
            filled = self._batch(crops, band_mask)
            for j, rgb in enumerate(filled):
                out[j][ymin:ymax] = composite(out[j][ymin:ymax], cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), band_mask)
        return out

    @torch.inference_mode()
    def _batch(self, images: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        h, w = mask.shape
        m = pad_img_to_modulo(get_image(mask), 8)
        results: list[np.ndarray] = []
        for s in range(0, len(images), _MINI_BATCH):
            batch = images[s : s + _MINI_BATCH]
            imgs = torch.from_numpy(np.stack([pad_img_to_modulo(get_image(i), 8) for i in batch])).to(self.device)
            masks = (torch.from_numpy(np.stack([m] * len(batch))).to(self.device) > 0).float()
            res = self.model(imgs, masks).permute(0, 2, 3, 1).cpu().numpy()
            results += [np.clip(r * 255, 0, 255).astype(np.uint8)[:h, :w] for r in res]
        if self.device.type == "cuda":
            torch.cuda.empty_cache()
        return results
```

- [ ] **Step 6: Chạy test** → `uv run pytest tests/test_inpaint.py -q` → tất cả pass (2 test `models` pass nếu đã fetch model, skip nếu chưa). Trên Mac, test chạy trên MPS. Nếu MPS báo op không hỗ trợ: đặt `PYTORCH_ENABLE_MPS_FALLBACK=1` trong `vsr_engine/__init__.py` (trước khi import torch) rồi chạy lại.

- [ ] **Step 7: Commit**
```bash
git add engine && git commit -m "feat(engine): vendor STTN-det and LAMA inpainters from VSR"
```

---

### Task 10: Pipeline `run_removal`

**Files:** Create `engine/vsr_engine/pipeline.py`, `engine/tests/test_pipeline.py`.

- [ ] **Step 1: Viết test fail**

`engine/tests/test_pipeline.py`:
```python
import threading

import numpy as np
import pytest

from vsr_engine.device import select_device
from vsr_engine.errors import Cancelled, ModelMissing
from vsr_engine.inpaint.registry import InpainterPool
from vsr_engine.media.probe import probe
from vsr_engine.media.reader import read_frames
from vsr_engine.pipeline import run_removal
from vsr_engine.project import Region, RemoveSpec
from tests.conftest import LOGO_BBOX


@pytest.fixture
def pool(settings):
    return InpainterPool(settings, select_device("cpu"))


def _spec(src, out, **kw):
    region = Region(id="logo", kind="static_logo", bbox=LOGO_BBOX, **kw)
    return RemoveSpec(source=str(src), output=str(out), quality="fast", regions=[region])


def test_removes_static_logo(sample_video, settings, pool, tmp_path):
    out = tmp_path / "clean.mp4"
    progress = []
    run_removal(_spec(sample_video, out), settings, pool, on_progress=lambda d, t: progress.append((d, t)))

    src_info, out_info = probe(str(sample_video), settings), probe(str(out), settings)
    assert out_info.frame_count == src_info.frame_count and out_info.has_audio
    x, y, w, h = LOGO_BBOX
    for a, b in zip(read_frames(src_info, settings), read_frames(out_info, settings)):
        assert a[y:y + h, x:x + w].mean() > 240           # gốc: hộp trắng
        assert b[y:y + h, x:x + w].mean() < 200           # đã xoá
        outside = np.ones(a.shape[:2], bool)
        outside[y - 8:y + h + 8, x - 8:x + w + 8] = False
        assert np.abs(a[outside].astype(int) - b[outside]).mean() < 4  # chỉ sai số encode
    assert progress[-1] == (50, 50)


def test_time_range_limits_processing(sample_video, settings, pool, tmp_path):
    out = tmp_path / "half.mp4"
    run_removal(_spec(sample_video, out, time_range=(0.0, 1.0)), settings, pool)
    info = probe(str(out), settings)
    frames = list(read_frames(info, settings))
    x, y, w, h = LOGO_BBOX
    assert frames[5][y:y + h, x:x + w].mean() < 200    # t=0.2s: đã xoá
    assert frames[40][y:y + h, x:x + w].mean() > 240   # t=1.6s: giữ nguyên


def test_cancel_cleans_up(sample_video, settings, pool, tmp_path):
    out = tmp_path / "c.mp4"
    cancel = threading.Event()
    cancel.set()
    with pytest.raises(Cancelled):
        run_removal(_spec(sample_video, out), settings, pool, cancel=cancel)
    assert list(tmp_path.iterdir()) == []


def test_missing_model_fails_before_writing(sample_video, settings, pool, tmp_path):
    out = tmp_path / "m.mp4"
    spec = RemoveSpec(source=str(sample_video), output=str(out), quality="balanced",
                      regions=[Region(id="l", kind="static_logo", bbox=LOGO_BBOX)])
    with pytest.raises(ModelMissing, match="lama"):
        run_removal(spec, settings, pool)
    assert list(tmp_path.iterdir()) == []
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/pipeline.py`:
```python
import threading
from collections.abc import Callable

from vsr_engine.config import Settings
from vsr_engine.errors import Cancelled, ModelMissing
from vsr_engine.inpaint.registry import InpainterPool, inpainter_name
from vsr_engine.masks import active_regions, build_mask
from vsr_engine.media.probe import probe
from vsr_engine.media.reader import read_frames
from vsr_engine.media.writer import VideoWriter
from vsr_engine.project import RemoveSpec
from vsr_engine.segments import segment_stream

ProgressFn = Callable[[int, int], None]  # (frames_done, frames_total)


def run_removal(
    spec: RemoveSpec,
    settings: Settings,
    pool: InpainterPool,
    on_progress: ProgressFn | None = None,
    cancel: threading.Event | None = None,
) -> None:
    info = probe(spec.source, settings)
    by_id = {r.id: r for r in spec.regions}
    names = {inpainter_name(spec.quality, r.kind) for r in spec.regions}
    missing = pool.missing_models(names)
    if missing:
        raise ModelMissing(f"Thiếu model: {', '.join(missing)}. Chạy scripts/fetch_models.py")
    inpainters = {n: pool.get(n) for n in names}

    def key_fn(idx: int) -> frozenset[str]:
        return frozenset(r.id for r in active_regions(spec.regions, idx / info.fps))

    total, done = info.frame_count, 0
    with VideoWriter(spec.output, info, settings, cuda=pool.device.kind == "cuda") as writer:
        for seg in segment_stream(read_frames(info, settings), key_fn, settings.chunk_size, settings.overlap):
            if cancel is not None and cancel.is_set():
                raise Cancelled("Đã huỷ")
            frames = seg.frames
            if seg.key:
                frames = _inpaint_segment(seg.context, frames, [by_id[i] for i in sorted(seg.key)],
                                          spec.quality, inpainters, info, settings)
            for f in frames:
                writer.write(f)
            done += len(frames)
            if on_progress:
                on_progress(min(done, total), total)


def _inpaint_segment(context, frames, regions, quality, inpainters, info, settings):
    """Gom Region theo inpainter, mỗi nhóm một mask; context chỉ để tham chiếu, bị cắt khỏi kết quả."""
    groups: dict[str, list] = {}
    for r in regions:
        groups.setdefault(inpainter_name(quality, r.kind), []).append(r)
    n_ctx = len(context)
    seq = list(context) + list(frames)
    for name, rs in groups.items():
        mask = build_mask(rs, (info.width, info.height), settings.dilate_px)
        seq = inpainters[name](seq, mask)
    return seq[n_ctx:]
```

- [ ] **Step 3: Chạy test** → `uv run pytest tests/test_pipeline.py -q` → `4 passed`. Nếu `test_removes_static_logo` fail ở ngưỡng `< 4` do encoder: in giá trị thực tế, chỉ nới tới tối đa 6 và ghi lý do trong comment.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): streaming removal pipeline"`

---

### Task 11: JobManager

**Files:** Create `engine/vsr_engine/jobs.py`, `engine/tests/test_jobs.py`.

- [ ] **Step 1: Viết test fail**

`engine/tests/test_jobs.py`:
```python
import threading
import time

from vsr_engine.jobs import JobManager


def wait(pred, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        if pred():
            return True
        time.sleep(0.02)
    return False


def test_runs_jobs_in_order_and_reports():
    seen, events = [], []

    def runner(spec, on_progress, cancel):
        seen.append(spec)
        on_progress(1, 2)
        on_progress(2, 2)

    jm = JobManager(runner, on_event=events.append)
    a, b = jm.submit("A"), jm.submit("B")
    assert wait(lambda: jm.get(b.id).status == "done")
    assert seen == ["A", "B"]
    assert jm.get(a.id).progress == 1.0
    assert {"job.updated"} == {e["type"] for e in events}
    jm.shutdown()


def test_failure_sets_error():
    def runner(spec, on_progress, cancel):
        raise ValueError("hỏng")

    jm = JobManager(runner)
    j = jm.submit("x")
    assert wait(lambda: jm.get(j.id).status == "failed")
    assert "hỏng" in jm.get(j.id).error
    jm.shutdown()


def test_cancel_running_and_queued():
    started = threading.Event()

    def runner(spec, on_progress, cancel):
        started.set()
        while not cancel.is_set():
            time.sleep(0.01)
        from vsr_engine.errors import Cancelled
        raise Cancelled("Đã huỷ")

    jm = JobManager(runner)
    a, b = jm.submit("A"), jm.submit("B")
    assert started.wait(5)
    jm.cancel(b.id)
    jm.cancel(a.id)
    assert wait(lambda: jm.get(a.id).status == "cancelled")
    assert jm.get(b.id).status == "cancelled"
    jm.shutdown()


def test_list_and_unknown():
    jm = JobManager(lambda s, p, c: None)
    j = jm.submit("x")
    assert [x.id for x in jm.list()] == [j.id]
    assert jm.get("nope") is None
    assert jm.cancel("nope") is False
    jm.shutdown()
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/jobs.py`:
```python
import queue
import threading
import time
import traceback
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from typing import Any

from vsr_engine.errors import Cancelled, EngineError

Runner = Callable[[Any, Callable[[int, int], None], threading.Event], None]


@dataclass
class Job:
    id: str
    spec: Any
    status: str = "queued"          # queued | running | done | failed | cancelled
    progress: float = 0.0
    fps: float | None = None
    eta_seconds: float | None = None
    error: str | None = None
    created_at: float = field(default_factory=time.time)
    cancel: threading.Event = field(default_factory=threading.Event, repr=False)

    def to_dict(self) -> dict:
        d = asdict(self)
        d.pop("cancel")
        spec = d.pop("spec")
        d["spec"] = spec.model_dump() if hasattr(spec, "model_dump") else spec
        return d


class JobManager:
    """Một worker thread: GPU chỉ chạy một job tại một thời điểm."""

    def __init__(self, runner: Runner, on_event: Callable[[dict], None] | None = None):
        self._runner = runner
        self._on_event = on_event or (lambda e: None)
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._queue: queue.Queue[str | None] = queue.Queue()
        self._worker = threading.Thread(target=self._loop, daemon=True)
        self._worker.start()

    def submit(self, spec: Any) -> Job:
        job = Job(id=uuid.uuid4().hex[:12], spec=spec)
        with self._lock:
            self._jobs[job.id] = job
        self._emit(job)
        self._queue.put(job.id)
        return job

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def list(self) -> list[Job]:
        return sorted(self._jobs.values(), key=lambda j: j.created_at)

    def cancel(self, job_id: str) -> bool:
        job = self._jobs.get(job_id)
        if job is None or job.status in ("done", "failed", "cancelled"):
            return False
        job.cancel.set()
        if job.status == "queued":
            job.status = "cancelled"
            self._emit(job)
        return True

    def shutdown(self) -> None:
        for job in list(self._jobs.values()):
            job.cancel.set()
        self._queue.put(None)
        self._worker.join(timeout=10)

    def _emit(self, job: Job) -> None:
        self._on_event({"type": "job.updated", "job": job.to_dict()})

    def _loop(self) -> None:
        while (job_id := self._queue.get()) is not None:
            job = self._jobs[job_id]
            if job.status == "cancelled":
                continue
            job.status = "running"
            self._emit(job)
            started = time.monotonic()

            def on_progress(done: int, total: int, job=job, started=started) -> None:
                elapsed = max(time.monotonic() - started, 1e-6)
                job.progress = done / total if total else 0.0
                job.fps = done / elapsed
                job.eta_seconds = (total - done) / job.fps if job.fps else None
                self._emit(job)

            try:
                self._runner(job.spec, on_progress, job.cancel)
                job.status, job.progress, job.eta_seconds = "done", 1.0, 0.0
            except Cancelled:
                job.status = "cancelled"
            except EngineError as e:
                job.status, job.error = "failed", str(e)
            except Exception as e:  # lỗi không lường trước: giữ traceback để báo cáo
                job.status, job.error = "failed", f"{e}\n{traceback.format_exc()}"
            self._emit(job)
```

- [ ] **Step 3: Chạy test** → `4 passed`.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): single-worker job manager"`

---

### Task 12: HTTP API (FastAPI)

**Files:** Create `engine/vsr_engine/api/__init__.py` (rỗng), `engine/vsr_engine/api/app.py`, `engine/tests/test_api.py`.

Endpoint (mọi request cần header `Authorization: Bearer <token>`; WebSocket dùng `?token=`):

| Method | Path | Mô tả |
|---|---|---|
| GET | `/system/health` | `{"status":"ok","version"}` |
| GET | `/system/info` | thiết bị, ffmpeg, model nào có/thiếu |
| POST | `/media/probe` | body `{"path"}` → VideoInfo |
| GET | `/media/frame?path=&t=` | `image/jpeg` |
| POST | `/remover/jobs` | body RemoveSpec → Job (201) |
| GET | `/jobs` · `/jobs/{id}` | danh sách / chi tiết |
| POST | `/jobs/{id}/cancel` | huỷ |
| WS | `/jobs/events?token=` | stream `{"type":"job.updated","job":{…}}` |

- [ ] **Step 1: Viết test fail**

`engine/tests/test_api.py`:
```python
import time

import pytest
from fastapi.testclient import TestClient

from vsr_engine.api.app import create_app
from vsr_engine.device import select_device
from tests.conftest import LOGO_BBOX

TOKEN = "t0k"
H = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings, TOKEN, select_device("cpu"))) as c:
        yield c


def test_requires_token(client):
    assert client.get("/system/health").status_code == 401
    assert client.get("/system/health", headers=H).json()["status"] == "ok"


def test_info(client):
    info = client.get("/system/info", headers=H).json()
    assert info["device"]["kind"] == "cpu"
    assert set(info["models"]) == {"sttn", "lama"}


def test_probe_and_frame(client, sample_video):
    r = client.post("/media/probe", json={"path": str(sample_video)}, headers=H)
    assert r.status_code == 200 and r.json()["width"] == 320
    r = client.post("/media/probe", json={"path": "/no/such.mp4"}, headers=H)
    assert r.status_code == 400
    r = client.get("/media/frame", params={"path": str(sample_video), "t": 0.5}, headers=H)
    assert r.headers["content-type"] == "image/jpeg"


def test_job_lifecycle_with_events(client, sample_video, tmp_path):
    spec = {
        "source": str(sample_video),
        "output": str(tmp_path / "o.mp4"),
        "quality": "fast",
        "regions": [{"id": "l", "kind": "static_logo", "bbox": list(LOGO_BBOX)}],
    }
    with client.websocket_connect(f"/jobs/events?token={TOKEN}") as ws:
        r = client.post("/remover/jobs", json=spec, headers=H)
        assert r.status_code == 201
        job_id = r.json()["id"]
        statuses = set()
        while "done" not in statuses and "failed" not in statuses:
            ev = ws.receive_json()
            if ev["job"]["id"] == job_id:
                statuses.add(ev["job"]["status"])
    assert "done" in statuses
    assert client.get(f"/jobs/{job_id}", headers=H).json()["progress"] == 1.0
    assert (tmp_path / "o.mp4").exists()


def test_ws_rejects_bad_token(client):
    with pytest.raises(Exception):
        with client.websocket_connect("/jobs/events?token=bad") as ws:
            ws.receive_json()


def test_invalid_spec_422(client, sample_video, tmp_path):
    spec = {"source": str(sample_video), "output": str(tmp_path / "o.mp4"),
            "regions": [{"id": "w", "kind": "moving_watermark", "bbox": [0, 0, 5, 5]}]}
    assert client.post("/remover/jobs", json=spec, headers=H).status_code == 422


def test_cancel_unknown_404(client):
    assert client.post("/jobs/nope/cancel", headers=H).status_code == 404
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/api/app.py`:
```python
import asyncio
import secrets
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

from vsr_engine import __version__
from vsr_engine.config import Settings
from vsr_engine.device import DeviceInfo
from vsr_engine.errors import EngineError
from vsr_engine.inpaint.registry import MODEL_FILES, InpainterPool
from vsr_engine.jobs import JobManager
from vsr_engine.media.probe import probe
from vsr_engine.media.reader import read_frame_jpeg
from vsr_engine.pipeline import run_removal
from vsr_engine.project import RemoveSpec


class PathBody(BaseModel):
    path: str


def create_app(settings: Settings, token: str, device: DeviceInfo) -> FastAPI:
    pool = InpainterPool(settings, device)
    subscribers: set[asyncio.Queue] = set()
    state: dict = {}

    def broadcast(event: dict) -> None:  # gọi từ worker thread
        loop = state.get("loop")
        if loop is None:
            return
        for q in list(subscribers):
            loop.call_soon_threadsafe(q.put_nowait, event)

    def runner(spec, on_progress, cancel):
        run_removal(spec, settings, pool, on_progress=on_progress, cancel=cancel)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state["loop"] = asyncio.get_running_loop()
        state["jobs"] = JobManager(runner, on_event=broadcast)
        yield
        state["jobs"].shutdown()

    app = FastAPI(title="vsr-engine", version=__version__, lifespan=lifespan)

    def auth(request: Request) -> None:
        if not secrets.compare_digest(request.headers.get("authorization", ""), f"Bearer {token}"):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")

    def jobs() -> JobManager:
        return state["jobs"]

    @app.exception_handler(EngineError)
    async def _engine_error(_, exc: EngineError):
        return JSONResponse({"detail": str(exc)}, status_code=400)

    @app.get("/system/health", dependencies=[Depends(auth)])
    def health():
        return {"status": "ok", "version": __version__}

    @app.get("/system/info", dependencies=[Depends(auth)])
    def info():
        return {
            "version": __version__,
            "device": {"kind": device.kind, "name": device.name},
            "ffmpeg": settings.ffmpeg,
            "models_dir": str(settings.models_dir),
            "models": {n: (settings.models_dir / p).exists() for n, p in MODEL_FILES.items()},
        }

    @app.post("/media/probe", dependencies=[Depends(auth)])
    def media_probe(body: PathBody):
        return probe(body.path, settings).to_dict()

    @app.get("/media/frame", dependencies=[Depends(auth)])
    def media_frame(path: str, t: float = 0.0):
        return Response(read_frame_jpeg(path, t, settings), media_type="image/jpeg")

    @app.post("/remover/jobs", status_code=201, dependencies=[Depends(auth)])
    def remover_submit(spec: RemoveSpec):
        return jobs().submit(spec).to_dict()

    @app.get("/jobs", dependencies=[Depends(auth)])
    def jobs_list():
        return [j.to_dict() for j in jobs().list()]

    @app.get("/jobs/{job_id}", dependencies=[Depends(auth)])
    def jobs_get(job_id: str):
        job = jobs().get(job_id)
        if job is None:
            raise HTTPException(404, "job not found")
        return job.to_dict()

    @app.post("/jobs/{job_id}/cancel", dependencies=[Depends(auth)])
    def jobs_cancel(job_id: str):
        if jobs().get(job_id) is None:
            raise HTTPException(404, "job not found")
        return {"cancelled": jobs().cancel(job_id)}

    @app.websocket("/jobs/events")
    async def jobs_events(ws: WebSocket):
        if not secrets.compare_digest(ws.query_params.get("token", ""), token):
            await ws.close(code=1008)
            return
        await ws.accept()
        q: asyncio.Queue = asyncio.Queue()
        subscribers.add(q)
        try:
            while True:
                await ws.send_json(await q.get())
        except WebSocketDisconnect:
            pass
        finally:
            subscribers.discard(q)

    return app
```

- [ ] **Step 3: Chạy test** → `uv run pytest tests/test_api.py -q` → `7 passed`.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): FastAPI server with token auth and job events"`

---

### Task 13: CLI (`serve`, `remove`)

**Files:** Create `engine/vsr_engine/__main__.py`, `engine/tests/test_cli.py`.

Giao thức `serve` (để Electron dùng ở GĐ1): bind `127.0.0.1` port ngẫu nhiên, in **một dòng JSON** ra stdout `{"event":"ready","port":N}` rồi chạy server. Token lấy từ env `VSR_TOKEN` (không đặt trên command line để tránh lộ qua danh sách process).

- [ ] **Step 1: Viết test fail**

`engine/tests/test_cli.py`:
```python
import json
import os
import subprocess
import sys
import urllib.request

from tests.conftest import LOGO_BBOX


def test_remove_cli(sample_video, tmp_path):
    out = tmp_path / "cli.mp4"
    bbox = ",".join(map(str, LOGO_BBOX))
    r = subprocess.run(
        [sys.executable, "-m", "vsr_engine", "remove", "-i", str(sample_video), "-o", str(out),
         "--bbox", bbox, "--kind", "static_logo", "--quality", "fast", "--device", "cpu"],
        capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stderr
    assert out.exists()


def test_remove_cli_bad_input(tmp_path):
    r = subprocess.run(
        [sys.executable, "-m", "vsr_engine", "remove", "-i", str(tmp_path / "x.mp4"),
         "-o", str(tmp_path / "y.mp4"), "--bbox", "0,0,5,5", "--device", "cpu"],
        capture_output=True, text=True,
    )
    assert r.returncode == 1 and "Lỗi" in r.stderr


def test_serve_announces_port():
    env = {**os.environ, "VSR_TOKEN": "abc"}
    p = subprocess.Popen([sys.executable, "-m", "vsr_engine", "serve", "--device", "cpu"],
                         stdout=subprocess.PIPE, text=True, env=env)
    try:
        ready = json.loads(p.stdout.readline())
        assert ready["event"] == "ready"
        req = urllib.request.Request(f"http://127.0.0.1:{ready['port']}/system/health",
                                     headers={"Authorization": "Bearer abc"})
        assert json.load(urllib.request.urlopen(req, timeout=10))["status"] == "ok"
    finally:
        p.terminate()
        p.wait(10)
```
Run → FAIL.

- [ ] **Step 2: Implement** `engine/vsr_engine/__main__.py`:
```python
import argparse
import json
import os
import secrets
import socket
import sys


def _cmd_remove(args) -> int:
    from vsr_engine.config import Settings
    from vsr_engine.device import select_device
    from vsr_engine.errors import EngineError
    from vsr_engine.inpaint.registry import InpainterPool
    from vsr_engine.pipeline import run_removal
    from vsr_engine.project import Region, RemoveSpec

    try:
        settings = Settings.load(device=args.device)
        regions = [
            Region(id=f"r{i}", kind=args.kind, bbox=tuple(int(v) for v in b.split(",")))
            for i, b in enumerate(args.bbox)
        ]
        spec = RemoveSpec(source=args.input, output=args.output, quality=args.quality, regions=regions)
        pool = InpainterPool(settings, select_device(settings.device))

        def progress(done: int, total: int) -> None:
            print(f"\r{done}/{total} frames", end="", file=sys.stderr, flush=True)

        run_removal(spec, settings, pool, on_progress=progress)
        print(f"\nXong: {args.output}", file=sys.stderr)
        return 0
    except (EngineError, ValueError) as e:
        print(f"\nLỗi: {e}", file=sys.stderr)
        return 1


def _cmd_serve(args) -> int:
    import uvicorn

    from vsr_engine.api.app import create_app
    from vsr_engine.config import Settings
    from vsr_engine.device import select_device

    token = os.environ.get("VSR_TOKEN") or secrets.token_urlsafe(24)
    settings = Settings.load(device=args.device)
    app = create_app(settings, token, select_device(settings.device))

    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", args.port))
    print(json.dumps({"event": "ready", "port": sock.getsockname()[1]}), flush=True)

    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    server.run(sockets=[sock])
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="vsr_engine")
    sub = p.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("remove", help="Xoá subtitle/logo khỏi một video")
    r.add_argument("-i", "--input", required=True)
    r.add_argument("-o", "--output", required=True)
    r.add_argument("--bbox", action="append", required=True, help="x,y,w,h (lặp lại cho nhiều vùng)")
    r.add_argument("--kind", default="subtitle", choices=["subtitle", "static_logo"])
    r.add_argument("--quality", default="balanced", choices=["fast", "balanced"])
    r.add_argument("--device", default="auto")
    r.set_defaults(func=_cmd_remove)

    s = sub.add_parser("serve", help="Chạy HTTP API local (cho app desktop)")
    s.add_argument("--port", type=int, default=0)
    s.add_argument("--device", default="auto")
    s.set_defaults(func=_cmd_serve)

    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
```

- [ ] **Step 3: Chạy test** → `uv run pytest tests/test_cli.py -q` → `3 passed`. Rồi chạy toàn bộ: `uv run pytest -q` → tất cả pass.
- [ ] **Step 4: Commit** `git add engine && git commit -m "feat(engine): CLI with remove and serve commands"`

---

### Task 14: CI & README

**Files:** Create `.github/workflows/engine.yml`, `engine/README.md`.

- [ ] **Step 1: Workflow** `.github/workflows/engine.yml`:
```yaml
name: engine
on:
  push:
    paths: ["engine/**", ".github/workflows/engine.yml"]
  pull_request:
    paths: ["engine/**", ".github/workflows/engine.yml"]
jobs:
  test:
    strategy:
      fail-fast: false
      matrix:
        os: [macos-14, windows-latest]
    runs-on: ${{ matrix.os }}
    defaults:
      run:
        working-directory: engine
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v5
      - uses: FedericoCarboni/setup-ffmpeg@v3
      - run: uv sync
      - run: uv run pytest -q -m "not models"
```

- [ ] **Step 2: README** `engine/README.md`:
````markdown
# vsr-engine

Engine xoá subtitle/logo của SubtitleRemover (headless). Dựa trên video-subtitle-remover (Apache-2.0).

## Dev

```bash
cd engine
uv sync
uv run python scripts/fetch_models.py      # tải STTN-det + LAMA (~270MB) vào ~/.subtitle-remover/models
uv run pytest -q
```

Cần `ffmpeg`/`ffprobe` trong PATH (hoặc đặt `VSR_FFMPEG`, `VSR_FFPROBE`).

## CLI

```bash
uv run python -m vsr_engine remove -i in.mp4 -o out.mp4 --bbox 100,600,1080,90 --kind subtitle
uv run python -m vsr_engine remove -i in.mp4 -o out.mp4 --bbox 1700,40,180,80 --kind static_logo --quality fast
VSR_TOKEN=secret uv run python -m vsr_engine serve   # in {"event":"ready","port":N}
```

## Chất lượng

| quality | subtitle | static_logo |
|---|---|---|
| fast | STTN | OpenCV |
| balanced | STTN | LAMA |

## GPU trên Windows

- NVIDIA: `uv pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126`
- AMD/Intel: `uv pip install torch==2.4.1 torchvision==0.19.1 torch-directml`

Biến môi trường: `VSR_MODELS_DIR`, `VSR_FFMPEG`, `VSR_FFPROBE`.
````

- [ ] **Step 3: Commit** `git add .github engine/README.md && git commit -m "ci(engine): test on macOS and Windows; add engine README"`

---

### Task 15: Kiểm chứng thủ công (tiêu chí hoàn thành GĐ0)

- [ ] **macOS Apple Silicon:** `uv run pytest -q` (kể cả test `models`) pass; `/system/info` báo `device.kind == "mps"`. Chạy CLI `remove` trên một video thật 1080p có hardsub, `--quality balanced` và `fast`, mở output kiểm tra: subtitle biến mất, audio khớp, ghi lại fps xử lý.
- [ ] **Windows (NVIDIA):** cài torch CUDA theo README, `/system/info` báo `cuda`; chạy CLI như trên, encoder auto chọn `h264_nvenc`.
- [ ] **Windows (AMD/Intel, DirectML):** cài torch-directml theo README, báo `dml`; STTN chạy trên DML, LAMA trên CPU; chạy CLI `--quality fast` thành công.
- [ ] **Windows CPU:** `--device cpu` chạy xong video 10 giây.
- [ ] Ghi kết quả (fps theo thiết bị, lỗi gặp phải) vào `docs/superpowers/notes/2026-xx-gd0-verification.md` và commit.

GĐ0 hoàn thành khi tất cả mục trên đạt. Lỗi riêng thiết bị (vd. op MPS/DML không hỗ trợ) được sửa trong engine trước khi sang GĐ1.

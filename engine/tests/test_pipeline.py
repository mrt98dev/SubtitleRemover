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


class HalfDetector:
    """Detector giả: chỉ 'thấy chữ' ở nửa sau video (dựa vào số lần gọi)."""

    def __init__(self, box, start_call):
        self.box, self.start_call, self.calls = box, start_call, 0

    def detect(self, img):
        self.calls += 1
        return [self.box] if self.calls > self.start_call else []


def test_subtitle_auto_only_touches_frames_with_text(sample_video, settings, pool, tmp_path, monkeypatch):
    from vsr_engine.inpaint import registry

    monkeypatch.setitem(registry._BY_QUALITY["fast"], "subtitle", "opencv")  # không cần model STTN trong test
    x, y, w, h = LOGO_BBOX
    region = Region(id="s", kind="subtitle", bbox=(x - 10, y - 10, w + 20, h + 20), detect="auto")
    spec = RemoveSpec(source=str(sample_video), output=str(tmp_path / "o.mp4"), quality="fast", regions=[region])
    # 50 frame, step = 0.2s*25 = 5 → 10 mẫu; chữ từ mẫu thứ 6 (frame 25) trở đi.
    det = HalfDetector((10, 10, w, h), start_call=5)
    progress = []
    run_removal(spec, settings, pool, detector=det, on_progress=lambda d, t: progress.append(d))
    assert det.calls == 10
    src, out = probe(str(sample_video), settings), probe(str(tmp_path / "o.mp4"), settings)
    frames = list(zip(read_frames(src, settings), read_frames(out, settings)))
    assert frames[5][1][y:y + h, x:x + w].mean() > 240   # chưa có chữ → giữ nguyên
    assert frames[40][1][y:y + h, x:x + w].mean() < 200  # có chữ → đã xoá
    assert progress == sorted(progress) and progress[-1] == 50


def test_region_mask_limits_changes(sample_video, settings, pool, tmp_path):
    from vsr_engine.masks import encode_mask

    x, y, w, h = LOGO_BBOX
    m = np.zeros((h, w), np.uint8)
    m[:, : w // 2] = 255  # chỉ nửa trái logo
    region = Region(id="l", kind="static_logo", bbox=LOGO_BBOX, mask=encode_mask(m))
    spec = RemoveSpec(source=str(sample_video), output=str(tmp_path / "m.mp4"), quality="fast", regions=[region])
    s2 = __import__("dataclasses").replace(settings, dilate_px=0)
    run_removal(spec, s2, pool)
    out = next(read_frames(probe(str(tmp_path / "m.mp4"), settings), settings))
    assert out[y + 5:y + h - 5, x + 3:x + w // 2 - 3].mean() < 200   # nửa trái đã xoá
    assert out[y + 5:y + h - 5, x + w // 2 + 4:x + w - 3].mean() > 230  # nửa phải còn


def test_disk_full(sample_video, settings, pool, tmp_path, monkeypatch):
    from collections import namedtuple

    from vsr_engine import pipeline
    from vsr_engine.errors import DiskFull

    monkeypatch.setattr(pipeline.shutil, "disk_usage", lambda p: namedtuple("U", "total used free")(1, 1, 1000))
    with pytest.raises(DiskFull):
        run_removal(_spec(sample_video, tmp_path / "d.mp4"), settings, pool)


def test_oom_is_reported(sample_video, settings, pool, tmp_path, monkeypatch):
    from vsr_engine.errors import OutOfMemory

    def boom(frames, mask):
        raise RuntimeError("MPS backend out of memory (MPS allocated: 9 GB)")

    monkeypatch.setattr(pool, "get", lambda name: boom)
    with pytest.raises(OutOfMemory):
        run_removal(_spec(sample_video, tmp_path / "x.mp4"), settings, pool)
    assert not (tmp_path / "x.part.mp4").exists()

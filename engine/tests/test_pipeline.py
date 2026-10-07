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

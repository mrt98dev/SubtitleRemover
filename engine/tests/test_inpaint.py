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

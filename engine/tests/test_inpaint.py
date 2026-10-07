import numpy as np
import pytest

from vsr_engine.config import default_models_dir
from vsr_engine.device import select_device
from vsr_engine.errors import ModelMissing
from vsr_engine.inpaint.opencv import OpenCVInpainter
from vsr_engine.inpaint.registry import MODEL_FILES, InpainterPool, inpainter_name

_HAVE = {n: (default_models_dir() / p).exists() for n, p in MODEL_FILES.items()}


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

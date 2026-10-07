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


def test_mask_png_roundtrip_and_resize():
    from vsr_engine.masks import decode_mask, encode_mask

    m = np.zeros((10, 20), np.uint8)
    m[2:8, 5:15] = 255
    back = decode_mask(encode_mask(m), 40, 20)
    assert back.shape == (20, 40) and back[10, 20] == 255 and back[0, 0] == 0


def test_build_mask_uses_region_mask_and_boxes():
    from vsr_engine.masks import encode_mask

    shape = np.zeros((10, 10), np.uint8)
    shape[0:5, 0:5] = 255  # chỉ góc trên trái của bbox
    r = Region(id="l", kind="static_logo", bbox=(20, 20, 10, 10), mask=encode_mask(shape))
    m = build_mask([r], (100, 50), dilate_px=0)
    assert m[22, 22] == 255 and m[27, 27] == 0 and m.sum() == 255 * 25
    s = Region(id="s", kind="subtitle", bbox=(0, 30, 100, 20), detect="auto")
    m2 = build_mask([s], (100, 50), dilate_px=0, boxes={"s": [(10, 35, 5, 5)]})
    assert m2.sum() == 255 * 25
    assert build_mask([s], (100, 50), 0, boxes={"s": []}).sum() == 0


def test_invalid_mask_raises():
    from vsr_engine.errors import EngineError

    r = Region(id="l", kind="static_logo", bbox=(0, 0, 5, 5), mask="not-png")
    with pytest.raises(EngineError):
        build_mask([r], (10, 10), 0)

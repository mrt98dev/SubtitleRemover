import subprocess

import cv2
import numpy as np
import pytest

from vsr_engine.detect.logo import refine_logo_mask
from vsr_engine.media.probe import probe
from vsr_engine.media.sampler import sample_crops

BBOX = (100, 60, 120, 120)
CIRCLE = (160, 120, 35)  # tâm x, y, bán kính (toạ độ frame)


def _video(tmp_path, settings, noisy: bool):
    logo = np.zeros((240, 320, 4), np.uint8)
    cv2.circle(logo, CIRCLE[:2], CIRCLE[2], (255, 255, 255, 255), -1)
    png = tmp_path / "logo.png"
    cv2.imwrite(str(png), logo)
    src = "color=gray:size=320x240:rate=25:duration=2" + (",noise=alls=90:allf=t" if noisy else "")
    out = tmp_path / ("noisy.mp4" if noisy else "static.mp4")
    subprocess.run([settings.ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", src, "-i", str(png),
                    "-filter_complex", "overlay=0:0", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(out)],
                   check=True)
    return probe(str(out), settings)


def test_refine_finds_circle(tmp_path, settings):
    info = _video(tmp_path, settings, noisy=True)
    crops = sample_crops(info, BBOX, 30, settings)
    assert crops.shape[1:] == (120, 120, 3) and crops.shape[0] >= 20
    mask = refine_logo_mask(crops)
    assert mask is not None
    truth = np.zeros((120, 120), np.uint8)
    cv2.circle(truth, (CIRCLE[0] - BBOX[0], CIRCLE[1] - BBOX[1]), CIRCLE[2], 255, -1)
    inter = np.logical_and(mask > 0, truth > 0).sum()
    union = np.logical_or(mask > 0, truth > 0).sum()
    assert inter / union >= 0.6


def test_refine_static_background_gives_none(tmp_path, settings):
    info = _video(tmp_path, settings, noisy=False)
    assert refine_logo_mask(sample_crops(info, BBOX, 20, settings)) is None


def test_sampler_rejects_outside(tmp_path, settings):
    from vsr_engine.errors import MediaError

    info = _video(tmp_path, settings, noisy=False)
    with pytest.raises(MediaError):
        sample_crops(info, (400, 400, 10, 10), 5, settings)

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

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

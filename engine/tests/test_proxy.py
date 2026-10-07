from vsr_engine.cache import is_inside_cache
from vsr_engine.media.probe import probe
from vsr_engine.media.proxy import cut_clip, make_proxy, proxy_path


def test_make_proxy_and_cache(sample_video, settings):
    info = probe(str(sample_video), settings)
    proxy_path(info.path, settings).unlink(missing_ok=True)  # cache dùng chung cả phiên test
    seen = []
    out = make_proxy(info, settings, on_progress=lambda d, t: seen.append((d, t)))
    p = probe(str(out), settings)
    assert p.height <= 540 and not p.has_audio
    assert abs(p.frame_count - info.frame_count) <= 2
    assert seen and seen[-1][0] == seen[-1][1]
    mtime = out.stat().st_mtime_ns
    assert make_proxy(info, settings) == out and out.stat().st_mtime_ns == mtime
    assert is_inside_cache(str(out), settings)
    assert not is_inside_cache(str(sample_video), settings)


def test_cut_clip(sample_video, settings, tmp_path):
    out = cut_clip(str(sample_video), 0.5, 1.0, tmp_path / "c.mp4", settings)
    p = probe(str(out), settings)
    assert abs(p.duration - 1.0) < 0.15 and p.has_audio

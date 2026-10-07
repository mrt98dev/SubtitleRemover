from pathlib import Path

import pytest

import vsr_engine
from vsr_engine.config import Settings, find_tool
from vsr_engine.errors import EngineError


def test_version():
    assert vsr_engine.__version__ == "0.2.0"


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

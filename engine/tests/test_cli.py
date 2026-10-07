import json
import os
import subprocess
import sys
import urllib.request

from tests.conftest import LOGO_BBOX


def test_remove_cli(sample_video, tmp_path):
    out = tmp_path / "cli.mp4"
    bbox = ",".join(map(str, LOGO_BBOX))
    r = subprocess.run(
        [sys.executable, "-m", "vsr_engine", "remove", "-i", str(sample_video), "-o", str(out),
         "--bbox", bbox, "--kind", "static_logo", "--quality", "fast", "--device", "cpu"],
        capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stderr
    assert out.exists()


def test_remove_cli_bad_input(tmp_path):
    r = subprocess.run(
        [sys.executable, "-m", "vsr_engine", "remove", "-i", str(tmp_path / "x.mp4"),
         "-o", str(tmp_path / "y.mp4"), "--bbox", "0,0,5,5", "--device", "cpu"],
        capture_output=True, text=True,
    )
    assert r.returncode == 1 and "Lỗi" in r.stderr


def test_serve_announces_port():
    env = {**os.environ, "VSR_TOKEN": "abc"}
    p = subprocess.Popen([sys.executable, "-m", "vsr_engine", "serve", "--device", "cpu"],
                         stdout=subprocess.PIPE, text=True, env=env)
    try:
        ready = json.loads(p.stdout.readline())
        assert ready["event"] == "ready"
        req = urllib.request.Request(f"http://127.0.0.1:{ready['port']}/system/health",
                                     headers={"Authorization": "Bearer abc"})
        assert json.load(urllib.request.urlopen(req, timeout=10))["status"] == "ok"
    finally:
        p.terminate()
        p.wait(10)

import time

import pytest
from fastapi.testclient import TestClient

from vsr_engine.api.app import create_app
from vsr_engine.device import select_device
from tests.conftest import LOGO_BBOX

TOKEN = "t0k"
H = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings, TOKEN, select_device("cpu"))) as c:
        yield c


def test_requires_token(client):
    assert client.get("/system/health").status_code == 401
    assert client.get("/system/health", headers=H).json()["status"] == "ok"


def test_info(client):
    info = client.get("/system/info", headers=H).json()
    assert info["device"]["kind"] == "cpu"
    assert set(info["models"]) == {"sttn", "lama"}


def test_probe_and_frame(client, sample_video):
    r = client.post("/media/probe", json={"path": str(sample_video)}, headers=H)
    assert r.status_code == 200 and r.json()["width"] == 320
    r = client.post("/media/probe", json={"path": "/no/such.mp4"}, headers=H)
    assert r.status_code == 400
    r = client.get("/media/frame", params={"path": str(sample_video), "t": 0.5}, headers=H)
    assert r.headers["content-type"] == "image/jpeg"


def test_job_lifecycle_with_events(client, sample_video, tmp_path):
    spec = {
        "source": str(sample_video),
        "output": str(tmp_path / "o.mp4"),
        "quality": "fast",
        "regions": [{"id": "l", "kind": "static_logo", "bbox": list(LOGO_BBOX)}],
    }
    with client.websocket_connect(f"/jobs/events?token={TOKEN}") as ws:
        r = client.post("/remover/jobs", json=spec, headers=H)
        assert r.status_code == 201
        job_id = r.json()["id"]
        statuses = set()
        while "done" not in statuses and "failed" not in statuses:
            ev = ws.receive_json()
            if ev["job"]["id"] == job_id:
                statuses.add(ev["job"]["status"])
    assert "done" in statuses
    assert client.get(f"/jobs/{job_id}", headers=H).json()["progress"] == 1.0
    assert (tmp_path / "o.mp4").exists()


def test_ws_rejects_bad_token(client):
    with pytest.raises(Exception):
        with client.websocket_connect("/jobs/events?token=bad") as ws:
            ws.receive_json()


def test_invalid_spec_422(client, sample_video, tmp_path):
    spec = {"source": str(sample_video), "output": str(tmp_path / "o.mp4"),
            "regions": [{"id": "w", "kind": "moving_watermark", "bbox": [0, 0, 5, 5]}]}
    assert client.post("/remover/jobs", json=spec, headers=H).status_code == 422


def test_cancel_unknown_404(client):
    assert client.post("/jobs/nope/cancel", headers=H).status_code == 404


def test_cors_preflight_without_token(client):
    r = client.options("/system/health", headers={
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
    })
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] in ("*", "http://localhost:5173")


def test_info_has_hardware(client):
    hw = client.get("/system/info", headers=H).json()["hardware"]
    assert hw["total_ram"] > 0 and hw["platform"]


def test_spec_encoder_field(client, sample_video, tmp_path):
    base = {"source": str(sample_video), "output": str(tmp_path / "o.mp4"), "quality": "fast",
            "regions": [{"id": "l", "kind": "static_logo", "bbox": list(LOGO_BBOX)}]}
    assert client.post("/remover/jobs", json={**base, "encoder": "bogus"}, headers=H).status_code == 422
    r = client.post("/remover/jobs", json={**base, "encoder": "libx264"}, headers=H)
    assert r.status_code == 201 and r.json()["spec"]["encoder"] == "libx264"

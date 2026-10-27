import asyncio
import os
import secrets
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel

from vsr_engine import __version__
from vsr_engine.config import Settings
from vsr_engine.device import DeviceInfo
from vsr_engine.errors import EngineError
from vsr_engine.inpaint.registry import MODEL_FILES, InpainterPool
from vsr_engine.jobs import JobManager
from vsr_engine.cache import is_inside_cache
from vsr_engine.media.probe import probe
from vsr_engine.media.proxy import make_proxy, proxy_path
from vsr_engine.media.reader import read_frame_jpeg
from vsr_engine.pipeline import run_removal
from vsr_engine.project import DetectRequest, PreviewRequest, RefineRequest, RemoveSpec
from vsr_engine.remover_jobs import run_detect, run_preview, run_refine
from vsr_engine.system import hardware_info


class PathBody(BaseModel):
    path: str


def create_app(settings: Settings, token: str, device: DeviceInfo) -> FastAPI:
    if device.kind == "mps":
        try:
            import torch
            torch.zeros(1).to("mps")
        except Exception:
            pass
    pool = InpainterPool(settings, device)
    subscribers: set[asyncio.Queue] = set()
    state: dict = {}

    def broadcast(event: dict) -> None:  # gọi từ worker thread
        loop = state.get("loop")
        if loop is None:
            return
        for q in list(subscribers):
            loop.call_soon_threadsafe(q.put_nowait, event)

    def runner(spec, on_progress, cancel):
        run_removal(spec, settings, pool, on_progress=on_progress, cancel=cancel)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state["loop"] = asyncio.get_running_loop()
        state["jobs"] = JobManager(runner, on_event=broadcast)
        yield
        state["jobs"].shutdown()

    app = FastAPI(title="vsr-engine", version=__version__, lifespan=lifespan)
    # Renderer Electron (origin file:// hoặc dev server) gọi thẳng engine; token vẫn bắt buộc ở mọi route.
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

    def auth(request: Request) -> None:
        if not secrets.compare_digest(request.headers.get("authorization", ""), f"Bearer {token}"):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")

    def jobs() -> JobManager:
        return state["jobs"]

    @app.exception_handler(EngineError)
    async def _engine_error(_, exc: EngineError):
        return JSONResponse({"detail": str(exc)}, status_code=400)

    @app.get("/system/health", dependencies=[Depends(auth)])
    def health():
        return {"status": "ok", "version": __version__}

    @app.get("/system/info", dependencies=[Depends(auth)])
    def info():
        return {
            "version": __version__,
            "device": {"kind": device.kind, "name": device.name},
            "ffmpeg": settings.ffmpeg,
            "models_dir": str(settings.models_dir),
            "models": {n: (settings.models_dir / p).exists() for n, p in MODEL_FILES.items()},
            "hardware": hardware_info(),
        }

    @app.post("/media/probe", dependencies=[Depends(auth)])
    def media_probe(body: PathBody):
        return probe(body.path, settings).to_dict()

    @app.get("/media/frame", dependencies=[Depends(auth)])
    def media_frame(path: str, t: float = 0.0):
        return Response(read_frame_jpeg(path, t, settings), media_type="image/jpeg")

    @app.post("/media/proxy", dependencies=[Depends(auth)])
    def media_proxy(body: PathBody):
        """Proxy đã có → trả ngay; chưa có → tạo job `proxy` (kết quả qua /jobs/events)."""
        info = probe(body.path, settings)
        out = proxy_path(body.path, settings)
        if out.exists():
            return {"job": None, "result": {"path": str(out)}}

        def run(_spec, on_progress, cancel):
            return {"path": str(make_proxy(info, settings, on_progress, cancel))}

        return {"job": jobs().submit({"path": body.path}, kind="proxy", runner=run).to_dict(), "result": None}

    @app.get("/media/file")
    def media_file(request: Request, path: str, token_q: str | None = Query(None, alias="token")):
        """Phát file trong cache (proxy/preview) cho thẻ <video>: token qua query hoặc header; hỗ trợ Range."""
        header_ok = secrets.compare_digest(request.headers.get("authorization", ""), f"Bearer {token}")
        if not header_ok and not secrets.compare_digest(token_q or "", token):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")
        if not is_inside_cache(path, settings):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "chỉ phục vụ file trong cache")
        if not os.path.isfile(path):
            raise HTTPException(404, "not found")
        return FileResponse(path)

    @app.post("/remover/jobs", status_code=201, dependencies=[Depends(auth)])
    def remover_submit(spec: RemoveSpec):
        return jobs().submit(spec).to_dict()

    @app.post("/remover/preview", status_code=201, dependencies=[Depends(auth)])
    def remover_preview(req: PreviewRequest):
        def run(_spec, on_progress, cancel):
            return run_preview(req, settings, pool, on_progress, cancel)

        return jobs().submit(req, kind="preview", runner=run).to_dict()

    @app.post("/remover/detect-subtitles", status_code=201, dependencies=[Depends(auth)])
    def remover_detect(req: DetectRequest):
        detector = pool.text_detector()  # thiếu model → 400 ngay, không đợi job

        def run(_spec, on_progress, cancel):
            return run_detect(req, settings, detector, on_progress)

        return jobs().submit(req, kind="detect", runner=run).to_dict()

    @app.post("/remover/refine-logo", dependencies=[Depends(auth)])
    def remover_refine(req: RefineRequest):
        return run_refine(req, settings)

    class TrackRequest(BaseModel):
        path: str
        bbox: tuple[int, int, int, int]
        t: float

    @app.post("/remover/track-watermark", dependencies=[Depends(auth)])
    def remover_track(req: TrackRequest):
        from vsr_engine.detect.watermark import track_watermark
        from vsr_engine.media.probe import probe
        info = probe(req.path, settings)
        
        def run(_spec, on_progress, cancel):
            return track_watermark(info, settings, req.t, req.bbox, on_progress, cancel)
            
        return jobs().submit(req, kind="track", runner=run).to_dict()

    @app.get("/jobs", dependencies=[Depends(auth)])
    def jobs_list():
        return [j.to_dict() for j in jobs().list()]

    @app.get("/jobs/{job_id}", dependencies=[Depends(auth)])
    def jobs_get(job_id: str):
        job = jobs().get(job_id)
        if job is None:
            raise HTTPException(404, "job not found")
        return job.to_dict()

    @app.post("/jobs/{job_id}/cancel", dependencies=[Depends(auth)])
    def jobs_cancel(job_id: str):
        if jobs().get(job_id) is None:
            raise HTTPException(404, "job not found")
        return {"cancelled": jobs().cancel(job_id)}

    @app.websocket("/jobs/events")
    async def jobs_events(ws: WebSocket):
        if not secrets.compare_digest(ws.query_params.get("token", ""), token):
            await ws.close(code=1008)
            return
        await ws.accept()
        q: asyncio.Queue = asyncio.Queue()
        subscribers.add(q)

        async def pump() -> None:
            while True:
                await ws.send_json(await q.get())

        # Chờ song song: gửi event và nhận "disconnect" — nếu chỉ chờ queue, client ngắt sẽ
        # không được phát hiện và handler treo mãi (chặn cả lúc shutdown).
        sender = asyncio.create_task(pump())
        sender.add_done_callback(lambda t: t.cancelled() or t.exception())  # tránh cảnh báo lỗi không ai đọc
        try:
            while (await ws.receive())["type"] != "websocket.disconnect":
                pass
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            sender.cancel()
            subscribers.discard(q)

    from vsr_engine.api.editor import editor_router
    app.include_router(editor_router, prefix="/editor", dependencies=[Depends(auth)])

    return app

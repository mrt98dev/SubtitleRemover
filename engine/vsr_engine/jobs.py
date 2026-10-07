import queue
import threading
import time
import traceback
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field, fields
from typing import Any

from vsr_engine.errors import Cancelled, EngineError

Runner = Callable[[Any, Callable[[int, int], None], threading.Event], Any]


@dataclass
class Job:
    id: str
    spec: Any
    kind: str = "remove"            # remove | proxy | preview | detect | track
    status: str = "queued"          # queued | running | done | failed | cancelled
    progress: float = 0.0
    fps: float | None = None
    eta_seconds: float | None = None
    error: str | None = None
    result: Any = None
    created_at: float = field(default_factory=time.time)
    cancel: threading.Event = field(default_factory=threading.Event, repr=False)
    runner: Runner | None = field(default=None, repr=False)

    def to_dict(self) -> dict:
        # Không dùng asdict(): nó deepcopy cả threading.Event (không pickle được).
        d = {f.name: getattr(self, f.name) for f in fields(self) if f.name not in ("cancel", "spec", "runner")}
        d["spec"] = self.spec.model_dump() if hasattr(self.spec, "model_dump") else self.spec
        return d


class JobManager:
    """Một worker thread: GPU chỉ chạy một job tại một thời điểm."""

    def __init__(self, runner: Runner, on_event: Callable[[dict], None] | None = None):
        self._runner = runner
        self._on_event = on_event or (lambda e: None)
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._queue: queue.Queue[str | None] = queue.Queue()
        self._worker = threading.Thread(target=self._loop, daemon=True)
        self._worker.start()

    def submit(self, spec: Any, kind: str = "remove", runner: Runner | None = None) -> Job:
        job = Job(id=uuid.uuid4().hex[:12], spec=spec, kind=kind, runner=runner)
        with self._lock:
            self._jobs[job.id] = job
        self._emit(job)
        self._queue.put(job.id)
        return job

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)

    def list(self) -> list[Job]:
        return sorted(self._jobs.values(), key=lambda j: j.created_at)

    def cancel(self, job_id: str) -> bool:
        job = self._jobs.get(job_id)
        if job is None or job.status in ("done", "failed", "cancelled"):
            return False
        job.cancel.set()
        if job.status == "queued":
            job.status = "cancelled"
            self._emit(job)
        return True

    def shutdown(self) -> None:
        for job in list(self._jobs.values()):
            job.cancel.set()
        self._queue.put(None)
        self._worker.join(timeout=10)

    def _emit(self, job: Job) -> None:
        self._on_event({"type": "job.updated", "job": job.to_dict()})

    def _loop(self) -> None:
        while (job_id := self._queue.get()) is not None:
            job = self._jobs[job_id]
            if job.status == "cancelled":
                continue
            job.status = "running"
            self._emit(job)
            started = time.monotonic()

            def on_progress(done: int, total: int, job=job, started=started) -> None:
                elapsed = max(time.monotonic() - started, 1e-6)
                job.progress = done / total if total else 0.0
                job.fps = done / elapsed
                job.eta_seconds = (total - done) / job.fps if job.fps else None
                self._emit(job)

            try:
                job.result = (job.runner or self._runner)(job.spec, on_progress, job.cancel)
                job.status, job.progress, job.eta_seconds = "done", 1.0, 0.0
            except Cancelled:
                job.status = "cancelled"
            except EngineError as e:
                job.status, job.error = "failed", str(e)
            except Exception as e:  # lỗi không lường trước: giữ traceback để báo cáo
                job.status, job.error = "failed", f"{e}\n{traceback.format_exc()}"
            self._emit(job)

import threading
import time

from vsr_engine.jobs import JobManager


def wait(pred, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        if pred():
            return True
        time.sleep(0.02)
    return False


def test_runs_jobs_in_order_and_reports():
    seen, events = [], []

    def runner(spec, on_progress, cancel):
        seen.append(spec)
        on_progress(1, 2)
        on_progress(2, 2)

    jm = JobManager(runner, on_event=events.append)
    a, b = jm.submit("A"), jm.submit("B")
    assert wait(lambda: jm.get(b.id).status == "done")
    assert seen == ["A", "B"]
    assert jm.get(a.id).progress == 1.0
    assert {"job.updated"} == {e["type"] for e in events}
    jm.shutdown()


def test_failure_sets_error():
    def runner(spec, on_progress, cancel):
        raise ValueError("hỏng")

    jm = JobManager(runner)
    j = jm.submit("x")
    assert wait(lambda: jm.get(j.id).status == "failed")
    assert "hỏng" in jm.get(j.id).error
    jm.shutdown()


def test_cancel_running_and_queued():
    started = threading.Event()

    def runner(spec, on_progress, cancel):
        started.set()
        while not cancel.is_set():
            time.sleep(0.01)
        from vsr_engine.errors import Cancelled
        raise Cancelled("Đã huỷ")

    jm = JobManager(runner)
    a, b = jm.submit("A"), jm.submit("B")
    assert started.wait(5)
    jm.cancel(b.id)
    jm.cancel(a.id)
    assert wait(lambda: jm.get(a.id).status == "cancelled")
    assert jm.get(b.id).status == "cancelled"
    jm.shutdown()


def test_list_and_unknown():
    jm = JobManager(lambda s, p, c: None)
    j = jm.submit("x")
    assert [x.id for x in jm.list()] == [j.id]
    assert jm.get("nope") is None
    assert jm.cancel("nope") is False
    jm.shutdown()


def test_job_kinds_with_custom_runner_and_result():
    def default(spec, on_progress, cancel):
        return None

    def custom(spec, on_progress, cancel):
        on_progress(1, 1)
        return {"a": spec}

    jm = JobManager(default)
    a = jm.submit("x", kind="detect", runner=custom)
    b = jm.submit("y")
    assert wait(lambda: jm.get(b.id).status == "done")
    d = jm.get(a.id).to_dict()
    assert d["kind"] == "detect" and d["result"] == {"a": "x"} and d["status"] == "done"
    assert jm.get(b.id).to_dict()["kind"] == "remove" and jm.get(b.id).result is None
    jm.shutdown()

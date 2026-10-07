import threading
from collections.abc import Callable

import psutil


def parent_alive(pid: int) -> bool:
    try:
        return psutil.pid_exists(pid) and psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
    except psutil.Error:
        return False


def start_watchdog(pid: int, on_dead: Callable[[], None], interval: float = 2.0) -> threading.Thread:
    """Gọi on_dead khi tiến trình `pid` (app desktop) chết, để sidecar không bị bỏ mồ côi."""

    def loop() -> None:
        stop = threading.Event()
        while not stop.wait(interval):
            if not parent_alive(pid):
                on_dead()
                return

    t = threading.Thread(target=loop, daemon=True, name="parent-watchdog")
    t.start()
    return t

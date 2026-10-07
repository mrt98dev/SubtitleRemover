import os
import subprocess
import sys
import threading

from vsr_engine.watchdog import parent_alive, start_watchdog


def test_parent_alive():
    assert parent_alive(os.getpid())
    assert not parent_alive(2**22 + 12345)


def test_watchdog_fires_when_parent_dies():
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    fired = threading.Event()
    start_watchdog(child.pid, fired.set, interval=0.05)
    assert not fired.wait(0.2)
    child.kill()
    child.wait()
    assert fired.wait(3)

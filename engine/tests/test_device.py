import sys

import pytest
import torch

from vsr_engine.device import select_device
from vsr_engine.errors import DeviceUnavailable


def test_cpu():
    d = select_device("cpu")
    assert d.kind == "cpu" and str(d.torch_device) == "cpu"


def test_auto_returns_known_kind():
    assert select_device("auto").kind in {"cuda", "dml", "mps", "cpu"}


@pytest.mark.skipif(not (sys.platform == "darwin" and torch.backends.mps.is_available()), reason="cần Apple Silicon")
def test_auto_prefers_mps_on_mac():
    assert select_device("auto").kind == "mps"


def test_unavailable_raises():
    if torch.cuda.is_available():
        pytest.skip("máy có CUDA")
    with pytest.raises(DeviceUnavailable):
        select_device("cuda")


def test_unknown_raises():
    with pytest.raises(DeviceUnavailable):
        select_device("tpu")

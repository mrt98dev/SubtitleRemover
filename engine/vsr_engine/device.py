import importlib.util
from dataclasses import dataclass
from typing import Any

import torch

from vsr_engine.errors import DeviceUnavailable


@dataclass(frozen=True)
class DeviceInfo:
    kind: str           # cuda | dml | mps | cpu
    name: str
    torch_device: Any


def _cuda() -> DeviceInfo | None:
    if torch.cuda.is_available():
        return DeviceInfo("cuda", torch.cuda.get_device_name(0), torch.device("cuda:0"))
    return None


def _dml() -> DeviceInfo | None:
    if importlib.util.find_spec("torch_directml") is None:
        return None
    import torch_directml

    idx = torch_directml.default_device()
    return DeviceInfo("dml", torch_directml.device_name(idx), torch_directml.device(idx))


def _mps() -> DeviceInfo | None:
    if torch.backends.mps.is_available() and torch.backends.mps.is_built():
        return DeviceInfo("mps", "Apple GPU (MPS)", torch.device("mps"))
    return None


def _cpu() -> DeviceInfo:
    return DeviceInfo("cpu", "CPU", torch.device("cpu"))


_PROBES = {"cuda": _cuda, "dml": _dml, "mps": _mps, "cpu": _cpu}


def select_device(pref: str = "auto") -> DeviceInfo:
    if pref == "auto":
        for kind in ("cuda", "dml", "mps"):
            found = _PROBES[kind]()
            if found:
                return found
        return _cpu()
    if pref not in _PROBES:
        raise DeviceUnavailable(f"Thiết bị không hợp lệ: {pref}")
    found = _PROBES[pref]()
    if found is None:
        raise DeviceUnavailable(f"Thiết bị {pref} không khả dụng trên máy này")
    return found

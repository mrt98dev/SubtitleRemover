import hashlib
import importlib.util
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "build_runtime_pack", Path(__file__).resolve().parents[1] / "scripts" / "build_runtime_pack.py")
brp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(brp)


def test_pack_ids():
    assert brp.pack_ids() == ["mac-arm64-mps", "win-x64-cuda", "win-x64-directml", "win-x64-cpu"]


def test_torch_spec():
    cuda = brp.torch_spec("win-x64-cuda")
    assert "cu126" in cuda["index_url"] and cuda["packages"] == ["torch", "torchvision"]
    dml = brp.torch_spec("win-x64-directml")
    assert dml["packages"] == ["torch==2.4.1", "torchvision==0.19.1", "torch-directml"]
    assert brp.torch_spec("win-x64-cpu")["index_url"].endswith("/cpu")
    assert brp.torch_spec("mac-arm64-mps")["index_url"] is None


def test_python_exe(tmp_path):
    assert brp.python_exe(tmp_path, "win-x64-cpu") == tmp_path / "python" / "python.exe"
    assert brp.python_exe(tmp_path, "mac-arm64-mps") == tmp_path / "python" / "bin" / "python3"


def test_filter_requirements():
    req = "# c\nnumpy==2.0\n    # via x\ntorch==2.8 ; sys_platform == 'darwin'\ntorchvision==0.23\nsympy==1.13\n"
    out = brp.filter_requirements(req, drop={"torch", "torchvision"})
    assert out.splitlines() == ["numpy==2.0", "sympy==1.13"]


def test_manifest_entry(tmp_path):
    f = tmp_path / "p.tar.gz"
    f.write_bytes(b"hello")
    e = brp.manifest_entry(f, "mac-arm64-mps", "0.1.0", "https://x/y")
    assert e == {"version": "0.1.0", "size": 5, "sha256": hashlib.sha256(b"hello").hexdigest(),
                 "urls": ["https://x/y/p.tar.gz"]}

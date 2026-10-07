"""Build "runtime pack": python-build-standalone + dependency của vsr_engine (torch theo accelerator).

Mã nguồn vsr_engine KHÔNG nằm trong pack (đi kèm bộ cài app, chạy qua PYTHONPATH).

    uv run python scripts/build_runtime_pack.py --pack mac-arm64-mps --out dist/runtime \
        [--base-url https://github.com/<owner>/SubtitleRemover/releases/download/runtime-v0.1.0]

Kết quả: <out>/<pack>-<version>.tar.gz (bên trong là thư mục python/) và <out>/<pack>.json (entry manifest).
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1]
PYTHON_VERSION = "3.12"

_PACKS = {
    "mac-arm64-mps": {"index_url": None, "packages": ["torch", "torchvision"]},
    "win-x64-cuda": {"index_url": "https://download.pytorch.org/whl/cu126", "packages": ["torch", "torchvision"]},
    # torch-directml chỉ có bản cho torch 2.4.1.
    "win-x64-directml": {"index_url": None, "packages": ["torch==2.4.1", "torchvision==0.19.1", "torch-directml"]},
    "win-x64-cpu": {"index_url": "https://download.pytorch.org/whl/cpu", "packages": ["torch", "torchvision"]},
}
# Thư mục to mà runtime không cần.
_PRUNE = {"__pycache__", "test", "tests", "idlelib", "tkinter", "turtledemo", "ensurepip"}


def pack_ids() -> list[str]:
    return list(_PACKS)


def torch_spec(pack: str) -> dict:
    return _PACKS[pack]


def python_exe(root: Path, pack: str) -> Path:
    if pack.startswith("win-"):
        return root / "python" / "python.exe"
    return root / "python" / "bin" / "python3"


def filter_requirements(text: str, drop: set[str]) -> str:
    keep = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        name = s.split(";")[0].split("==")[0].split(">=")[0].strip().lower()
        if name in drop:
            continue
        keep.append(s)
    return "\n".join(keep) + "\n"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# GitHub Releases giới hạn 2GB mỗi file; pack CUDA lớn hơn nên được chia phần (app tải từng phần rồi ghép).
SPLIT_SIZE = 1900 * 1024 * 1024


def split_file(path: Path, part_size: int) -> list[Path]:
    """Chia `path` thành `<name>.001`, `.002`… (xoá file gốc). Không chia nếu nhỏ hơn part_size."""
    if path.stat().st_size <= part_size:
        return [path]
    parts = []
    with path.open("rb") as f:
        i = 1
        while chunk := f.read(part_size):
            part = path.with_name(f"{path.name}.{i:03d}")
            part.write_bytes(chunk)
            parts.append(part)
            i += 1
    path.unlink()
    return parts


def manifest_entry(archive: Path, pack: str, version: str, base_url: str, parts: list[Path] | None = None) -> dict:
    base = base_url.rstrip("/")
    if parts and parts != [archive]:
        h = hashlib.sha256()
        for p in parts:
            with p.open("rb") as f:
                for chunk in iter(lambda: f.read(1 << 20), b""):
                    h.update(chunk)
        return {
            "version": version,
            "size": sum(p.stat().st_size for p in parts),
            "sha256": h.hexdigest(),
            "urls": [],
            "parts": [{"urls": [f"{base}/{p.name}"], "size": p.stat().st_size} for p in parts],
        }
    return {
        "version": version,
        "size": archive.stat().st_size,
        "sha256": sha256_file(archive),
        "urls": [f"{base}/{archive.name}"],
    }


def _run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    print("+", " ".join(map(str, cmd)), flush=True)
    return subprocess.run(cmd, check=True, **kw)


def _install_python(stage: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        _run(["uv", "python", "install", PYTHON_VERSION, "--install-dir", tmp, "--no-bin"])
        src = next(p for p in Path(tmp).iterdir() if p.is_dir() and p.name.startswith("cpython-"))
        shutil.copytree(src, stage / "python", symlinks=True)


def _prune(root: Path) -> None:
    """Xoá __pycache__ và vài thư mục stdlib/test lớn mà runtime không dùng."""
    for p in sorted(root.rglob("*"), key=lambda p: -len(p.parts)):
        if not p.is_dir():
            continue
        in_site = "site-packages" in p.parts
        stdlib_extra = not in_site and p.name in _PRUNE
        if p.name == "__pycache__" or stdlib_extra or (in_site and p.name == "tests"):
            shutil.rmtree(p, ignore_errors=True)


def build(pack: str, out: Path, version: str, base_url: str, split_size: int = SPLIT_SIZE) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        stage = Path(tmp)
        _install_python(stage)
        py = python_exe(stage, pack)
        exported = _run(["uv", "export", "--no-dev", "--no-hashes", "--no-emit-project", "--frozen"],
                        cwd=ENGINE, capture_output=True, text=True).stdout
        req = stage / "requirements.txt"
        req.write_text(filter_requirements(exported, {"torch", "torchvision"}))
        base = ["uv", "pip", "install", "--python", str(py), "--break-system-packages", "--link-mode", "copy"]
        _run([*base, "-r", str(req)])
        spec = torch_spec(pack)
        idx = ["--index-url", spec["index_url"], "--extra-index-url", "https://pypi.org/simple"] if spec["index_url"] else []
        _run([*base, *idx, *spec["packages"]])
        _run([str(py), "-c", "import torch, cv2, numpy, fastapi, uvicorn, psutil; print('torch', torch.__version__)"])
        req.unlink()
        _prune(stage / "python")
        archive = out / f"{pack}-{version}.tar.gz"
        with tarfile.open(archive, "w:gz", compresslevel=6) as tar:
            tar.add(stage / "python", arcname="python")
    # Tính entry trước khi chia (sha256 của cả file = sha256 các phần nối lại).
    size, digest = archive.stat().st_size, sha256_file(archive)
    parts = split_file(archive, split_size)
    entry = manifest_entry(archive, pack, version, base_url, parts) if len(parts) > 1 else {
        "version": version, "size": size, "sha256": digest, "urls": [f"{base_url.rstrip('/')}/{archive.name}"]}
    (out / f"{pack}.json").write_text(json.dumps({pack: entry}, indent=2))
    return entry


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pack", required=True, choices=pack_ids())
    ap.add_argument("--out", default=str(ENGINE / "dist" / "runtime"))
    ap.add_argument("--version", default=None, help="mặc định = version trong pyproject")
    ap.add_argument("--base-url", default=None, help="URL thư mục chứa pack (mặc định file:// tới --out)")
    a = ap.parse_args()
    out = Path(a.out).resolve()
    version = a.version or _engine_version()
    entry = build(a.pack, out, version, a.base_url or out.as_uri())
    print(json.dumps(entry, indent=2))
    return 0


def _engine_version() -> str:
    import tomllib

    return tomllib.loads((ENGINE / "pyproject.toml").read_text())["project"]["version"]


if __name__ == "__main__":
    sys.exit(main())

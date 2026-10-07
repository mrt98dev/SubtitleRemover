"""Tải weights STTN-det, LAMA và PP-OCRv5 det từ VSR (pin commit) vào models_dir, ghép file bị chia nhỏ."""
import csv
import io
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from vsr_engine.config import default_models_dir  # noqa: E402

COMMIT = "e109b9ddc1d0e8f153199dfa05c1d767546906d8"
# PP-OCRv5 mobile det (ONNX, Apache-2.0), pin commit.
OCR_DET_URL = ("https://huggingface.co/ilaylow/PP_OCRv5_mobile_onnx/resolve/"
               "f97b337b3ac256f9dffcac5fc53955082d919d58/ppocrv5_det.onnx")
RAW = f"https://raw.githubusercontent.com/YaoFANGUK/video-subtitle-remover/{COMMIT}/backend/models"


def get(url: str) -> bytes:
    print(f"  ↓ {url}")
    with urllib.request.urlopen(url) as r:
        return r.read()


def fetch_single(rel: str, dest: Path) -> None:
    if dest.exists():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(get(f"{RAW}/{rel}"))


def fetch_split(folder: str, dest: Path) -> None:
    """Upstream chia file >50MB thành phần _1, _2… theo fs_manifest.csv."""
    if dest.exists():
        return
    manifest = get(f"{RAW}/{folder}/fs_manifest.csv").decode()
    parts = [row["filename"] for row in csv.DictReader(io.StringIO(manifest))]
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".download")
    with tmp.open("wb") as out:
        for p in parts:
            out.write(get(f"{RAW}/{folder}/{p}"))
    tmp.rename(dest)


def main() -> None:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else default_models_dir()
    print(f"models_dir = {root}")
    fetch_single("sttn-det/sttn.pth", root / "sttn-det" / "sttn.pth")
    fetch_split("big-lama", root / "big-lama" / "big-lama.pt")
    dest = root / "ppocr-det" / "ppocrv5_mobile_det.onnx"
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(get(OCR_DET_URL))
    print("Xong.")


if __name__ == "__main__":
    main()

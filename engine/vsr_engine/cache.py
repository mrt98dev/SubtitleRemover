import hashlib
import os
from pathlib import Path

from vsr_engine.config import Settings


def proxy_key(path: str) -> str:
    """Khoá cache theo đường dẫn + kích thước + mtime: file nguồn đổi thì proxy được tạo lại."""
    st = os.stat(path)
    raw = f"{os.path.abspath(path)}|{st.st_size}|{st.st_mtime_ns}"
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def cache_subdir(settings: Settings, name: str) -> Path:
    d = settings.cache_dir / name
    d.mkdir(parents=True, exist_ok=True)
    return d


def is_inside_cache(path: str, settings: Settings) -> bool:
    try:
        Path(path).resolve().relative_to(settings.cache_dir.resolve())
        return True
    except (ValueError, OSError):
        return False

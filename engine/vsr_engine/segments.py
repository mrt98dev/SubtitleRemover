from collections.abc import Callable, Hashable, Iterator
from dataclasses import dataclass, field
from typing import Any


@dataclass
class Segment:
    key: Hashable
    context: list[Any]      # frame gốc trước đó (chỉ để tham chiếu, không ghi ra)
    frames: list[Any]
    start: int              # index frame đầu tiên của `frames`
    extra: dict = field(default_factory=dict)


def segment_stream(
    items: Iterator[Any],
    key_fn: Callable[[int], Hashable],
    chunk_size: int,
    overlap: int,
) -> Iterator[Segment]:
    buf: list[Any] = []
    buf_key: Hashable = None
    buf_start = 0
    context: list[Any] = []

    for idx, item in enumerate(items):
        key = key_fn(idx)
        if buf and (key != buf_key or len(buf) >= chunk_size):
            yield Segment(buf_key, context, buf, buf_start)
            context = buf[-overlap:] if (key == buf_key and overlap > 0) else []
            buf = []
        if not buf:
            buf_key, buf_start = key, idx
        buf.append(item)

    if buf:
        yield Segment(buf_key, context, buf, buf_start)

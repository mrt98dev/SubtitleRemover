import dataclasses
import threading
from collections.abc import Callable

from vsr_engine.config import Settings
from vsr_engine.errors import Cancelled, ModelMissing
from vsr_engine.inpaint.registry import InpainterPool, inpainter_name
from vsr_engine.masks import active_regions, build_mask
from vsr_engine.media.probe import probe
from vsr_engine.media.reader import read_frames
from vsr_engine.media.writer import VideoWriter
from vsr_engine.project import RemoveSpec
from vsr_engine.segments import segment_stream

ProgressFn = Callable[[int, int], None]  # (frames_done, frames_total)


def run_removal(
    spec: RemoveSpec,
    settings: Settings,
    pool: InpainterPool,
    on_progress: ProgressFn | None = None,
    cancel: threading.Event | None = None,
) -> None:
    if spec.encoder != "auto":
        settings = dataclasses.replace(settings, encoder=spec.encoder)
    info = probe(spec.source, settings)
    by_id = {r.id: r for r in spec.regions}
    names = {inpainter_name(spec.quality, r.kind) for r in spec.regions}
    missing = pool.missing_models(names)
    if missing:
        raise ModelMissing(f"Thiếu model: {', '.join(missing)}. Chạy scripts/fetch_models.py")
    inpainters = {n: pool.get(n) for n in names}

    def key_fn(idx: int) -> frozenset[str]:
        return frozenset(r.id for r in active_regions(spec.regions, idx / info.fps))

    total, done = info.frame_count, 0
    with VideoWriter(spec.output, info, settings, cuda=pool.device.kind == "cuda") as writer:
        for seg in segment_stream(read_frames(info, settings), key_fn, settings.chunk_size, settings.overlap):
            if cancel is not None and cancel.is_set():
                raise Cancelled("Đã huỷ")
            frames = seg.frames
            if seg.key:
                frames = _inpaint_segment(seg.context, frames, [by_id[i] for i in sorted(seg.key)],
                                          spec.quality, inpainters, info, settings)
            for f in frames:
                writer.write(f)
            done += len(frames)
            if on_progress:
                on_progress(min(done, total), total)


def _inpaint_segment(context, frames, regions, quality, inpainters, info, settings):
    """Gom Region theo inpainter, mỗi nhóm một mask; context chỉ để tham chiếu, bị cắt khỏi kết quả."""
    groups: dict[str, list] = {}
    for r in regions:
        groups.setdefault(inpainter_name(quality, r.kind), []).append(r)
    n_ctx = len(context)
    seq = list(context) + list(frames)
    for name, rs in groups.items():
        mask = build_mask(rs, (info.width, info.height), settings.dilate_px)
        seq = inpainters[name](seq, mask)
    return seq[n_ctx:]

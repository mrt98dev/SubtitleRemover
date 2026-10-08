import dataclasses
import shutil
import threading
from collections.abc import Callable
from pathlib import Path

from vsr_engine.config import Settings
from vsr_engine.detect.subtitles import SubtitleTrack, detect_text_boxes
from vsr_engine.errors import Cancelled, DiskFull, ModelMissing, OutOfMemory
from vsr_engine.inpaint.registry import InpainterPool
from vsr_engine.masks import active_regions, build_mask
from vsr_engine.media.probe import VideoInfo, probe
from vsr_engine.media.reader import read_frames
from vsr_engine.media.writer import VideoWriter
from vsr_engine.project import Region, RemoveSpec
from vsr_engine.segments import segment_stream

ProgressFn = Callable[[int, int], None]  # (frames_done, frames_total)

OCR_SHARE = 0.2  # phần tiến độ dành cho pass OCR khi có subtitle auto


def _check_disk(spec: RemoveSpec, info: VideoInfo) -> None:
    """Ước lượng dung lượng output (bitrate gốc × thời lượng × 1.5 + 200MB) và so với chỗ trống."""
    out_dir = Path(spec.output).resolve().parent
    need = int((info.bit_rate or 8_000_000) / 8 * info.duration * 1.5) + 200 * 1024 * 1024
    try:
        free = shutil.disk_usage(out_dir).free
    except OSError:
        return
    if free < need:
        raise DiskFull(f"Không đủ dung lượng đĩa ở {out_dir}: cần khoảng {need / 2**30:.1f} GB, còn {free / 2**30:.1f} GB.")


def _is_oom(e: BaseException) -> bool:
    return "out of memory" in str(e).lower()


def _ocr_pass(info: VideoInfo, settings: Settings, regions: list[Region], detector, step: int,
              report: Callable[[int], None], cancel: threading.Event | None) -> dict[str, SubtitleTrack]:
    samples: dict[str, dict[int, list]] = {r.id: {} for r in regions}
    for idx, frame in enumerate(read_frames(info, settings)):
        if idx % 25 == 0:
            if cancel is not None and cancel.is_set():
                raise Cancelled("Đã huỷ")
            report(idx)
        if idx % step:
            continue
        for r in active_regions(regions, idx / info.fps):
            samples[r.id].update(detect_text_boxes([(idx, frame)], detector, r.bbox))
    return {rid: SubtitleTrack(s, step) for rid, s in samples.items()}


def run_removal(
    spec: RemoveSpec,
    settings: Settings,
    pool: InpainterPool,
    on_progress: ProgressFn | None = None,
    cancel: threading.Event | None = None,
    detector=None,
) -> None:
    if spec.encoder != "auto":
        settings = dataclasses.replace(settings, encoder=spec.encoder)
    info = probe(spec.source, settings)
    _check_disk(spec, info)
    by_id = {r.id: r for r in spec.regions}
    names = {spec.algorithm}
    missing = pool.missing_models(names)
    if missing:
        raise ModelMissing(f"Thiếu model: {', '.join(missing)}. Chạy scripts/fetch_models.py")

    total = info.frame_count
    auto = [r for r in spec.regions if r.kind == "subtitle" and r.detect == "auto"]
    share = OCR_SHARE if auto else 0.0

    def report(frac_done: float) -> None:
        if on_progress:
            on_progress(min(int(frac_done * total), total), total)

    try:
        tracks: dict[str, SubtitleTrack] = {}
        if auto:
            det = detector or pool.text_detector()
            step = max(1, round(settings.ocr_step_seconds * info.fps))
            tracks = _ocr_pass(info, settings, auto, det, step, lambda i: report(share * i / max(total, 1)), cancel)
        inpainters = {n: pool.get(n) for n in names}

        def key_fn(idx: int) -> frozenset[str]:
            return frozenset(r.id for r in active_regions(spec.regions, idx / info.fps)
                             if r.id not in tracks or tracks[r.id].has_text(idx))

        done = 0
        with VideoWriter(spec.output, info, settings, cuda=pool.device.kind == "cuda") as writer:
            for seg in segment_stream(read_frames(info, settings), key_fn, settings.chunk_size, settings.overlap):
                if cancel is not None and cancel.is_set():
                    raise Cancelled("Đã huỷ")
                frames = seg.frames
                if seg.key:
                    regions = [by_id[i] for i in sorted(seg.key)]
                    # Subtitle auto: một mask cho cả chunk = hợp hộp chữ của mọi frame trong chunk.
                    boxes = {}
                    for r in regions:
                        if r.id in tracks:
                            boxes[r.id] = [b for i in range(seg.start, seg.start + len(frames)) for b in tracks[r.id].boxes_at(i)]
                        elif r.kind == "moving_watermark" and r.track:
                            # Use track for moving watermark: get bbox for each frame in chunk
                            r_boxes = []
                            for i in range(seg.start, seg.start + len(frames)):
                                t = i / info.fps
                                closest = min(r.track, key=lambda x: abs(x["t"] - t))
                                r_boxes.append(closest["bbox"])
                            boxes[r.id] = r_boxes
                    frames = _inpaint_segment(seg.context, frames, regions, spec.algorithm, inpainters, info, settings, boxes)
                for f in frames:
                    writer.write(f)
                done += len(frames)
                p = share + (1 - share) * done / max(total, 1)
                print(f"Xử lý xong {done}/{total} frames ({p * 100:.1f}%)...", flush=True)
                report(p)
    except RuntimeError as e:
        if _is_oom(e):
            raise OutOfMemory("Hết bộ nhớ GPU/RAM khi xử lý. Hãy chuyển chế độ \"Nhanh\", đóng bớt ứng dụng, "
                              "hoặc chọn thiết bị CPU trong Cài đặt.") from e
        raise


def _inpaint_segment(context, frames, regions, algorithm, inpainters, info, settings, boxes=None):
    """Gom Region theo inpainter, mỗi nhóm một mask; context chỉ để tham chiếu, bị cắt khỏi kết quả."""
    groups: dict[str, list] = {}
    for r in regions:
        groups.setdefault(algorithm, []).append(r)
    n_ctx = len(context)
    seq = list(context) + list(frames)
    for name, rs in groups.items():
        mask = build_mask(rs, (info.width, info.height), settings.dilate_px, boxes)
        if mask.any():
            seq = inpainters[name](seq, mask)
    return seq[n_ctx:]

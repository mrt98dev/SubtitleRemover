"""Runner cho các job phụ của Remover: preview 5s, dò subtitle, tinh chỉnh logo."""
import shutil
import uuid

from vsr_engine.cache import cache_subdir
from vsr_engine.config import Settings
from vsr_engine.detect.logo import refine_logo_mask
from vsr_engine.detect.subtitles import suggest_subtitle_bbox
from vsr_engine.inpaint.registry import InpainterPool
from vsr_engine.masks import encode_mask
from vsr_engine.media.probe import probe
from vsr_engine.media.proxy import cut_clip
from vsr_engine.media.sampler import sample_crops
from vsr_engine.pipeline import run_removal
from vsr_engine.project import DetectRequest, PreviewRequest, RefineRequest

KEEP_PREVIEWS = 5


def _prune_previews(settings: Settings) -> None:
    root = cache_subdir(settings, "preview")
    dirs = sorted((d for d in root.iterdir() if d.is_dir()), key=lambda d: d.stat().st_mtime)
    for d in dirs[:-KEEP_PREVIEWS]:
        shutil.rmtree(d, ignore_errors=True)


def run_preview(req: PreviewRequest, settings: Settings, pool: InpainterPool, on_progress=None, cancel=None,
                detector=None) -> dict:
    info = probe(req.spec.source, settings)
    dur = min(req.duration, info.duration)
    start = min(max(req.t - dur / 2, 0.0), max(info.duration - dur, 0.0))
    end = start + dur
    out_dir = cache_subdir(settings, "preview") / uuid.uuid4().hex[:12]
    out_dir.mkdir(parents=True)
    _prune_previews(settings)
    print(f"Cắt đoạn clip preview từ {start:.2f}s đến {end:.2f}s...", flush=True)
    before = cut_clip(req.spec.source, start, dur, out_dir / "before.mp4", settings)
    print("Bắt đầu thực hiện xoá vùng trên clip preview...", flush=True)
    after = out_dir / "after.mp4"
    regions = []
    for r in req.spec.regions:
        if r.time_range is None:
            if r.track is not None:
                r = r.model_copy(update={"track": [{**step, "t": step["t"] - start} for step in r.track]})
            regions.append(r)
            continue
        a, b = max(r.time_range[0], start) - start, min(r.time_range[1], end) - start
        if b > a:
            update = {"time_range": (a, b)}
            if r.track is not None:
                update["track"] = [{**step, "t": step["t"] - start} for step in r.track]
            regions.append(r.model_copy(update=update))
    if regions:
        spec = req.spec.model_copy(update={"source": str(before), "output": str(after), "regions": regions})
        run_removal(spec, settings, pool, on_progress=on_progress, cancel=cancel, detector=detector)
    else:  # không vùng nào rơi vào đoạn này: "Sau" = "Trước"
        shutil.copyfile(before, after)
    return {"before": str(before), "after": str(after), "start": start, "end": end}


def run_detect(req: DetectRequest, settings: Settings, detector, on_progress=None) -> dict:
    info = probe(req.path, settings)
    area = req.bbox or (0, 0, info.width, info.height)
    crops = sample_crops(info, area, req.samples, settings, req.time_range)
    start, end = req.time_range or (0.0, info.duration)
    step = (end - start) / max(len(crops), 1)
    samples: dict[int, list] = {}
    out = []
    for k, crop in enumerate(crops):
        boxes = [(x + area[0], y + area[1], w, h) for x, y, w, h in detector.detect(crop)]
        samples[k] = boxes
        out.append({"t": round(start + (k + 0.5) * step, 3), "boxes": [list(b) for b in boxes]})
        if on_progress:
            on_progress(k + 1, len(crops))
    suggested = suggest_subtitle_bbox(samples, info.width, info.height)
    return {"samples": out, "suggested": list(suggested) if suggested else None}


def run_refine(req: RefineRequest, settings: Settings) -> dict:
    info = probe(req.path, settings)
    crops = sample_crops(info, req.bbox, 40, settings, req.time_range)
    mask = refine_logo_mask(crops)
    if mask is None:
        return {"mask": None, "coverage": 1.0}
    return {"mask": encode_mask(mask), "coverage": round(float((mask > 0).mean()), 4)}

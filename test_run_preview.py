import asyncio
from pathlib import Path
from vsr_engine.config import Settings
from vsr_engine.inpaint.registry import InpainterPool
from vsr_engine.project import PreviewRequest, RemoveSpec, Region
from vsr_engine.remover_jobs import run_preview
from vsr_engine.media.probe import VideoInfo

s = Settings()
pool = InpainterPool(s, None)

req = PreviewRequest(
    spec=RemoveSpec(
        source="engine/tests/data/sample.mp4",
        output="engine/tests/data/sample_out.mp4",
        quality="fast",
        regions=[Region(id="r1", kind="subtitle", bbox=(0,0,10,10))]
    ),
    t=1.0,
    duration=2.0
)

res = run_preview(req, s, pool)
print(res)

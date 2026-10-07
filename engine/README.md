# vsr-engine

Engine xoá subtitle/logo của SubtitleRemover (headless). Dựa trên video-subtitle-remover (Apache-2.0).

## Dev

```bash
cd engine
uv sync
uv run python scripts/fetch_models.py      # tải STTN-det + LAMA (~270MB) vào ~/.subtitle-remover/models
uv run pytest -q
```

Cần `ffmpeg`/`ffprobe` trong PATH (hoặc đặt `VSR_FFMPEG`, `VSR_FFPROBE`).

## CLI

```bash
uv run python -m vsr_engine remove -i in.mp4 -o out.mp4 --bbox 100,600,1080,90 --kind subtitle
uv run python -m vsr_engine remove -i in.mp4 -o out.mp4 --bbox 1700,40,180,80 --kind static_logo --quality fast
VSR_TOKEN=secret uv run python -m vsr_engine serve   # in {"event":"ready","port":N}
```

## Chất lượng

| quality | subtitle | static_logo |
|---|---|---|
| fast | STTN | OpenCV |
| balanced | STTN | LAMA |

## GPU trên Windows

- NVIDIA: `uv pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126`
- AMD/Intel: `uv pip install torch==2.4.1 torchvision==0.19.1 torch-directml`

Biến môi trường: `VSR_MODELS_DIR`, `VSR_FFMPEG`, `VSR_FFPROBE`.

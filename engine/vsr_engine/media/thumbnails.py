from vsr_engine.config import Settings
from vsr_engine.media.probe import VideoInfo
from vsr_engine.media.reader import read_frame_jpeg
from concurrent.futures import ThreadPoolExecutor

def get_thumbnails(info: VideoInfo, settings: Settings, count: int = 10) -> list[str]:
    # This might be slow, so we could just use media_frame and let frontend fetch
    pass

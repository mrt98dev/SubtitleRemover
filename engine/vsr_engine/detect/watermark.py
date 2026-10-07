import cv2
import numpy as np
from vsr_engine.config import Settings
from vsr_engine.media.reader import read_frames
from vsr_engine.media.probe import VideoInfo

def track_watermark(info: VideoInfo, settings: Settings, start_t: float, bbox: tuple[int, int, int, int], on_progress=None, cancel=None):
    frames_iter = read_frames(info, settings)
    start_frame = int(start_t * info.fps)
    
    # Skip frames to start_frame
    frame = None
    for i, f in enumerate(frames_iter):
        if i == start_frame:
            frame = f
            break
            
    if frame is None:
        return []

    tracker = cv2.TrackerCSRT_create()
    tracker.init(frame, bbox)
    
    results = []
    results.append({"t": start_t, "bbox": bbox, "confidence": 1.0})
    
    for i, f in enumerate(frames_iter):
        if cancel and cancel.is_set():
            break
        if on_progress:
            on_progress(i, info.frame_count - start_frame)
        t = (start_frame + i + 1) / info.fps
        ok, new_box = tracker.update(f)
        if ok:
            x, y, w, h = [int(v) for v in new_box]
            results.append({"t": t, "bbox": [x, y, w, h], "confidence": 0.8}) # CSRT doesn't give confidence easily
        else:
            results.append({"t": t, "bbox": results[-1]["bbox"], "confidence": 0.1})
            
    return results

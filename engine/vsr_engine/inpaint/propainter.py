from vsr_engine.inpaint._vendor.propainter_inpaint import PropainterInpaint
from vsr_engine.inpaint.base import Inpainter
import numpy as np

class ProPainterInpainter(Inpainter):
    def __init__(self, model_path, device):
        # We pass device directly. It requires model_dir to have the 3 pth files.
        # model_path is .../propainter/propainter.pth, so we need its parent dir
        import pathlib
        if isinstance(model_path, str):
            model_path = pathlib.Path(model_path)
        self.impl = PropainterInpaint(device, str(model_path.parent), sub_video_length=80, use_fp16=device.type != 'cpu')

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        # PropainterInpaint expects mask as 2D numpy array and frames as list of numpy array
        if mask.ndim == 3:
            mask = mask[:, :, 0]
        # It handles numpy array to PIL internally
        # But wait, its `inpaint` method requires frames in BGR!
        print(f"\n--- ProPainter: Bắt đầu xử lý {len(frames)} khung hình ---", flush=True)
        return self.impl.inpaint(frames, mask)

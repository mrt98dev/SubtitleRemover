import cv2
import numpy as np
import torch

from vsr_engine.inpaint._vendor.area import get_inpaint_area_by_mask
from vsr_engine.inpaint._vendor.lama_util import get_image, pad_img_to_modulo
from vsr_engine.inpaint.base import composite

_MINI_BATCH = 4


class LamaInpainter:
    def __init__(self, model_path, device):
        self.device = torch.device(device) if isinstance(device, str) else device
        self.model = torch.jit.load(str(model_path), map_location=self.device)
        self.model.eval()

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        H, W = mask.shape
        areas = get_inpaint_area_by_mask(W, H, int(W * 3 / 16), mask[:, :, None])
        out = [f.copy() for f in frames]
        for ymin, ymax, _, _ in areas:
            band_mask = mask[ymin:ymax]
            crops = [cv2.cvtColor(f[ymin:ymax], cv2.COLOR_BGR2RGB) for f in frames]
            filled = self._batch(crops, band_mask)
            for j, rgb in enumerate(filled):
                out[j][ymin:ymax] = composite(out[j][ymin:ymax], cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), band_mask)
        return out

    @torch.inference_mode()
    def _batch(self, images: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        h, w = mask.shape
        m = pad_img_to_modulo(get_image(mask), 8)
        results: list[np.ndarray] = []
        for s in range(0, len(images), _MINI_BATCH):
            batch = images[s : s + _MINI_BATCH]
            imgs = torch.from_numpy(np.stack([pad_img_to_modulo(get_image(i), 8) for i in batch])).to(self.device)
            masks = (torch.from_numpy(np.stack([m] * len(batch))).to(self.device) > 0).float()
            res = self.model(imgs, masks).permute(0, 2, 3, 1).cpu().numpy()
            results += [np.clip(r * 255, 0, 255).astype(np.uint8)[:h, :w] for r in res]
        if self.device.type == "cuda":
            torch.cuda.empty_cache()
        return results

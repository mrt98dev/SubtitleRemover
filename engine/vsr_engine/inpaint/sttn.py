import cv2
import numpy as np
import torch

from vsr_engine.inpaint._vendor.area import get_inpaint_area_by_mask
from vsr_engine.inpaint._vendor.network_sttn import InpaintGenerator
from vsr_engine.inpaint.base import composite

_W, _H = 432, 240  # kích thước input của model


def _to_tensor(arrs: list[np.ndarray]) -> torch.Tensor:
    """list HxWxC hoặc HxW uint8 → (1, L, C, H, W) float 0..1"""
    a = np.stack([x if x.ndim == 3 else x[:, :, None] for x in arrs])
    return torch.from_numpy(a).permute(0, 3, 1, 2).float().div(255).unsqueeze(0)


class SttnInpainter:
    def __init__(self, model_path, device, neighbor_stride: int = 5, ref_length: int = 10):
        self.device = device
        self.model = InpaintGenerator().to(device)
        self.model.load_state_dict(torch.load(model_path, map_location="cpu")["netG"])
        self.model.eval()
        self.neighbor_stride = neighbor_stride
        self.ref_length = ref_length

    def __call__(self, frames: list[np.ndarray], mask: np.ndarray) -> list[np.ndarray]:
        H, W = mask.shape
        split_h = int(H * 5 / 9) if H > W else int(W * 5 / 18)
        areas = get_inpaint_area_by_mask(W, H, split_h, mask[:, :, None])
        out = [f.copy() for f in frames]
        for ymin, ymax, _, _ in areas:
            band_h = ymax - ymin
            crops = [cv2.resize(f[ymin:ymax], (_W, _H)) for f in frames]
            m = cv2.resize(mask[ymin:ymax], (_W, _H), interpolation=cv2.INTER_NEAREST)
            filled = self._inpaint(crops, [m] * len(crops))
            band_mask = mask[ymin:ymax]
            for j, comp in enumerate(filled):
                comp = cv2.resize(comp, (W, band_h))
                out[j][ymin:ymax] = composite(out[j][ymin:ymax], comp, band_mask)
        return out

    def _ref_index(self, neighbor_ids: list[int], length: int) -> list[int]:
        return [i for i in range(0, length, self.ref_length) if i not in neighbor_ids]

    @torch.no_grad()
    def _inpaint(self, frames_bgr: list[np.ndarray], masks: list[np.ndarray]) -> list[np.ndarray]:
        n = len(frames_bgr)
        rgb = [cv2.cvtColor(f, cv2.COLOR_BGR2RGB) for f in frames_bgr]
        feats = (_to_tensor(rgb) * 2 - 1).to(self.device)
        masks_t = (_to_tensor(masks) > 0.5).float().to(self.device)
        bins = [(m > 0).astype(np.uint8)[:, :, None] for m in masks]
        feats = self.model.encoder((feats * (1 - masks_t)).view(n, 3, _H, _W))
        _, c, fh, fw = feats.size()
        feats = feats.view(1, n, c, fh, fw)
        comp: list[np.ndarray | None] = [None] * n
        for f in range(0, n, self.neighbor_stride):
            nb = list(range(max(0, f - self.neighbor_stride), min(n, f + self.neighbor_stride + 1)))
            ids = nb + self._ref_index(nb, n)
            pred = self.model.infer(feats[0, ids], masks_t[0, ids])
            pred = torch.tanh(self.model.decoder(pred[: len(nb)]))
            pred = ((pred + 1) / 2).cpu().permute(0, 2, 3, 1).numpy() * 255
            for i, idx in enumerate(nb):
                img = pred[i].astype(np.uint8) * bins[idx] + rgb[idx] * (1 - bins[idx])
                comp[idx] = img if comp[idx] is None else (comp[idx].astype(np.float32) + img) * 0.5
        return [cv2.cvtColor(np.clip(c, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR) for c in comp]

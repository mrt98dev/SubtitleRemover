from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

RegionKind = Literal["subtitle", "static_logo", "moving_watermark"]
Quality = Literal["fast", "balanced", "high"]
Encoder = Literal["auto", "libx264", "h264_videotoolbox", "h264_nvenc"]


class Region(BaseModel):
    id: str
    kind: RegionKind
    bbox: tuple[int, int, int, int]               # x, y, w, h theo độ phân giải gốc
    time_range: tuple[float, float] | None = None  # [start, end) giây; None = cả video
    detect: Literal["auto", "fixed"] = "fixed"      # subtitle: auto = OCR dò chữ trong bbox theo frame
    mask: str | None = None                         # PNG base64 (vd. logo đã "Tinh chỉnh"), được resize về bbox

    @field_validator("bbox")
    @classmethod
    def _positive(cls, v):
        if v[2] <= 0 or v[3] <= 0:
            raise ValueError("bbox phải có w, h > 0")
        return v


class RemoveSpec(BaseModel):
    source: str
    output: str
    quality: Quality = "balanced"
    encoder: Encoder = "auto"
    regions: list[Region] = Field(min_length=1)

    @model_validator(mode="after")
    def _supported(self):
        if self.source == self.output:
            raise ValueError("output phải khác source")
        if self.quality == "high":
            raise ValueError("Chế độ high (ProPainter) chưa hỗ trợ trong phiên bản này")
        if any(r.kind == "moving_watermark" for r in self.regions):
            raise ValueError("moving_watermark chưa hỗ trợ trong phiên bản này")
        return self

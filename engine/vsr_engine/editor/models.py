from pydantic import BaseModel
from typing import List, Literal

class Asset(BaseModel):
    id: str
    name: str
    type: Literal['video', 'audio', 'image']
    url: str
    duration: float

class Clip(BaseModel):
    id: str
    assetId: str  # Có thể rỗng với text track
    trackId: str
    start: float
    end: float
    sourceStart: float
    volume: float = 1.0
    text: str = ""
    effect: str = "none"

class Track(BaseModel):
    id: str
    type: Literal['video', 'audio', 'text']
    name: str
    clips: List[Clip]

class ProjectJSON(BaseModel):
    assets: List[Asset]
    tracks: List[Track]
    duration: float

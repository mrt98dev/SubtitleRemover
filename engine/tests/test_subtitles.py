import numpy as np

from vsr_engine.detect.subtitles import SubtitleTrack, detect_text_boxes, suggest_subtitle_bbox


class FakeDetector:
    def __init__(self, boxes):
        self.boxes = boxes
        self.shapes = []

    def detect(self, img):
        self.shapes.append(img.shape)
        return self.boxes


def test_detect_text_boxes_crops_and_offsets():
    det = FakeDetector([(5, 5, 100, 10)])
    frames = [(0, np.zeros((100, 200, 3), np.uint8))]
    out = detect_text_boxes(frames, det, bbox=(50, 60, 40, 30))
    assert det.shapes == [(30, 40, 3)]
    assert out == {0: [(55, 65, 35, 10)]}  # cắt theo mép phải bbox


def test_track_interpolates_between_samples():
    t = SubtitleTrack({0: [], 5: [(1, 1, 2, 2)], 10: [], 15: []}, step=5)
    assert t.boxes_at(5) == [(1, 1, 2, 2)]
    assert t.boxes_at(3) == [(1, 1, 2, 2)]   # mẫu sau có chữ
    assert t.boxes_at(7) == [(1, 1, 2, 2)]   # mẫu trước có chữ
    assert not t.has_text(12)
    assert SubtitleTrack({0: [(0, 0, 1, 1)]}, step=5).boxes_at(100) == []  # xa mẫu


def test_suggest_prefers_frequent_lower_boxes():
    sub = (100, 600, 400, 40)
    samples = {i: [sub] for i in range(10)}
    samples[3] = [sub, (10, 10, 50, 20)]  # chữ hiếm ở trên
    samples[11] = []
    x, y, w, h = suggest_subtitle_bbox(samples, 640, 720)
    assert y <= 600 and y + h >= 640 and x <= 100 and x + w >= 500
    assert y > 360
    assert suggest_subtitle_bbox({0: []}, 640, 720) is None

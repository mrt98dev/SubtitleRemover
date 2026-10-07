import cv2
import numpy as np
import pytest

from vsr_engine.detect.ocr import TextDetector, db_postprocess
from vsr_engine.inpaint.registry import MODEL_FILES


def test_db_postprocess_finds_blocks():
    prob = np.zeros((100, 200), np.float32)
    prob[10:20, 20:80] = 0.9
    prob[60:75, 120:190] = 0.8
    prob[90:91, 5:6] = 0.95  # quá nhỏ
    boxes = sorted(db_postprocess(prob))
    assert len(boxes) == 2
    (x, y, w, h), (x2, y2, w2, h2) = boxes
    assert x <= 20 and y <= 10 and x + w >= 80 and y + h >= 20
    assert x >= 10 and y >= 2  # nới vừa phải
    assert x2 <= 120 and y2 + h2 >= 75


def test_db_postprocess_low_score_dropped():
    prob = np.zeros((50, 50), np.float32)
    prob[10:30, 10:30] = 0.35  # vượt thresh nhưng dưới box_thresh
    assert db_postprocess(prob) == []


@pytest.mark.models
def test_detector_on_rendered_text():
    from vsr_engine.config import default_models_dir

    path = default_models_dir() / MODEL_FILES["ppocr-det"]
    if not path.exists():
        pytest.skip("chưa có model ppocr-det")
    img = np.zeros((360, 640, 3), np.uint8)
    cv2.putText(img, "Hello subtitle", (120, 300), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (255, 255, 255), 3)
    boxes = TextDetector(path).detect(img)
    assert boxes
    assert any(y < 300 < y + h and x < 300 < x + w for x, y, w, h in boxes)

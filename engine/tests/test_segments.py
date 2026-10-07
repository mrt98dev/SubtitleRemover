from vsr_engine.segments import Segment, segment_stream


def run(items, keys, chunk, overlap):
    return [
        (s.key, s.context, s.frames, s.start)
        for s in segment_stream(iter(items), lambda i: keys[i], chunk, overlap)
    ]


def test_passthrough_and_chunks():
    items = list(range(7))
    keys = ["", "", "a", "a", "a", "a", ""]
    out = run(items, keys, chunk=3, overlap=1)
    assert out == [
        ("", [], [0, 1], 0),
        ("a", [], [2, 3, 4], 2),
        ("a", [4], [5], 5),
        ("", [], [6], 6),
    ]


def test_context_resets_on_key_change():
    items = list(range(4))
    keys = ["a", "a", "b", "b"]
    out = run(items, keys, chunk=10, overlap=5)
    assert out == [("a", [], [0, 1], 0), ("b", [], [2, 3], 2)]


def test_empty_stream():
    assert run([], [], chunk=3, overlap=1) == []


def test_segment_is_dataclass():
    s = Segment(key="", context=[], frames=[1], start=0)
    assert s.frames == [1]

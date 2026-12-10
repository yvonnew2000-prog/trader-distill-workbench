import json
from types import SimpleNamespace
from app import claude_api


class FakeStream:
    def __init__(self, kw): self.kw = kw; self.text_stream = iter(["{\"a\"", ":1}"])
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def get_final_message(self):
        return SimpleNamespace(stop_reason="end_turn", usage=SimpleNamespace(input_tokens=3, output_tokens=4))


def test_stream_ndjson(monkeypatch):
    seen = {}
    def stream(**kw):
        seen.update(kw); return FakeStream(kw)
    monkeypatch.setattr(claude_api, "_client", SimpleNamespace(messages=SimpleNamespace(stream=stream)))
    lines = [json.loads(l) for l in claude_api.stream("hi", [{"media_type": "image/png", "data": "AAAA"}], "complex", True)]
    assert "".join(l.get("d", "") for l in lines) == '{"a":1}'
    assert lines[-1]["done"] is True and lines[-1]["truncated"] is False
    assert seen["model"] == "claude-opus-5-5" and seen["thinking"] == {"type": "adaptive"}
    assert seen["output_config"] == {"effort": "high"} and "system" in seen
    assert seen["messages"][0]["content"][0]["type"] == "image"

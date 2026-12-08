import io
import pytest
from PIL import Image
from pydantic import ValidationError

from app.config.settings import get_settings
from app.vision import analyzer


def _tiny_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (16, 16), (10, 30, 120)).save(buf, format="PNG")
    return buf.getvalue()


def test_parse_gemini_json_strict_handles_markdown_fences():
    raw = '```json\n{"category":"Backpack","object_name":"navy backpack","colors":["navy"],"brand":"Herschel","confidence":0.88}\n```'
    parsed = analyzer.parse_gemini_json_strict(raw)
    assert parsed.category == "Backpack"
    assert parsed.brand == "Herschel"
    assert parsed.confidence == 0.88


def test_parse_gemini_json_strict_rejects_malformed_or_incomplete_payload():
    with pytest.raises(Exception):
        analyzer.parse_gemini_json_strict("not valid json {{{")

    with pytest.raises(ValidationError):
        analyzer.parse_gemini_json_strict('{"category": "", "confidence": 1.8}')


@pytest.mark.asyncio
async def test_gemini_rate_limit_retries_and_recovers(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-test-key-for-unit-mock")
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()

    calls = {"count": 0}

    class FakeResp:
        text = '{"category":"Backpack","object_name":"blue backpack","colors":["blue"],"brand":null,"confidence":0.91}'

    class FakeModels:
        def generate_content(self, **_kwargs):
            calls["count"] += 1
            if calls["count"] == 1:
                raise RuntimeError("429 Resource exhausted rate limit")
            return FakeResp()

    class FakeClient:
        def __init__(self, **_kwargs):
            self.models = FakeModels()

    import google.genai as genai
    monkeypatch.setattr(genai, "Client", FakeClient)

    # Avoid loading OpenCLIP weights in unit test
    class DummyClip:
        def embed_image_bytes(self, _b):
            return None, "unavailable", "skipped"

    monkeypatch.setattr(analyzer, "get_clip_embedder", lambda: DummyClip())

    try:
        res = await analyzer.analyze_item_image(image_bytes=_tiny_png_bytes(), fallback_metadata={"title": "Backpack"})
        assert calls["count"] == 2
        assert res.analysis_status == "completed"
        assert res.object_name == "blue backpack"
        assert res.brand is None
    finally:
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_gemini_api_error_fails_cleanly_without_fabricating_when_demo_false(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-test-key-for-unit-mock")
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()

    class FakeModels:
        def generate_content(self, **_kwargs):
            raise RuntimeError("500 Internal error from provider")

    class FakeClient:
        def __init__(self, **_kwargs):
            self.models = FakeModels()

    import google.genai as genai
    monkeypatch.setattr(genai, "Client", FakeClient)

    class DummyClip:
        def embed_image_bytes(self, _b):
            return None, "unavailable", "skipped"

    monkeypatch.setattr(analyzer, "get_clip_embedder", lambda: DummyClip())

    try:
        res = await analyzer.analyze_item_image(image_bytes=_tiny_png_bytes(), fallback_metadata={"title": "Backpack"})
        assert res.analysis_status == "failed"
        assert res.error_message is not None and "Gemini Vision failed" in res.error_message
    finally:
        get_settings.cache_clear()


def test_text_embedder_gemini_384d_fallback_when_sentence_transformers_unavailable(monkeypatch):
    from app.embeddings.text_embedder import TextEmbedder

    monkeypatch.setenv("GEMINI_API_KEY", "fake-test-key-for-unit-mock")
    get_settings.cache_clear()

    class FakeEmb:
        values = [0.5] * 384

    class FakeResp:
        embeddings = [FakeEmb()]

    class FakeModels:
        def embed_content(self, **_kwargs):
            return FakeResp()

    class FakeClient:
        def __init__(self, **_kwargs):
            self.models = FakeModels()

    import google.genai as genai
    monkeypatch.setattr(genai, "Client", FakeClient)

    embedder = TextEmbedder()
    monkeypatch.setattr(embedder, "_ensure_loaded", lambda: False)
    try:
        vec, status, err = embedder.embed_text("Navy blue Herschel backpack")
        assert status == "completed"
        assert err is None
        assert vec is not None and len(vec) == 384
    finally:
        get_settings.cache_clear()

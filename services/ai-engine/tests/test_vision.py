import pytest
from app.config.settings import get_settings
from app.vision.analyzer import analyze_item_image


@pytest.mark.asyncio
async def test_vision_reports_unconfigured_when_no_api_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()
    try:
        res = await analyze_item_image(
            image_bytes=None,
            fallback_metadata={"category": "Backpack", "title": "Blue Backpack", "color": "Blue"},
        )
        assert res.analysis_status == "provider_unavailable"
        assert res.embedding_generated is False
        assert res.image_embedding is None
    finally:
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_vision_demo_fallback_explicitly_labelled(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("DEMO_MODE", "true")
    get_settings.cache_clear()
    try:
        res = await analyze_item_image(
            image_bytes=None,
            fallback_metadata={"category": "Backpack", "title": "Blue Backpack", "color": "Blue"},
        )
        assert res.analysis_status == "demo_fallback"
        assert res.provider == "demo_fallback"
        assert res.embedding_generated is False
    finally:
        get_settings.cache_clear()

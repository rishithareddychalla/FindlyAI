import importlib.util
from pathlib import Path

import httpx
import pytest

from app.embeddings.text_embedder import TextEmbedder
from app.main import app as fastapi_app
from app.matching.scorer import compute_cross_angle_visual_similarity, score_candidate_pair


def test_incompatible_text_embedding_models_never_mixed_in_scoring():
    lost = {
        "id": "lost-model-a",
        "campus_id": "campus-1",
        "category": "Backpack",
        "brand": "Herschel",
        "color": "Black",
        "building": "Central Library",
        "text_embedding": [1.0] * 384,
        "text_embedding_model": "all-MiniLM-L6-v2",
    }
    found = {
        "id": "found-model-b",
        "campus_id": "campus-1",
        "category": "Backpack",
        "brand": "Herschel",
        "color": "Black",
        "building": "Central Library",
        "text_embedding": [1.0] * 384,
        "text_embedding_model": "gemini-embedding-001:384",
    }
    res = score_candidate_pair(lost, found)
    assert any("Incompatible text embedding models" in m for m in res.missing_signals)
    # Without compatible text similarity, score falls back strictly to attribute score
    assert res.description_score == pytest.approx(res.attribute_score, abs=1e-4)


def test_incompatible_image_embedding_models_never_mixed():
    lost = {
        "image_embeddings": [[1.0, 0.0, 0.0]],
        "image_embedding_model": "ViT-B-32",
    }
    found = {
        "image_embeddings": [[1.0, 0.0, 0.0]],
        "image_embedding_model": "ViT-L-14",
    }
    vis_score, pos, contra = compute_cross_angle_visual_similarity(lost, found)
    assert vis_score is None
    assert not pos
    assert any("Incompatible image embedding models" in c for c in contra)


def test_text_embedder_validates_dimension_and_finiteness():
    embedder = TextEmbedder()
    bad_vec, err = embedder._validate_and_normalize([0.1] * 768, "Gemini embedding")
    assert bad_vec is None
    assert err is not None and "invalid dimension" in err

    nan_vec, nan_err = embedder._validate_and_normalize([float("nan")] * 384, "Gemini embedding")
    assert nan_vec is None
    assert nan_err is not None and "non-finite" in nan_err

    good_vec, good_err = embedder._validate_and_normalize([1.0] + [0.0] * 383, "Gemini embedding")
    assert good_err is None
    assert good_vec is not None and len(good_vec) == 384


@pytest.mark.asyncio
async def test_vercel_secret_enforced_fail_closed(monkeypatch):
    from app.config.settings import get_settings

    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("AI_SERVICE_SECRET", "")
    get_settings.cache_clear()
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=fastapi_app),
            base_url="http://testserver",
        ) as client:
            resp = await client.post(
                "/api/v1/matching/evaluate",
                json={"lost_item": {"id": "1"}, "found_item": {"id": "2"}},
            )
        assert resp.status_code == 503
    finally:
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_vercel_asgi_prefix_stripper_routes_ai_paths():
    root = Path(__file__).resolve().parents[3]
    entrypoint = root / "api" / "ai" / "index.py"
    spec = importlib.util.spec_from_file_location("vercel_ai_entry", entrypoint)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=mod.app),
        base_url="http://testserver",
    ) as client:
        r_ai = await client.get("/ai/health")
        assert r_ai.status_code == 200
        assert r_ai.json()["service"] == "findly-ai-engine"

from __future__ import annotations

import asyncio
import io
import json
import logging
import re
from typing import Any, Optional

import httpx
from PIL import Image
from pydantic import BaseModel, Field, ValidationError

from app.config.settings import get_settings
from app.embeddings.clip_embedder import get_clip_embedder
from app.models.schemas import VisionAnalysisOutput

logger = logging.getLogger(__name__)


class GeminiVisionPayload(BaseModel):
    """Strict Pydantic schema applied to raw Gemini Vision JSON before acceptance."""

    category: str = Field(min_length=1, max_length=80)
    object_name: str = Field(min_length=1, max_length=160)
    colors: list[str] = Field(default_factory=list)
    brand: Optional[str] = None
    model: Optional[str] = None
    visible_features: list[str] = Field(default_factory=list)
    shape: Optional[str] = None
    material: Optional[str] = None
    confidence: float = Field(default=0.7, ge=0.0, le=1.0)


VISION_PROMPT = """
You are Findly AI's Vision Intelligence Agent for a campus lost-and-found system.
Analyze the uploaded item image and return ONLY valid JSON matching this exact schema:
{
  "category": "string (e.g. Backpack, Electronics, Wallet / ID, Keys, Water Bottle, Clothing, Books / Notes, Accessories, Other)",
  "object_name": "concise description of the primary object",
  "colors": ["dominant colors in lowercase"],
  "brand": null or "visible brand name ONLY if clearly readable, otherwise null",
  "model": null or "visible model ONLY if clearly identifiable, otherwise null",
  "visible_features": ["list of visible exterior features like scratches, straps, stickers, zipper pulls"],
  "shape": "string or null",
  "material": "string or null",
  "confidence": 0.0 to 1.0
}
CRITICAL RULES:
- Never hallucinate a brand or model. Use null if uncertain.
- Only describe what is visually observable in the photo.
"""


def parse_gemini_json_strict(raw_text: str) -> GeminiVisionPayload:
    """Strips optional markdown code fences and validates against GeminiVisionPayload."""
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("Gemini output must be a JSON object")
    return GeminiVisionPayload.model_validate(data)


def _is_transient_gemini_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(tok in msg for tok in ("429", "rate limit", "resource exhausted", "timeout", "503", "502", "temporarily"))


async def fetch_image_bytes(url: str, timeout_seconds: int = 15) -> bytes:
    async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=True) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        if len(resp.content) > 12 * 1024 * 1024:
            raise ValueError("Image exceeds 12MB safety limit")
        img = Image.open(io.BytesIO(resp.content))
        img.verify()
        return resp.content


async def _call_gemini_vision_with_retry(
    image_bytes: bytes,
    mime_type: str,
    api_key: str,
    model_name: str,
    timeout_seconds: int,
    max_retries: int = 2,
) -> GeminiVisionPayload:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)
    last_err: Optional[Exception] = None

    for attempt in range(max_retries + 1):
        try:
            coro = asyncio.to_thread(
                client.models.generate_content,
                model=model_name,
                contents=[
                    types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                    VISION_PROMPT,
                ],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            response = await asyncio.wait_for(coro, timeout=timeout_seconds)
            return parse_gemini_json_strict(response.text or "")
        except (json.JSONDecodeError, ValidationError, ValueError) as val_err:
            # Malformed/incomplete model output: retry once then fail cleanly
            last_err = val_err
            if attempt >= max_retries:
                raise
            await asyncio.sleep(0.3 * (attempt + 1))
        except Exception as exc:
            last_err = exc
            if attempt < max_retries and _is_transient_gemini_error(exc):
                await asyncio.sleep(0.8 * (2**attempt))
                continue
            raise

    assert last_err is not None
    raise last_err


async def analyze_item_image(
    image_bytes: Optional[bytes] = None,
    image_url: Optional[str] = None,
    fallback_metadata: Optional[dict[str, Any]] = None,
) -> VisionAnalysisOutput:
    settings = get_settings()
    meta = fallback_metadata or {}

    if image_bytes is None and image_url:
        try:
            image_bytes = await fetch_image_bytes(image_url, timeout_seconds=settings.ai_request_timeout_seconds)
        except Exception as exc:
            logger.error("Failed to fetch image from %s: %s", image_url, exc)
            return VisionAnalysisOutput(
                category=meta.get("category") or "Other",
                object_name=meta.get("title") or "Unverified item image",
                colors=[meta["color"].lower()] if meta.get("color") else [],
                brand=meta.get("brand"),
                model=meta.get("model"),
                confidence=0.0,
                image_embedding=None,
                embedding_generated=False,
                analysis_status="failed",
                provider="none",
                error_message=f"Image fetch/validation failed: {exc}",
            )

    # Generate OpenCLIP embedding when image bytes are present (never claim generated if unavailable)
    embedding: Optional[list[float]] = None
    embedding_generated = False
    embedding_model: Optional[str] = None
    if image_bytes is not None:
        clip = get_clip_embedder()
        vec, emb_status, _emb_err = clip.embed_image_bytes(image_bytes)
        if emb_status == "completed" and vec is not None:
            embedding = vec
            embedding_generated = True
            embedding_model = f"{settings.openclip_model}:{settings.openclip_pretrained}"

    # Gemini Vision extraction with strict schema validation & bounded retries
    if settings.is_gemini_configured() and image_bytes is not None:
        try:
            img = Image.open(io.BytesIO(image_bytes))
            mime = f"image/{(img.format or 'JPEG').lower()}"
            parsed = await _call_gemini_vision_with_retry(
                image_bytes=image_bytes,
                mime_type=mime,
                api_key=settings.gemini_api_key,
                model_name=settings.gemini_model,
                timeout_seconds=settings.ai_request_timeout_seconds,
            )
            return VisionAnalysisOutput(
                category=parsed.category,
                object_name=parsed.object_name,
                colors=[c.lower() for c in parsed.colors],
                brand=parsed.brand,
                model=parsed.model,
                visible_features=parsed.visible_features,
                shape=parsed.shape,
                material=parsed.material,
                confidence=parsed.confidence,
                image_embedding=embedding,
                embedding_model=embedding_model,
                embedding_generated=embedding_generated,
                analysis_status="completed",
                provider="gemini+openclip" if embedding_generated else "gemini",
            )
        except Exception as exc:
            logger.error("Gemini Vision call failed after retries: %s", exc)
            if not settings.demo_mode:
                return VisionAnalysisOutput(
                    category=meta.get("category") or "Other",
                    object_name=meta.get("title") or "Item",
                    colors=[meta["color"].lower()] if meta.get("color") else [],
                    brand=meta.get("brand"),
                    model=meta.get("model"),
                    confidence=0.0,
                    image_embedding=embedding,
                    embedding_model=embedding_model,
                    embedding_generated=embedding_generated,
                    analysis_status="failed",
                    provider="gemini",
                    error_message=f"Gemini Vision failed: {exc}",
                )

    if settings.demo_mode:
        colors = [c.strip().lower() for c in str(meta.get("color") or "").split(",") if c.strip()]
        features = [f.strip() for f in str(meta.get("distinguishing_features") or "").split(",") if f.strip()]
        return VisionAnalysisOutput(
            category=meta.get("category") or "Other",
            object_name=meta.get("title") or "Reported Item",
            colors=colors,
            brand=meta.get("brand") or None,
            model=meta.get("model") or None,
            visible_features=features,
            shape=None,
            material=None,
            confidence=0.65,
            image_embedding=embedding,
            embedding_model=embedding_model,
            embedding_generated=embedding_generated,
            analysis_status="demo_fallback",
            provider="demo_fallback",
            error_message=None if settings.is_gemini_configured() else "GEMINI_API_KEY not set; using labelled DEMO_MODE fallback.",
        )

    return VisionAnalysisOutput(
        category=meta.get("category") or "Other",
        object_name=meta.get("title") or "Item",
        colors=[meta["color"].lower()] if meta.get("color") else [],
        brand=meta.get("brand"),
        model=meta.get("model"),
        confidence=0.0,
        image_embedding=embedding,
        embedding_model=embedding_model,
        embedding_generated=embedding_generated,
        analysis_status="provider_unavailable",
        provider="unconfigured",
        error_message="GEMINI_API_KEY is not configured and DEMO_MODE is false.",
    )

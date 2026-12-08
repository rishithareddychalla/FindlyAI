from __future__ import annotations

import io
import json
import logging
from typing import Any, Optional
import httpx
from PIL import Image

from app.config.settings import get_settings
from app.embeddings.clip_embedder import get_clip_embedder
from app.models.schemas import VisionAnalysisOutput

logger = logging.getLogger(__name__)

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


async def fetch_image_bytes(url: str, timeout_seconds: int = 15) -> bytes:
    async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=True) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        if len(resp.content) > 12 * 1024 * 1024:
            raise ValueError("Image exceeds 12MB safety limit")
        # Validate image readability with Pillow
        img = Image.open(io.BytesIO(resp.content))
        img.verify()
        return resp.content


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

    # Gemini Vision extraction
    if settings.is_gemini_configured() and image_bytes is not None:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            img = Image.open(io.BytesIO(image_bytes))
            mime = f"image/{(img.format or 'JPEG').lower()}"

            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=[
                    types.Part.from_bytes(data=image_bytes, mime_type=mime),
                    VISION_PROMPT,
                ],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            raw_json = json.loads(response.text or "{}")
            return VisionAnalysisOutput(
                category=raw_json.get("category") or meta.get("category") or "Other",
                object_name=raw_json.get("object_name") or meta.get("title") or "Unknown object",
                colors=raw_json.get("colors") or [],
                brand=raw_json.get("brand"),
                model=raw_json.get("model"),
                visible_features=raw_json.get("visible_features") or [],
                shape=raw_json.get("shape"),
                material=raw_json.get("material"),
                confidence=float(raw_json.get("confidence", 0.75)),
                image_embedding=embedding,
                embedding_model=embedding_model,
                embedding_generated=embedding_generated,
                analysis_status="completed",
                provider="gemini+openclip" if embedding_generated else "gemini",
            )
        except Exception as exc:
            logger.error("Gemini Vision call failed: %s", exc)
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
                    error_message=str(exc),
                )

    # Explicitly handle missing Gemini API key
    if settings.demo_mode:
        # Demo fallback: clearly labelled as demo_fallback, never pretends to be Gemini Vision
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

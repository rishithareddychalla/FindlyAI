from __future__ import annotations

import logging
from typing import Optional
import numpy as np

from app.config.settings import get_settings

logger = logging.getLogger(__name__)


class TextEmbedder:
    """
    Generates L2-normalized 384-dim semantic embeddings.
    Uses local Sentence Transformers (`all-MiniLM-L6-v2`) when installed;
    in lightweight serverless environments (such as Vercel), falls back to
    Gemini Embeddings (`gemini-embedding-001`, 384 dims) when GEMINI_API_KEY is set.
    """

    def __init__(self) -> None:
        self._model = None
        self._load_attempted = False
        self._load_error: Optional[str] = None

    def _ensure_loaded(self) -> bool:
        if self._model is not None:
            return True
        if self._load_attempted:
            return False
        self._load_attempted = True
        try:
            from sentence_transformers import SentenceTransformer

            settings = get_settings()
            self._model = SentenceTransformer(settings.sentence_transformer_model)
            return True
        except Exception as exc:
            self._load_error = str(exc)
            logger.warning("SentenceTransformer unavailable (%s); checking Gemini embedding fallback.", exc)
            return False

    @property
    def load_error(self) -> Optional[str]:
        return self._load_error

    def _embed_via_gemini(self, text: str) -> tuple[Optional[list[float]], str, Optional[str]]:
        settings = get_settings()
        if not settings.is_gemini_configured():
            return None, "unavailable", self._load_error or "SentenceTransformer and GEMINI_API_KEY unavailable"
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            resp = client.models.embed_content(
                model="gemini-embedding-001",
                contents=text,
                config=types.EmbedContentConfig(output_dimensionality=384),
            )
            values = resp.embeddings[0].values if resp.embeddings else None
            if not values:
                return None, "failed", "Gemini returned empty embedding"
            arr = np.asarray(values, dtype=np.float32)
            norm = float(np.linalg.norm(arr))
            if norm > 0:
                arr = arr / norm
            return arr.tolist(), "completed", None
        except Exception as exc:
            logger.error("Gemini embedding fallback failed: %s", exc)
            return None, "failed", str(exc)

    def embed_text(self, text: str) -> tuple[Optional[list[float]], str, Optional[str]]:
        if not text.strip():
            return None, "empty_input", "Input text is empty"
        if not self._ensure_loaded():
            return self._embed_via_gemini(text)

        try:
            vec = self._model.encode(text, normalize_embeddings=True)
            arr = np.asarray(vec, dtype=np.float32)
            norm = float(np.linalg.norm(arr))
            if norm > 0:
                arr = arr / norm
            return arr.tolist(), "completed", None
        except Exception as exc:
            logger.error("Text embedding failed: %s", exc)
            return None, "failed", str(exc)


def cosine_similarity(vec_a: list[float] | np.ndarray, vec_b: list[float] | np.ndarray) -> float:
    a = np.asarray(vec_a, dtype=np.float32)
    b = np.asarray(vec_b, dtype=np.float32)
    if a.shape != b.shape or a.size == 0:
        return 0.0
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    sim = float(np.dot(a, b) / denom)
    return max(0.0, min(1.0, (sim + 1.0) / 2.0 if sim < 0 else sim))


_text_embedder: Optional[TextEmbedder] = None


def get_text_embedder() -> TextEmbedder:
    global _text_embedder
    if _text_embedder is None:
        _text_embedder = TextEmbedder()
    return _text_embedder

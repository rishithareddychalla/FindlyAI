from __future__ import annotations

import logging
from typing import Any, Optional
import numpy as np

from app.config.settings import get_settings

logger = logging.getLogger(__name__)

EXPECTED_TEXT_EMBEDDING_DIM = 384
GEMINI_TEXT_MODEL_NAME = "gemini-embedding-001:384"
GEMINI_TEXT_MODEL_ID = "gemini-embedding-001"


class TextEmbedder:
    """
    Generates L2-normalized 384-dim semantic embeddings with explicit model-space metadata.
    Uses local Sentence Transformers (`all-MiniLM-L6-v2`) when installed;
    in lightweight serverless environments (such as Vercel), falls back to
    Gemini Embeddings (`gemini-embedding-001:384`) when GEMINI_API_KEY is set.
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

    def active_identity(self) -> dict[str, Any]:
        """Returns the active text embedding model/provider identity without mixing spaces."""
        settings = get_settings()
        if self._ensure_loaded():
            return {
                "model_name": settings.sentence_transformer_model,
                "provider": "sentence_transformers",
                "model_version": "v1",
                "dimension": EXPECTED_TEXT_EMBEDDING_DIM,
            }
        if settings.is_gemini_configured():
            return {
                "model_name": GEMINI_TEXT_MODEL_NAME,
                "provider": "gemini",
                "model_version": "001",
                "dimension": EXPECTED_TEXT_EMBEDDING_DIM,
            }
        return {
            "model_name": settings.sentence_transformer_model,
            "provider": "unavailable",
            "model_version": "v1",
            "dimension": EXPECTED_TEXT_EMBEDDING_DIM,
        }

    def _validate_and_normalize(self, values: Any, source_label: str) -> tuple[Optional[list[float]], Optional[str]]:
        arr = np.asarray(values, dtype=np.float32)
        if arr.ndim != 1 or arr.shape[0] != EXPECTED_TEXT_EMBEDDING_DIM:
            return None, f"{source_label} returned invalid dimension {arr.shape}; expected ({EXPECTED_TEXT_EMBEDDING_DIM},)"
        if not np.all(np.isfinite(arr)):
            return None, f"{source_label} returned non-finite vector values"
        norm = float(np.linalg.norm(arr))
        if norm <= 0.0:
            return None, f"{source_label} returned zero-norm vector"
        arr = arr / norm
        return arr.tolist(), None

    def _embed_via_gemini(self, text: str) -> tuple[Optional[list[float]], str, Optional[str], dict[str, Any]]:
        settings = get_settings()
        meta = {
            "model_name": GEMINI_TEXT_MODEL_NAME,
            "provider": "gemini",
            "model_version": "001",
            "dimension": EXPECTED_TEXT_EMBEDDING_DIM,
        }
        if not settings.is_gemini_configured():
            return None, "unavailable", self._load_error or "SentenceTransformer and GEMINI_API_KEY unavailable", meta
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            resp = client.models.embed_content(
                model=GEMINI_TEXT_MODEL_ID,
                contents=text,
                config=types.EmbedContentConfig(output_dimensionality=EXPECTED_TEXT_EMBEDDING_DIM),
            )
            values = resp.embeddings[0].values if resp.embeddings else None
            if not values:
                return None, "failed", "Gemini returned empty embedding", meta
            vec, err = self._validate_and_normalize(values, "Gemini embedding")
            if err:
                logger.error(err)
                return None, "failed", err, meta
            return vec, "completed", None, meta
        except Exception as exc:
            logger.error("Gemini embedding fallback failed: %s", exc)
            return None, "failed", str(exc), meta

    def embed_text_with_meta(self, text: str) -> tuple[Optional[list[float]], str, Optional[str], dict[str, Any]]:
        """Generates a 384-d normalized embedding and returns exact model/provider/version metadata."""
        settings = get_settings()
        local_meta = {
            "model_name": settings.sentence_transformer_model,
            "provider": "sentence_transformers",
            "model_version": "v1",
            "dimension": EXPECTED_TEXT_EMBEDDING_DIM,
        }
        if not text.strip():
            return None, "empty_input", "Input text is empty", local_meta
        if not self._ensure_loaded():
            return self._embed_via_gemini(text)

        try:
            raw_vec = self._model.encode(text, normalize_embeddings=True)
            vec, err = self._validate_and_normalize(raw_vec, "SentenceTransformer")
            if err:
                return None, "failed", err, local_meta
            return vec, "completed", None, local_meta
        except Exception as exc:
            logger.error("Text embedding failed: %s", exc)
            return None, "failed", str(exc), local_meta

    def embed_text(self, text: str) -> tuple[Optional[list[float]], str, Optional[str]]:
        vec, status, err, _ = self.embed_text_with_meta(text)
        return vec, status, err


def cosine_similarity(vec_a: list[float] | np.ndarray, vec_b: list[float] | np.ndarray) -> float:
    a = np.asarray(vec_a, dtype=np.float32)
    b = np.asarray(vec_b, dtype=np.float32)
    if a.shape != b.shape or a.size == 0:
        return 0.0
    if not (np.all(np.isfinite(a)) and np.all(np.isfinite(b))):
        return 0.0
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    sim = float(np.dot(a, b) / denom)
    return max(0.0, min(1.0, sim))


_text_embedder: Optional[TextEmbedder] = None


def get_text_embedder() -> TextEmbedder:
    global _text_embedder
    if _text_embedder is None:
        _text_embedder = TextEmbedder()
    return _text_embedder

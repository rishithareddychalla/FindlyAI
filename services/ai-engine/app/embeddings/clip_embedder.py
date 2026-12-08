from __future__ import annotations

import io
import logging
from typing import Optional
import numpy as np
from PIL import Image

from app.config.settings import get_settings

logger = logging.getLogger(__name__)


class OpenCLIPEmbedder:
    """Generates L2-normalized 512-dim image embeddings using OpenCLIP."""

    def __init__(self) -> None:
        self._model = None
        self._preprocess = None
        self._load_attempted = False
        self._load_error: Optional[str] = None

    def _ensure_loaded(self) -> bool:
        if self._model is not None:
            return True
        if self._load_attempted:
            return False
        self._load_attempted = True
        try:
            import open_clip
            import torch

            settings = get_settings()
            model, _, preprocess = open_clip.create_model_and_transforms(
                settings.openclip_model,
                pretrained=settings.openclip_pretrained,
            )
            model.eval()
            self._model = model
            self._preprocess = preprocess
            self._torch = torch
            return True
        except Exception as exc:
            self._load_error = str(exc)
            logger.warning("OpenCLIP could not be loaded: %s", exc)
            return False

    @property
    def load_error(self) -> Optional[str]:
        return self._load_error

    def embed_image_bytes(self, image_bytes: bytes) -> tuple[Optional[list[float]], str, Optional[str]]:
        """Returns (normalized_vector, status, error_message)."""
        if not self._ensure_loaded():
            return None, "unavailable", self._load_error or "OpenCLIP model unavailable"

        try:
            image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            tensor = self._preprocess(image).unsqueeze(0)
            with self._torch.no_grad():
                features = self._model.encode_image(tensor)
                features = features / features.norm(dim=-1, keepdim=True)
            vec = features.squeeze(0).cpu().numpy().astype(np.float32)
            if vec.ndim != 1 or vec.shape[0] != 512 or not np.all(np.isfinite(vec)):
                return None, "failed", f"OpenCLIP returned invalid embedding shape {vec.shape}"
            norm = float(np.linalg.norm(vec))
            if norm <= 0:
                return None, "failed", "OpenCLIP returned zero-norm vector"
            vec = vec / norm
            return vec.tolist(), "completed", None
        except Exception as exc:
            logger.error("OpenCLIP embedding generation failed: %s", exc)
            return None, "failed", str(exc)


_clip_embedder: Optional[OpenCLIPEmbedder] = None


def get_clip_embedder() -> OpenCLIPEmbedder:
    global _clip_embedder
    if _clip_embedder is None:
        _clip_embedder = OpenCLIPEmbedder()
    return _clip_embedder

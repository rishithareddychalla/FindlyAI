import sys
from pathlib import Path

AI_ENGINE_DIR = Path(__file__).resolve().parents[2] / "services" / "ai-engine"
if str(AI_ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_DIR))

from app.main import app as fastapi_app  # noqa: E402


class PrefixStripperASGI:
    """Allows FastAPI to serve both /ai/* (unified Vercel deploy) and /* (standalone)."""

    def __init__(self, inner_app, prefix: str = "/ai") -> None:
        self._app = inner_app
        self._prefix = prefix

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if path == self._prefix or path.startswith(self._prefix + "/"):
                scope = dict(scope)
                new_path = path[len(self._prefix):] or "/"
                scope["path"] = new_path
                scope["raw_path"] = new_path.encode("utf-8")
        await self._app(scope, receive, send)


app = PrefixStripperASGI(fastapi_app, "/ai")

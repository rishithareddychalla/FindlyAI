import os
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"
LOCAL_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(ROOT_ENV), str(LOCAL_ENV)],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ai_port: int = 8000
    ai_service_secret: str = ""
    database_url: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openclip_model: str = "ViT-B-32"
    openclip_pretrained: str = "laion2b_s34b_b79k"
    sentence_transformer_model: str = "all-MiniLM-L6-v2"
    ai_request_timeout_seconds: int = 30
    demo_mode: bool = False

    # Configurable matching weights & thresholds (Task 3)
    match_weight_visual: float = 0.40
    match_weight_description: float = 0.25
    match_weight_location: float = 0.20
    match_weight_time: float = 0.15
    match_threshold_high: float = 0.72
    match_threshold_medium: float = 0.50
    match_threshold_reject: float = 0.30
    checkpoint_sqlite_path: str = (
        "/tmp/findly_checkpoints.db"
        if os.environ.get("VERCEL")
        else str(Path(__file__).resolve().parents[2] / ".cache" / "checkpoints.db")
    )

    def is_gemini_configured(self) -> bool:
        return bool(self.gemini_api_key and "your-" not in self.gemini_api_key)

    def is_database_configured(self) -> bool:
        return bool(self.database_url and "your-password" not in self.database_url and "your-project" not in self.database_url)

    def is_secret_configured(self) -> bool:
        return bool(self.ai_service_secret and "replace-with" not in self.ai_service_secret)


@lru_cache
def get_settings() -> Settings:
    return Settings()

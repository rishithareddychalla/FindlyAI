from typing import Any, Literal
from pydantic import BaseModel, Field


class VisionAnalysisOutput(BaseModel):
    category: str
    object_name: str
    colors: list[str] = Field(default_factory=list)
    brand: str | None = None
    model: str | None = None
    visible_features: list[str] = Field(default_factory=list)
    shape: str | None = None
    material: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    image_embedding: list[float] | None = None
    embedding_model: str | None = None
    embedding_generated: bool = False
    analysis_status: Literal["completed", "provider_unavailable", "demo_fallback", "failed"] = "completed"
    provider: str = "gemini"
    error_message: str | None = None


class MatchScoreBreakdown(BaseModel):
    lost_report_id: str
    found_report_id: str
    overall_score: float = Field(ge=0.0, le=1.0)
    visual_score: float | None = Field(default=None, ge=0.0, le=1.0)
    description_score: float | None = Field(default=None, ge=0.0, le=1.0)
    location_score: float | None = Field(default=None, ge=0.0, le=1.0)
    time_score: float | None = Field(default=None, ge=0.0, le=1.0)
    attribute_score: float | None = Field(default=None, ge=0.0, le=1.0)
    missing_signals: list[str] = Field(default_factory=list)
    positive_evidence: list[str] = Field(default_factory=list)
    contradictory_evidence: list[str] = Field(default_factory=list)
    recommendation: Literal["investigate", "request_info", "low_confidence", "reject"]
    explanation: str


class HealthResponse(BaseModel):
    service: str = "findly-ai-engine"
    status: str = "ok"
    version: str = "1.0.0"
    integrations: dict[str, Any]

from importlib.util import find_spec
from typing import Any, Literal, Optional
from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from app.config.settings import get_settings
from app.graph.workflow import findly_workflow
from app.matching.scorer import score_candidate_pair
from app.models.schemas import HealthResponse, MatchScoreBreakdown, VisionAnalysisOutput
from app.verification.verifier import (
    AnswerEvaluationResponse,
    QuestionGenerationResponse,
    evaluate_claimant_answers,
    generate_ownership_questions,
)
from app.vision.analyzer import analyze_item_image

app = FastAPI(
    title="Findly AI Engine",
    version="1.0.0",
    description="Multi-agent vision, embedding, semantic matching, and verification engine for Findly AI.",
)


def verify_service_secret(x_ai_secret: str | None = Header(default=None)) -> None:
    settings = get_settings()
    if settings.is_secret_configured():
        if not x_ai_secret or x_ai_secret != settings.ai_service_secret:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing AI service secret.",
            )


class ProcessReportRequest(BaseModel):
    item_id: str
    institution_id: str
    campus_id: str
    type: Literal["lost", "found"]
    title: str
    category: str
    description: str
    color: Optional[str] = None
    brand: Optional[str] = None
    model: Optional[str] = None
    distinguishing_features: Optional[str] = None
    building: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    event_timestamp: Optional[str] = None
    image_urls: list[dict[str, str]] = Field(default_factory=list)
    idempotency_key: str


class VisionAnalyzeRequest(BaseModel):
    image_url: Optional[str] = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class MatchEvaluateRequest(BaseModel):
    lost_item: dict[str, Any]
    found_item: dict[str, Any]


class VerificationGenerateRequest(BaseModel):
    session_id: str
    match_id: str
    institution_id: str
    item_title: str
    category: str
    private_clues: str


class VerificationEvaluateRequest(BaseModel):
    session_id: str
    questions_and_answers: list[dict[str, Any]]


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        integrations={
            "gemini_configured": settings.is_gemini_configured(),
            "database_configured": settings.is_database_configured(),
            "secret_configured": settings.is_secret_configured(),
            "demo_mode": settings.demo_mode,
            "packages": {
                "langgraph": find_spec("langgraph") is not None,
                "google_genai": find_spec("google.genai") is not None,
                "open_clip": find_spec("open_clip") is not None,
                "sentence_transformers": find_spec("sentence_transformers") is not None,
            },
        }
    )


@app.post("/api/v1/pipeline/process-report", dependencies=[Depends(verify_service_secret)])
async def process_report(payload: ProcessReportRequest) -> dict[str, Any]:
    initial_state = {
        **payload.model_dump(),
        "retry_count": 0,
        "max_retries": 2,
        "is_simulated": False,
        "agent_trace": [],
    }
    config = {"configurable": {"thread_id": payload.idempotency_key}}
    result = await findly_workflow.ainvoke(initial_state, config=config)

    return {
        "run_id": result.get("run_id") or payload.idempotency_key,
        "status": "failed" if result.get("error_message") else "completed",
        "is_simulated": bool(result.get("is_simulated", False)),
        "matches_created": len(result.get("persisted_matches") or []),
        "vision_status": (result.get("vision_output") or {}).get("analysis_status", "unknown"),
        "agent_trace": result.get("agent_trace") or [],
    }


@app.post("/api/v1/vision/analyze", response_model=VisionAnalysisOutput, dependencies=[Depends(verify_service_secret)])
async def vision_analyze(payload: VisionAnalyzeRequest) -> VisionAnalysisOutput:
    return await analyze_item_image(image_url=payload.image_url, fallback_metadata=payload.metadata)


@app.post("/api/v1/matching/evaluate", response_model=MatchScoreBreakdown, dependencies=[Depends(verify_service_secret)])
def matching_evaluate(payload: MatchEvaluateRequest) -> MatchScoreBreakdown:
    return score_candidate_pair(payload.lost_item, payload.found_item)


@app.post(
    "/api/v1/verification/generate-questions",
    response_model=QuestionGenerationResponse,
    dependencies=[Depends(verify_service_secret)],
)
def verification_generate(payload: VerificationGenerateRequest) -> QuestionGenerationResponse:
    return generate_ownership_questions(
        item_title=payload.item_title,
        category=payload.category,
        private_clues=payload.private_clues,
    )


@app.post(
    "/api/v1/verification/evaluate-answers",
    response_model=AnswerEvaluationResponse,
    dependencies=[Depends(verify_service_secret)],
)
def verification_evaluate(payload: VerificationEvaluateRequest) -> AnswerEvaluationResponse:
    return evaluate_claimant_answers(payload.questions_and_answers)

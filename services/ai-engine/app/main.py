import base64
import hmac
import json
import os
from importlib.util import find_spec
from typing import Any, Literal, Optional
from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from app.config.settings import get_settings
from app.embeddings.text_embedder import get_text_embedder
from app.graph.workflow import findly_workflow, resume_workflow_from_review
from app.matching.scorer import score_candidate_pair
from app.models.schemas import HealthResponse, MatchScoreBreakdown, VisionAnalysisOutput
from app.tools.db import retrieve_opposite_candidates_hybrid
from app.verification.verifier import (
    AnswerEvaluationResponse,
    QuestionGenerationResponse,
    evaluate_claimant_answers,
    generate_ownership_questions,
)
from app.vision.analyzer import analyze_item_image

app = FastAPI(
    title="Findly AI Engine",
    version="1.1.0",
    description="Multi-agent vision, multi-image OpenCLIP, Sentence-Transformer, and LangGraph engine for Findly AI.",
)


def verify_service_secret(x_ai_secret: str | None = Header(default=None)) -> None:
    settings = get_settings()
    if settings.is_secret_configured():
        if not x_ai_secret or not hmac.compare_digest(x_ai_secret, settings.ai_service_secret):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing AI service secret.",
            )
    elif os.environ.get("VERCEL"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI_SERVICE_SECRET must be configured in deployed serverless environments.",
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
    require_human_review: bool = False


class ResumeWorkflowRequest(BaseModel):
    thread_id: str
    approved: bool
    notes: str = ""


class VisionAnalyzeRequest(BaseModel):
    image_url: Optional[str] = None
    image_base64: Optional[str] = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class SearchByImageRequest(BaseModel):
    institution_id: str
    target_type: Literal["lost", "found"] = "found"
    image_base64: str
    query_hint: str = ""
    limit: int = 12


class ConversationalExtractRequest(BaseModel):
    report_type: Literal["lost", "found"]
    messages: list[dict[str, str]]
    current_fields: dict[str, Any] = Field(default_factory=dict)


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

    interrupted = "__interrupt__" in result
    return {
        "run_id": result.get("run_id") or payload.idempotency_key,
        "status": "waiting_for_input" if interrupted else ("failed" if result.get("error_message") else "completed"),
        "interrupted": interrupted,
        "is_simulated": bool(result.get("is_simulated", False)),
        "matches_created": len(result.get("persisted_matches") or []),
        "vision_status": (result.get("vision_output") or {}).get("analysis_status", "unknown"),
        "agent_trace": result.get("agent_trace") or [],
    }


@app.post("/api/v1/pipeline/resume", dependencies=[Depends(verify_service_secret)])
async def resume_report(payload: ResumeWorkflowRequest) -> dict[str, Any]:
    result = await resume_workflow_from_review(payload.thread_id, payload.approved, payload.notes)
    return {
        "status": "completed",
        "agent_trace": result.get("agent_trace") or [],
        "notifications_sent": result.get("notifications_sent", 0),
    }


@app.post("/api/v1/vision/analyze", response_model=VisionAnalysisOutput, dependencies=[Depends(verify_service_secret)])
async def vision_analyze(payload: VisionAnalyzeRequest) -> VisionAnalysisOutput:
    raw_bytes = base64.b64decode(payload.image_base64) if payload.image_base64 else None
    return await analyze_item_image(
        image_bytes=raw_bytes,
        image_url=payload.image_url,
        fallback_metadata=payload.metadata,
    )


@app.post("/api/v1/vision/search-by-image", dependencies=[Depends(verify_service_secret)])
async def search_by_image(payload: SearchByImageRequest) -> dict[str, Any]:
    raw_bytes = base64.b64decode(payload.image_base64)
    vision = await analyze_item_image(
        image_bytes=raw_bytes,
        fallback_metadata={"title": payload.query_hint or "Visual Search Query"},
    )
    embedder = get_text_embedder()
    query_text = " ".join(
        part
        for part in [
            vision.category,
            vision.object_name,
            " ".join(vision.colors),
            vision.brand or "",
            " ".join(vision.visible_features),
            payload.query_hint,
        ]
        if part
    )
    txt_vec, txt_status, _, txt_meta = embedder.embed_text_with_meta(query_text)
    settings = get_settings()
    img_model = settings.openclip_model

    query_imgs = [vision.image_embedding] if (vision.embedding_generated and vision.image_embedding) else None
    candidates = retrieve_opposite_candidates_hybrid(
        institution_id=payload.institution_id,
        target_type=payload.target_type,
        query_image_embeddings=query_imgs,
        query_text_embedding=txt_vec,
        limit=payload.limit,
        query_image_model=img_model,
        query_text_model=txt_meta["model_name"],
    )

    query_item = {
        "id": "visual-query",
        "category": vision.category,
        "brand": vision.brand,
        "color": vision.colors[0] if vision.colors else None,
        "image_embeddings": query_imgs or [],
        "image_embedding_model": img_model if query_imgs else None,
        "text_embedding": txt_vec,
        "text_embedding_model": txt_meta["model_name"] if txt_vec is not None else None,
    }
    scored = []
    for cand in candidates:
        breakdown = score_candidate_pair(query_item, cand)
        scored.append({
            "item_id": cand["id"],
            "title": cand.get("title"),
            "category": cand.get("category"),
            "building": cand.get("building"),
            "overall_score": breakdown.overall_score,
            "visual_score": breakdown.visual_score,
            "description_score": breakdown.description_score,
            "explanation": breakdown.explanation,
        })
    scored.sort(key=lambda r: r["overall_score"], reverse=True)

    return {
        "vision_analysis": {k: v for k, v in vision.model_dump().items() if k != "image_embedding"},
        "embedding_generated": vision.embedding_generated,
        "text_embedding_status": txt_status,
        "text_embedding_model": txt_meta["model_name"],
        "text_embedding_provider": txt_meta["provider"],
        "results": scored[: payload.limit],
    }


class GeminiConversationPayload(BaseModel):
    extracted_fields: dict[str, Any] = Field(default_factory=dict)
    assistant_reply: str = Field(min_length=1)
    ready_to_submit: bool = False


@app.post("/api/v1/conversational/extract", dependencies=[Depends(verify_service_secret)])
def conversational_extract(payload: ConversationalExtractRequest) -> dict[str, Any]:
    """Extracts structured lost/found report fields from multi-turn natural conversation."""
    settings = get_settings()
    last_user_msg = ""
    for m in reversed(payload.messages):
        if m.get("role") == "user":
            last_user_msg = m.get("content", "")
            break

    fields = dict(payload.current_fields)

    if settings.is_gemini_configured():
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            prompt = f"""
You are Findly AI's conversational reporting assistant for a {payload.report_type} item.
Current extracted fields: {json.dumps(fields)}
Conversation history: {json.dumps(payload.messages)}
Return ONLY JSON:
{{
  "extracted_fields": {{
    "title": "...", "category": "Backpack|Electronics|Wallet / ID|Keys|Water Bottle|Clothing|Books / Notes|Accessories|Other",
    "description": "...", "color": "...", "brand": null, "building": "...", "eventDate": "YYYY-MM-DD or null",
    "privateClues": "any private identifying detail mentioned, or null"
  }},
  "assistant_reply": "Helpful follow-up question or confirmation summary",
  "ready_to_submit": true or false
}}
"""
            resp = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.2),
            )
            validated = GeminiConversationPayload.model_validate_json(resp.text or "{}")
            return {**validated.model_dump(), "is_simulated": False}
        except Exception:
            pass

    # Deterministic NLP slot-filling fallback
    low = last_user_msg.lower()
    if not fields.get("category"):
        for cat in ["Backpack", "Electronics", "Wallet / ID", "Keys", "Water Bottle", "Clothing", "Books / Notes", "Accessories"]:
            if cat.lower().split()[0] in low or ("phone" in low and cat == "Electronics") or ("laptop" in low and cat == "Electronics") or ("bag" in low and cat == "Backpack"):
                fields["category"] = cat
                break
    for color in ["navy blue", "dark blue", "black", "red", "silver", "white", "green", "teal", "brown", "gray"]:
        if color in low and not fields.get("color"):
            fields["color"] = color.title()
            break
    for bld in ["Central Library", "Engineering Block", "Student Union", "Science Hall", "Sports Complex", "Cafeteria"]:
        if bld.lower() in low and not fields.get("building"):
            fields["building"] = bld
            break
    if len(last_user_msg) >= 12:
        prev_desc = fields.get("description") or ""
        fields["description"] = (prev_desc + " " + last_user_msg).strip()
    if not fields.get("title") and fields.get("category"):
        fields["title"] = f"{fields.get('color', '')} {fields['category']}".strip()

    missing = [k for k in ("category", "description", "building") if not fields.get(k)]
    if missing:
        next_q = (
            "What category of item is it (e.g., Backpack, Electronics, Wallet)?"
            if "category" in missing
            else "Which campus building or area was it last seen/found in?"
            if "building" in missing
            else "Could you share a short description including color, brand, and any private clue?"
        )
        ready = False
    else:
        next_q = f"I have captured your {payload.report_type} report for '{fields.get('title')}' near {fields.get('building')}. You can add private clues or click Submit Report below."
        ready = True

    return {
        "extracted_fields": fields,
        "assistant_reply": next_q,
        "ready_to_submit": ready,
        "is_simulated": not settings.is_gemini_configured(),
    }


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

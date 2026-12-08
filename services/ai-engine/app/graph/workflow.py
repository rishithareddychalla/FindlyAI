from __future__ import annotations

import logging
import time
from typing import Any, Literal, Optional, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from app.config.settings import get_settings
from app.embeddings.text_embedder import get_text_embedder
from app.graph.checkpointer import FindlyDurableCheckpointer
from app.matching.scorer import score_candidate_pair
from app.tools.db import (
    check_existing_completed_run,
    create_match_notification,
    log_agent_event,
    persist_match_and_evidence,
    persist_multi_image_vision_and_embeddings,
    retrieve_opposite_candidates_hybrid,
    upsert_agent_run,
)
from app.vision.analyzer import analyze_item_image

logger = logging.getLogger(__name__)


class PipelineState(TypedDict, total=False):
    # Input report payload
    item_id: str
    institution_id: str
    campus_id: str
    type: Literal["lost", "found"]
    title: str
    category: str
    description: str
    color: Optional[str]
    brand: Optional[str]
    model: Optional[str]
    distinguishing_features: Optional[str]
    building: Optional[str]
    latitude: Optional[float]
    longitude: Optional[float]
    event_timestamp: Optional[str]
    image_urls: list[dict[str, str]]
    idempotency_key: str
    require_human_review: bool

    # Runtime workflow tracking
    run_id: Optional[str]
    already_completed: bool
    retry_count: int
    max_retries: int
    is_simulated: bool
    error_message: Optional[str]
    route_decision: str
    human_review_decision: Optional[dict[str, Any]]

    # Specialist agent outputs
    vision_output: dict[str, Any]
    image_embeddings: list[list[float]]
    image_embedding_model: Optional[str]
    text_embedding: Optional[list[float]]
    text_embedding_model: Optional[str]
    ranked_matches: list[dict[str, Any]]
    persisted_matches: list[dict[str, Any]]
    notifications_sent: int
    agent_trace: list[dict[str, Any]]


async def supervisor_receive_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    existing = check_existing_completed_run(state["idempotency_key"])
    if existing:
        trace = list(state.get("agent_trace") or [])
        trace.append({
            "agent": "Supervisor Agent",
            "task": "idempotency_guard",
            "status": "skipped_duplicate",
            "run_id": existing["id"],
        })
        return {
            "run_id": existing["id"],
            "already_completed": True,
            "is_simulated": bool(existing.get("is_simulated", False)),
            "agent_trace": trace,
        }

    run_id = upsert_agent_run(
        institution_id=state["institution_id"],
        trigger_item_id=state["item_id"],
        idempotency_key=state["idempotency_key"],
        workflow_type="report_investigation",
        current_node="supervisor_receive",
        status="running",
        retry_count=state.get("retry_count", 0),
        state_snapshot={"item_id": state["item_id"], "type": state["type"]},
    )
    dur = int((time.perf_counter() - t0) * 1000)
    log_agent_event(
        run_id,
        state["institution_id"],
        "Supervisor Agent",
        "receive_report_and_route",
        "completed",
        duration_ms=dur,
        output_summary={"item_id": state["item_id"], "type": state["type"], "route": "vision_agent"},
    )
    trace = list(state.get("agent_trace") or [])
    trace.append({"agent": "Supervisor Agent", "task": "receive_report_and_route", "status": "completed"})
    return {"run_id": run_id, "already_completed": False, "agent_trace": trace, "error_message": None}


async def vision_agent_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    settings = get_settings()
    images = state.get("image_urls") or []
    meta = {
        "category": state.get("category"),
        "title": state.get("title"),
        "color": state.get("color"),
        "brand": state.get("brand"),
        "model": state.get("model"),
        "distinguishing_features": state.get("distinguishing_features"),
    }

    try:
        per_image_results: list[dict[str, Any]] = []
        collected_embeddings: list[list[float]] = []
        merged_colors: list[str] = []
        merged_features: list[str] = []

        if images:
            for img_entry in images:
                v_out = await analyze_item_image(image_url=img_entry["url"], fallback_metadata=meta)
                v_dict = v_out.model_dump()
                per_image_results.append({"image_id": img_entry["image_id"], "vision": v_dict})
                if v_out.embedding_generated and v_out.image_embedding:
                    collected_embeddings.append(v_out.image_embedding)
                for c in v_out.colors:
                    if c not in merged_colors:
                        merged_colors.append(c)
                for f in v_out.visible_features:
                    if f not in merged_features:
                        merged_features.append(f)
            primary_vision = dict(per_image_results[0]["vision"])
            primary_vision["colors"] = merged_colors or primary_vision.get("colors", [])
            primary_vision["visible_features"] = merged_features or primary_vision.get("visible_features", [])
        else:
            v_out = await analyze_item_image(image_url=None, fallback_metadata=meta)
            primary_vision = v_out.model_dump()

        # Generate semantic text embedding from item text + extracted multi-image attributes
        embedder = get_text_embedder()
        text_parts = [
            state.get("title") or "",
            state.get("category") or "",
            state.get("description") or "",
            state.get("color") or "",
            state.get("brand") or "",
            state.get("model") or "",
            state.get("distinguishing_features") or "",
            primary_vision.get("object_name") or "",
            " ".join(primary_vision.get("colors") or []),
            " ".join(primary_vision.get("visible_features") or []),
        ]
        combined_text = " ".join(p.strip() for p in text_parts if p and p.strip())
        text_vec, text_status, _, text_meta = embedder.embed_text_with_meta(combined_text)
        active_img_model = settings.openclip_model if collected_embeddings else None

        persist_multi_image_vision_and_embeddings(
            item_id=state["item_id"],
            institution_id=state["institution_id"],
            per_image_results=per_image_results,
            consolidated_vision=primary_vision,
            text_embedding=text_vec,
            text_model=text_meta["model_name"],
            text_provider=text_meta["provider"],
            text_model_version=text_meta["model_version"],
            text_dimension=text_meta["dimension"],
        )

        is_sim = state.get("is_simulated", False) or (primary_vision.get("analysis_status") == "demo_fallback")
        dur = int((time.perf_counter() - t0) * 1000)
        log_agent_event(
            state.get("run_id"),
            state["institution_id"],
            "Vision Intelligence Agent",
            "multi_image_vision_and_embeddings",
            "completed",
            duration_ms=dur,
            output_summary={
                "images_processed": len(images),
                "image_embeddings_generated": len(collected_embeddings),
                "vision_status": primary_vision.get("analysis_status"),
                "provider": primary_vision.get("provider"),
                "text_embedding_status": text_status,
                "text_embedding_model": text_meta["model_name"],
                "text_embedding_provider": text_meta["provider"],
                "detected_object": primary_vision.get("object_name"),
            },
        )
        trace = list(state.get("agent_trace") or [])
        trace.append({
            "agent": "Vision Intelligence Agent",
            "task": "multi_image_vision_and_embeddings",
            "status": "completed",
            "images_processed": len(images),
            "image_embeddings_generated": len(collected_embeddings),
            "vision_status": primary_vision.get("analysis_status"),
            "text_embedding_model": text_meta["model_name"],
        })
        return {
            "vision_output": {k: v for k, v in primary_vision.items() if k != "image_embedding"},
            "image_embeddings": collected_embeddings,
            "image_embedding_model": active_img_model,
            "text_embedding": text_vec,
            "text_embedding_model": text_meta["model_name"] if text_vec is not None else None,
            "is_simulated": is_sim,
            "agent_trace": trace,
        }
    except Exception as exc:
        dur = int((time.perf_counter() - t0) * 1000)
        log_agent_event(
            state.get("run_id"),
            state["institution_id"],
            "Vision Intelligence Agent",
            "multi_image_vision_and_embeddings",
            "failed",
            duration_ms=dur,
            error_message=str(exc),
        )
        return {"error_message": str(exc), "retry_count": state.get("retry_count", 0) + 1}


async def matching_agent_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    settings = get_settings()
    embedder = get_text_embedder()
    target_type = "found" if state["type"] == "lost" else "lost"
    query_img_model = state.get("image_embedding_model") or settings.openclip_model
    query_txt_model = state.get("text_embedding_model") or embedder.active_identity()["model_name"]
    candidates = retrieve_opposite_candidates_hybrid(
        institution_id=state["institution_id"],
        target_type=target_type,
        query_image_embeddings=state.get("image_embeddings"),
        query_text_embedding=state.get("text_embedding"),
        limit=40,
        query_image_model=query_img_model,
        query_text_model=query_txt_model,
    )

    source_item = {
        "id": state["item_id"],
        "campus_id": state["campus_id"],
        "type": state["type"],
        "title": state["title"],
        "category": state["category"],
        "description": state["description"],
        "color": state.get("color"),
        "brand": state.get("brand"),
        "model": state.get("model"),
        "building": state.get("building"),
        "latitude": state.get("latitude"),
        "longitude": state.get("longitude"),
        "event_timestamp": state.get("event_timestamp"),
        "image_embeddings": state.get("image_embeddings") or [],
        "image_embedding_model": state.get("image_embedding_model"),
        "text_embedding": state.get("text_embedding"),
        "text_embedding_model": state.get("text_embedding_model"),
    }

    ranked: list[dict[str, Any]] = []
    persisted: list[dict[str, Any]] = []

    for cand in candidates:
        if state["type"] == "lost":
            lost_doc, found_doc = source_item, cand
        else:
            lost_doc, found_doc = cand, source_item

        breakdown = score_candidate_pair(lost_doc, found_doc)
        if breakdown.recommendation == "reject":
            continue

        b_dict = breakdown.model_dump()
        b_dict["candidate_reporter_id"] = cand.get("reporter_id")
        b_dict["candidate_title"] = cand.get("title")
        ranked.append(b_dict)

    ranked.sort(key=lambda x: x["overall_score"], reverse=True)
    top_ranked = ranked[:5]

    for b in top_ranked:
        if b["overall_score"] >= 0.45:
            match_id = persist_match_and_evidence(
                state["institution_id"],
                b,
                is_simulated=state.get("is_simulated", False),
            )
            if match_id:
                persisted.append({**b, "match_id": match_id})

    dur = int((time.perf_counter() - t0) * 1000)
    log_agent_event(
        state.get("run_id"),
        state["institution_id"],
        "Semantic Matching Agent",
        "hybrid_pgvector_cross_angle_matching",
        "completed",
        duration_ms=dur,
        output_summary={
            "candidates_evaluated": len(candidates),
            "viable_matches": len(top_ranked),
            "persisted_matches": len(persisted),
            "top_score": top_ranked[0]["overall_score"] if top_ranked else 0.0,
        },
    )
    trace = list(state.get("agent_trace") or [])
    trace.append({
        "agent": "Semantic Matching Agent",
        "task": "hybrid_pgvector_cross_angle_matching",
        "status": "completed",
        "candidates_evaluated": len(candidates),
        "persisted_matches": len(persisted),
    })
    return {"ranked_matches": top_ranked, "persisted_matches": persisted, "agent_trace": trace}


async def supervisor_evaluate_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    persisted = state.get("persisted_matches") or []
    promising = [m for m in persisted if m.get("recommendation") in ("investigate", "request_info")]
    if state.get("require_human_review"):
        decision = "human_review"
    elif promising:
        decision = "promising"
    else:
        decision = "low_confidence"

    dur = int((time.perf_counter() - t0) * 1000)
    log_agent_event(
        state.get("run_id"),
        state["institution_id"],
        "Supervisor Agent",
        "evaluate_match_confidence",
        "completed",
        duration_ms=dur,
        output_summary={"decision": decision, "promising_count": len(promising)},
    )
    trace = list(state.get("agent_trace") or [])
    trace.append({"agent": "Supervisor Agent", "task": "evaluate_match_confidence", "decision": decision})
    return {"route_decision": decision, "agent_trace": trace}


async def human_review_gate_node(state: PipelineState) -> dict[str, Any]:
    """
    Interrupts workflow execution and persists checkpoint so a human moderator can
    approve or reject escalation, then resume the exact workflow thread.
    """
    upsert_agent_run(
        institution_id=state["institution_id"],
        trigger_item_id=state["item_id"],
        idempotency_key=state["idempotency_key"],
        workflow_type="report_investigation",
        current_node="human_review_gate",
        status="waiting_for_input",
        retry_count=state.get("retry_count", 0),
        is_simulated=state.get("is_simulated", False),
        state_snapshot={"awaiting": "human_moderator_review"},
    )
    decision = interrupt({
        "reason": "Human moderator review requested",
        "item_id": state["item_id"],
        "ranked_matches": state.get("ranked_matches") or [],
    })
    trace = list(state.get("agent_trace") or [])
    trace.append({"agent": "Supervisor Agent", "task": "human_review_resumed", "decision": decision})
    approved = bool(isinstance(decision, dict) and decision.get("approved", True))
    return {
        "human_review_decision": decision if isinstance(decision, dict) else {"approved": approved},
        "route_decision": "promising" if approved else "low_confidence",
        "agent_trace": trace,
    }


async def verification_prep_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    persisted = state.get("persisted_matches") or []
    high_conf = [m for m in persisted if m.get("recommendation") == "investigate"]
    dur = int((time.perf_counter() - t0) * 1000)
    log_agent_event(
        state.get("run_id"),
        state["institution_id"],
        "Verification Agent",
        "prepare_ownership_challenge_policy",
        "completed",
        duration_ms=dur,
        output_summary={
            "high_confidence_matches": len(high_conf),
            "policy": "Private clue verification required before ownership confirmation",
        },
    )
    trace = list(state.get("agent_trace") or [])
    trace.append({"agent": "Verification Agent", "task": "prepare_ownership_challenge_policy", "status": "completed"})
    return {"agent_trace": trace}


async def notification_agent_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    sent = 0
    for m in state.get("persisted_matches") or []:
        if m.get("recommendation") in ("investigate", "request_info") and m.get("candidate_reporter_id"):
            create_match_notification(
                institution_id=state["institution_id"],
                user_id=m["candidate_reporter_id"],
                match_id=m["match_id"],
                item_id=state["item_id"],
                title="Potential match discovered by Findly AI",
                message=f"A {int(m['overall_score'] * 100)}% confidence match was found for \"{m.get('candidate_title', 'your item')}\". Review the evidence and start verification.",
            )
            sent += 1

    dur = int((time.perf_counter() - t0) * 1000)
    log_agent_event(
        state.get("run_id"),
        state["institution_id"],
        "Notification Agent",
        "dispatch_match_notifications",
        "completed",
        duration_ms=dur,
        output_summary={"notifications_dispatched": sent, "private_clues_exposed": False},
    )
    trace = list(state.get("agent_trace") or [])
    trace.append({"agent": "Notification Agent", "task": "dispatch_match_notifications", "sent": sent})
    return {"notifications_sent": sent, "agent_trace": trace}


async def recovery_agent_node(state: PipelineState) -> dict[str, Any]:
    t0 = time.perf_counter()
    dur = int((time.perf_counter() - t0) * 1000)
    log_agent_event(
        state.get("run_id"),
        state["institution_id"],
        "Recovery Coordination Agent",
        "await_verification_for_handover",
        "completed",
        duration_ms=dur,
        output_summary={"status": "awaiting_user_verification_and_consent"},
    )
    trace = list(state.get("agent_trace") or [])
    trace.append({"agent": "Recovery Coordination Agent", "task": "await_verification_for_handover", "status": "completed"})
    return {"agent_trace": trace}


async def finalize_node(state: PipelineState) -> dict[str, Any]:
    if state.get("already_completed"):
        return {}
    final_status = "failed" if state.get("error_message") else "completed"
    upsert_agent_run(
        institution_id=state["institution_id"],
        trigger_item_id=state["item_id"],
        idempotency_key=state["idempotency_key"],
        workflow_type="report_investigation",
        current_node="finalize",
        status=final_status,
        retry_count=state.get("retry_count", 0),
        is_simulated=state.get("is_simulated", False),
        state_snapshot={
            "persisted_matches": len(state.get("persisted_matches") or []),
            "notifications_sent": state.get("notifications_sent", 0),
        },
        error_message=state.get("error_message"),
    )
    return {}


def route_after_receive(state: PipelineState) -> str:
    return "already_done" if state.get("already_completed") else "vision"


def route_after_vision(state: PipelineState) -> str:
    if state.get("error_message"):
        if state.get("retry_count", 0) <= state.get("max_retries", 2):
            return "retry_vision"
        return "finalize"
    return "matching"


def route_after_eval(state: PipelineState) -> str:
    dec = state.get("route_decision")
    if dec == "human_review":
        return "human_review"
    if dec == "promising":
        return "promising"
    return "low_confidence"


def route_after_human_review(state: PipelineState) -> str:
    return "promising" if state.get("route_decision") == "promising" else "low_confidence"


def build_findly_graph(checkpointer: Optional[FindlyDurableCheckpointer] = None):
    builder = StateGraph(PipelineState)
    builder.add_node("supervisor_receive", supervisor_receive_node)
    builder.add_node("vision_agent", vision_agent_node)
    builder.add_node("matching_agent", matching_agent_node)
    builder.add_node("supervisor_evaluate", supervisor_evaluate_node)
    builder.add_node("human_review_gate", human_review_gate_node)
    builder.add_node("verification_agent", verification_prep_node)
    builder.add_node("notification_agent", notification_agent_node)
    builder.add_node("recovery_agent", recovery_agent_node)
    builder.add_node("finalize", finalize_node)

    builder.add_edge(START, "supervisor_receive")
    builder.add_conditional_edges(
        "supervisor_receive",
        route_after_receive,
        {"already_done": END, "vision": "vision_agent"},
    )
    builder.add_conditional_edges(
        "vision_agent",
        route_after_vision,
        {
            "retry_vision": "vision_agent",
            "matching": "matching_agent",
            "finalize": "finalize",
        },
    )
    builder.add_edge("matching_agent", "supervisor_evaluate")
    builder.add_conditional_edges(
        "supervisor_evaluate",
        route_after_eval,
        {
            "human_review": "human_review_gate",
            "promising": "verification_agent",
            "low_confidence": "finalize",
        },
    )
    builder.add_conditional_edges(
        "human_review_gate",
        route_after_human_review,
        {"promising": "verification_agent", "low_confidence": "finalize"},
    )
    builder.add_edge("verification_agent", "notification_agent")
    builder.add_edge("notification_agent", "recovery_agent")
    builder.add_edge("recovery_agent", "finalize")
    builder.add_edge("finalize", END)

    return builder.compile(checkpointer=checkpointer or FindlyDurableCheckpointer())


durable_checkpointer = FindlyDurableCheckpointer()
findly_workflow = build_findly_graph(durable_checkpointer)


async def resume_workflow_from_review(thread_id: str, approved: bool, notes: str = "") -> dict[str, Any]:
    config = {"configurable": {"thread_id": thread_id}}
    return await findly_workflow.ainvoke(Command(resume={"approved": approved, "notes": notes}), config=config)

from __future__ import annotations

import json
import logging
from contextlib import contextmanager
from typing import Any, Iterator, Optional

import psycopg
from psycopg.rows import dict_row

from app.config.settings import get_settings

logger = logging.getLogger(__name__)


@contextmanager
def get_db_conn() -> Iterator[Optional[psycopg.Connection]]:
    settings = get_settings()
    if not settings.is_database_configured():
        yield None
        return
    conn = psycopg.connect(settings.database_url, row_factory=dict_row)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def format_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


def upsert_agent_run(
    institution_id: str,
    trigger_item_id: str,
    idempotency_key: str,
    workflow_type: str,
    current_node: str,
    status: str,
    retry_count: int = 0,
    is_simulated: bool = False,
    state_snapshot: Optional[dict[str, Any]] = None,
    error_message: Optional[str] = None,
) -> Optional[str]:
    with get_db_conn() as conn:
        if conn is None:
            return None
        row = conn.execute(
            """
            INSERT INTO agent_runs (
                institution_id, trigger_item_id, idempotency_key, workflow_type,
                current_node, status, retry_count, is_simulated, state_snapshot, error_message,
                completed_at
            )
            VALUES (%s, %s, %s, %s, %s, %s::agent_run_status, %s, %s, %s::jsonb, %s,
                    CASE WHEN %s IN ('completed', 'failed', 'cancelled') THEN NOW() ELSE NULL END)
            ON CONFLICT (idempotency_key) DO UPDATE SET
                current_node = EXCLUDED.current_node,
                status = EXCLUDED.status,
                retry_count = EXCLUDED.retry_count,
                is_simulated = EXCLUDED.is_simulated,
                state_snapshot = EXCLUDED.state_snapshot,
                error_message = EXCLUDED.error_message,
                completed_at = EXCLUDED.completed_at,
                updated_at = NOW()
            RETURNING id
            """,
            (
                institution_id,
                trigger_item_id,
                idempotency_key,
                workflow_type,
                current_node,
                status,
                retry_count,
                is_simulated,
                json.dumps(state_snapshot or {}),
                error_message,
                status,
            ),
        ).fetchone()
        return str(row["id"]) if row else None


def log_agent_event(
    agent_run_id: Optional[str],
    institution_id: str,
    agent_name: str,
    task_name: str,
    status: str,
    duration_ms: Optional[int] = None,
    output_summary: Optional[dict[str, Any]] = None,
    error_message: Optional[str] = None,
) -> None:
    if not agent_run_id:
        return
    with get_db_conn() as conn:
        if conn is None:
            return
        conn.execute(
            """
            INSERT INTO agent_events (
                agent_run_id, institution_id, agent_name, task_name, status,
                duration_ms, output_summary, error_message,
                completed_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s,
                    CASE WHEN %s IN ('completed', 'failed', 'skipped') THEN NOW() ELSE NULL END)
            """,
            (
                agent_run_id,
                institution_id,
                agent_name,
                task_name,
                status,
                duration_ms,
                json.dumps(output_summary or {}),
                error_message,
                status,
            ),
        )


def persist_vision_and_embeddings(
    item_id: str,
    institution_id: str,
    vision_output: dict[str, Any],
    image_id: Optional[str],
    text_embedding: Optional[list[float]],
    text_model: str,
) -> None:
    with get_db_conn() as conn:
        if conn is None:
            return

        conn.execute(
            """
            INSERT INTO item_attributes (
                item_id, image_id, institution_id, category, object_name, colors,
                brand, model, visible_features, shape, material, confidence,
                provider, analysis_status, is_simulated, raw_payload
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            """,
            (
                item_id,
                image_id,
                institution_id,
                vision_output.get("category"),
                vision_output.get("object_name"),
                vision_output.get("colors") or [],
                vision_output.get("brand"),
                vision_output.get("model"),
                vision_output.get("visible_features") or [],
                vision_output.get("shape"),
                vision_output.get("material"),
                vision_output.get("confidence"),
                vision_output.get("provider", "gemini"),
                vision_output.get("analysis_status", "completed"),
                vision_output.get("analysis_status") == "demo_fallback",
                json.dumps({k: v for k, v in vision_output.items() if k != "image_embedding"}),
            ),
        )

        img_emb = vision_output.get("image_embedding")
        if img_emb and image_id and vision_output.get("embedding_generated"):
            conn.execute(
                """
                INSERT INTO image_embeddings (item_id, image_id, institution_id, embedding, model_name, is_normalized)
                VALUES (%s, %s, %s, %s::vector, %s, TRUE)
                ON CONFLICT (image_id, model_name) DO UPDATE SET embedding = EXCLUDED.embedding
                """,
                (item_id, image_id, institution_id, format_pgvector(img_emb), "ViT-B-32"),
            )

        if text_embedding:
            conn.execute(
                """
                INSERT INTO text_embeddings (item_id, institution_id, embedding, model_name, is_normalized)
                VALUES (%s, %s, %s::vector, %s, TRUE)
                ON CONFLICT (item_id) DO UPDATE SET embedding = EXCLUDED.embedding, updated_at = NOW()
                """,
                (item_id, institution_id, format_pgvector(text_embedding), text_model),
            )

        conn.execute(
            "UPDATE items SET ai_analysis_status = %s, updated_at = NOW() WHERE id = %s",
            (vision_output.get("analysis_status", "completed"), item_id),
        )


def retrieve_opposite_candidates(
    institution_id: str,
    target_type: str,
    limit: int = 30,
) -> list[dict[str, Any]]:
    with get_db_conn() as conn:
        if conn is None:
            return []
        rows = conn.execute(
            """
            SELECT i.id, i.institution_id, i.campus_id, i.reporter_id, i.type, i.title, i.category,
                   i.description, i.color, i.brand, i.model, i.building, i.latitude, i.longitude,
                   i.event_timestamp,
                   (SELECT ie.embedding::text FROM image_embeddings ie WHERE ie.item_id = i.id LIMIT 1) AS img_vec,
                   (SELECT te.embedding::text FROM text_embeddings te WHERE te.item_id = i.id LIMIT 1) AS txt_vec
            FROM items i
            WHERE i.institution_id = %s
              AND i.type = %s::item_type
              AND i.is_draft = FALSE
              AND i.is_removed = FALSE
              AND i.status NOT IN ('recovered', 'closed', 'archived')
            ORDER BY i.created_at DESC
            LIMIT %s
            """,
            (institution_id, target_type, limit),
        ).fetchall()

        results = []
        for r in rows:
            d = dict(r)
            if d.get("img_vec"):
                d["image_embedding"] = [float(x) for x in d["img_vec"].strip("[]").split(",")]
            if d.get("txt_vec"):
                d["text_embedding"] = [float(x) for x in d["txt_vec"].strip("[]").split(",")]
            results.append(d)
        return results


def persist_match_and_evidence(
    institution_id: str,
    breakdown: dict[str, Any],
    is_simulated: bool = False,
) -> Optional[str]:
    with get_db_conn() as conn:
        if conn is None:
            return None
        row = conn.execute(
            """
            INSERT INTO matches (
                institution_id, lost_item_id, found_item_id, status,
                overall_score, visual_score, description_score, location_score, time_score, attribute_score,
                recommendation, ai_explanation, missing_signals, is_simulated
            )
            VALUES (%s, %s, %s, 'candidate', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (lost_item_id, found_item_id) DO UPDATE SET
                overall_score = EXCLUDED.overall_score,
                visual_score = EXCLUDED.visual_score,
                description_score = EXCLUDED.description_score,
                location_score = EXCLUDED.location_score,
                time_score = EXCLUDED.time_score,
                attribute_score = EXCLUDED.attribute_score,
                recommendation = EXCLUDED.recommendation,
                ai_explanation = EXCLUDED.ai_explanation,
                missing_signals = EXCLUDED.missing_signals,
                is_simulated = EXCLUDED.is_simulated,
                updated_at = NOW()
            RETURNING id
            """,
            (
                institution_id,
                breakdown["lost_report_id"],
                breakdown["found_report_id"],
                breakdown["overall_score"],
                breakdown.get("visual_score"),
                breakdown.get("description_score"),
                breakdown.get("location_score"),
                breakdown.get("time_score"),
                breakdown.get("attribute_score"),
                breakdown["recommendation"],
                breakdown["explanation"],
                breakdown.get("missing_signals") or [],
                is_simulated,
            ),
        ).fetchone()

        if not row:
            return None
        match_id = str(row["id"])

        conn.execute("DELETE FROM match_evidence WHERE match_id = %s", (match_id,))
        for detail in breakdown.get("positive_evidence", []):
            conn.execute(
                "INSERT INTO match_evidence (match_id, institution_id, evidence_type, signal_name, detail) VALUES (%s, %s, 'positive', 'multimodal', %s)",
                (match_id, institution_id, detail),
            )
        for detail in breakdown.get("contradictory_evidence", []):
            conn.execute(
                "INSERT INTO match_evidence (match_id, institution_id, evidence_type, signal_name, detail) VALUES (%s, %s, 'contradictory', 'multimodal', %s)",
                (match_id, institution_id, detail),
            )
        for detail in breakdown.get("missing_signals", []):
            conn.execute(
                "INSERT INTO match_evidence (match_id, institution_id, evidence_type, signal_name, detail) VALUES (%s, %s, 'unavailable', 'missing_signal', %s)",
                (match_id, institution_id, detail),
            )
        return match_id


def create_match_notification(
    institution_id: str,
    user_id: str,
    match_id: str,
    item_id: str,
    title: str,
    message: str,
) -> None:
    with get_db_conn() as conn:
        if conn is None:
            return
        conn.execute(
            """
            INSERT INTO notifications (institution_id, user_id, type, title, message, deep_link, related_item_id, related_match_id, dedupe_key)
            VALUES (%s, %s, 'potential_match', %s, %s, %s, %s, %s, %s)
            ON CONFLICT (user_id, dedupe_key) DO NOTHING
            """,
            (
                institution_id,
                user_id,
                title,
                message,
                f"/matches/{match_id}",
                item_id,
                match_id,
                f"match:{match_id}:user:{user_id}",
            ),
        )

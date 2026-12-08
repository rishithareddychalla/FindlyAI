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
    conn = psycopg.connect(
        settings.database_url,
        row_factory=dict_row,
        prepare_threshold=None,
        connect_timeout=10,
    )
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


def _parse_pgvector(val: Optional[str]) -> Optional[list[float]]:
    if not val:
        return None
    stripped = val.strip().strip("[]")
    if not stripped:
        return None
    return [float(x) for x in stripped.split(",")]


def check_existing_completed_run(idempotency_key: str) -> Optional[dict[str, Any]]:
    """Prevents duplicate execution if the exact idempotency_key already completed."""
    with get_db_conn() as conn:
        if conn is None:
            return None
        row = conn.execute(
            "SELECT id, status, is_simulated, state_snapshot FROM agent_runs WHERE idempotency_key = %s",
            (idempotency_key,),
        ).fetchone()
        if row and row["status"] == "completed":
            return dict(row)
        return None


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


def persist_multi_image_vision_and_embeddings(
    item_id: str,
    institution_id: str,
    per_image_results: list[dict[str, Any]],
    consolidated_vision: dict[str, Any],
    text_embedding: Optional[list[float]],
    text_model: str,
    text_provider: str = "sentence_transformers",
    text_model_version: str = "v1",
    text_dimension: int = 384,
) -> None:
    """Stores item attributes and per-image OpenCLIP embeddings (multi-angle) + model-tagged text embedding."""
    settings = get_settings()
    with get_db_conn() as conn:
        if conn is None:
            return

        # Store consolidated or per-image attributes
        for entry in per_image_results or [{"image_id": None, "vision": consolidated_vision}]:
            v = entry["vision"]
            img_id = entry.get("image_id")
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
                    img_id,
                    institution_id,
                    v.get("category"),
                    v.get("object_name"),
                    v.get("colors") or [],
                    v.get("brand"),
                    v.get("model"),
                    v.get("visible_features") or [],
                    v.get("shape"),
                    v.get("material"),
                    v.get("confidence"),
                    v.get("provider", "gemini"),
                    v.get("analysis_status", "completed"),
                    v.get("analysis_status") == "demo_fallback",
                    json.dumps({k: val for k, val in v.items() if k != "image_embedding"}),
                ),
            )

            img_emb = v.get("image_embedding")
            if img_emb and img_id and v.get("embedding_generated"):
                raw_img_model = str(v.get("embedding_model") or f"{settings.openclip_model}:{settings.openclip_pretrained}")
                if ":" in raw_img_model:
                    img_model_name, img_model_version = raw_img_model.split(":", 1)
                else:
                    img_model_name, img_model_version = raw_img_model, settings.openclip_pretrained
                conn.execute(
                    """
                    INSERT INTO image_embeddings (
                        item_id, image_id, institution_id, embedding, model_name, model_version,
                        provider, dimension, is_normalized
                    )
                    VALUES (%s, %s, %s, %s::vector, %s, %s, 'openclip', %s, TRUE)
                    ON CONFLICT (image_id, model_name) DO UPDATE SET
                        embedding = EXCLUDED.embedding,
                        model_version = EXCLUDED.model_version,
                        provider = EXCLUDED.provider,
                        dimension = EXCLUDED.dimension
                    """,
                    (item_id, img_id, institution_id, format_pgvector(img_emb), img_model_name, img_model_version, len(img_emb)),
                )

        if text_embedding:
            conn.execute(
                """
                INSERT INTO text_embeddings (
                    item_id, institution_id, embedding, model_name, provider, model_version, dimension, is_normalized
                )
                VALUES (%s, %s, %s::vector, %s, %s, %s, %s, TRUE)
                ON CONFLICT (item_id, model_name) DO UPDATE SET
                    embedding = EXCLUDED.embedding,
                    provider = EXCLUDED.provider,
                    model_version = EXCLUDED.model_version,
                    dimension = EXCLUDED.dimension,
                    updated_at = NOW()
                """,
                (item_id, institution_id, format_pgvector(text_embedding), text_model, text_provider, text_model_version, text_dimension),
            )

        conn.execute(
            "UPDATE items SET ai_analysis_status = %s, updated_at = NOW() WHERE id = %s",
            (consolidated_vision.get("analysis_status", "completed"), item_id),
        )


def retrieve_opposite_candidates_hybrid(
    institution_id: str,
    target_type: str,
    query_image_embeddings: Optional[list[list[float]]] = None,
    query_text_embedding: Optional[list[float]] = None,
    limit: int = 30,
    query_image_model: str = "ViT-B-32",
    query_text_model: str = "all-MiniLM-L6-v2",
) -> list[dict[str, Any]]:
    """
    Hybrid pgvector retrieval: enforces strict model-space filtering (image & text model_name)
    so incompatible embedding spaces are never mixed, and returns per-image embeddings for cross-angle matching.
    """
    with get_db_conn() as conn:
        if conn is None:
            return []

        primary_img_vec = format_pgvector(query_image_embeddings[0]) if query_image_embeddings else None
        txt_vec = format_pgvector(query_text_embedding) if query_text_embedding else None

        rows = conn.execute(
            """
            WITH hybrid_ids AS (
              SELECT item_id, hybrid_score
              FROM match_hybrid_candidates(
                %s::uuid,
                %s::item_type,
                %s::vector,
                %s::vector,
                %s,
                %s,
                %s
              )
            ),
            recent_ids AS (
              SELECT id AS item_id, 0.0::double precision AS hybrid_score
              FROM items
              WHERE institution_id = %s
                AND type = %s::item_type
                AND is_draft = FALSE
                AND is_removed = FALSE
                AND status NOT IN ('recovered', 'closed', 'archived')
              ORDER BY created_at DESC
              LIMIT %s
            ),
            combined AS (
              SELECT item_id, MAX(hybrid_score) AS score
              FROM (SELECT * FROM hybrid_ids UNION ALL SELECT * FROM recent_ids) u
              GROUP BY item_id
              ORDER BY score DESC
              LIMIT %s
            )
            SELECT i.id, i.institution_id, i.campus_id, i.reporter_id, i.type, i.title, i.category,
                   i.description, i.color, i.brand, i.model, i.building, i.latitude, i.longitude,
                   i.event_timestamp,
                   ARRAY(SELECT ie.embedding::text FROM image_embeddings ie WHERE ie.item_id = i.id AND ie.model_name = %s) AS img_vecs,
                   (SELECT te.embedding::text FROM text_embeddings te WHERE te.item_id = i.id AND te.model_name = %s LIMIT 1) AS txt_vec
            FROM combined c
            JOIN items i ON i.id = c.item_id
            ORDER BY c.score DESC, i.created_at DESC
            """,
            (
                institution_id,
                target_type,
                primary_img_vec,
                txt_vec,
                limit,
                query_image_model,
                query_text_model,
                institution_id,
                target_type,
                limit,
                limit,
                query_image_model,
                query_text_model,
            ),
        ).fetchall()

        results = []
        for r in rows:
            d = dict(r)
            raw_vecs = d.pop("img_vecs", None) or []
            parsed_imgs = [v for v in (_parse_pgvector(rv) for rv in raw_vecs) if v is not None]
            d["image_embeddings"] = parsed_imgs
            d["image_embedding"] = parsed_imgs[0] if parsed_imgs else None
            d["image_embedding_model"] = query_image_model if parsed_imgs else None
            d["text_embedding"] = _parse_pgvector(d.pop("txt_vec", None))
            d["text_embedding_model"] = query_text_model if d["text_embedding"] is not None else None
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

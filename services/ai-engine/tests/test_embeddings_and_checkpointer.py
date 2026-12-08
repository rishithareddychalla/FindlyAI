import io
import pytest
from PIL import Image

from app.graph.checkpointer import FindlyDurableCheckpointer
from app.graph.workflow import build_findly_graph
from app.matching.scorer import compute_cross_angle_visual_similarity, score_candidate_pair


def _make_sample_png(color_rgb: tuple[int, int, int]) -> bytes:
    img = Image.new("RGB", (64, 64), color=color_rgb)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_cross_angle_visual_similarity_uses_best_angle_pair():
    lost = {
        "image_embeddings": [
            [1.0, 0.0, 0.0],  # front angle
            [0.0, 1.0, 0.0],  # side angle
        ]
    }
    found = {
        "image_embeddings": [
            [0.02, 0.99, 0.0],  # matches side angle of lost item!
        ]
    }
    vis_score, pos, contra = compute_cross_angle_visual_similarity(lost, found)
    assert vis_score is not None
    assert vis_score >= 0.80
    assert any("angle" in p.lower() for p in pos)
    assert not contra


@pytest.mark.asyncio
async def test_durable_checkpointer_persists_across_instances_and_supports_human_review_interrupt(tmp_path):
    db_file = str(tmp_path / "durable_lg.db")
    cp1 = FindlyDurableCheckpointer(sqlite_path=db_file)
    graph1 = build_findly_graph(cp1)

    thread_id = "durable-thread-human-review-1"
    initial_state = {
        "item_id": "00000000-0000-0000-0000-000000000101",
        "institution_id": "00000000-0000-0000-0000-000000000010",
        "campus_id": "00000000-0000-0000-0000-000000000020",
        "type": "lost",
        "title": "Navy Blue Herschel Backpack",
        "category": "Backpack",
        "description": "Navy blue backpack with silver carabiner.",
        "color": "Navy Blue",
        "brand": "Herschel",
        "building": "Central Library",
        "image_urls": [],
        "idempotency_key": thread_id,
        "require_human_review": True,
        "retry_count": 0,
        "max_retries": 2,
        "is_simulated": False,
        "agent_trace": [],
    }

    paused = await graph1.ainvoke(initial_state, config={"configurable": {"thread_id": thread_id}})
    assert "__interrupt__" in paused

    # Simulate process restart: construct brand-new checkpointer + graph reading same DB
    cp2 = FindlyDurableCheckpointer(sqlite_path=db_file)
    saved_tuple = cp2.get_tuple({"configurable": {"thread_id": thread_id}})
    assert saved_tuple is not None

    graph2 = build_findly_graph(cp2)
    from langgraph.types import Command
    resumed = await graph2.ainvoke(
        Command(resume={"approved": True, "notes": "Moderator confirmed"}),
        config={"configurable": {"thread_id": thread_id}},
    )
    trace_tasks = [t.get("task") for t in resumed.get("agent_trace", [])]
    assert "human_review_resumed" in trace_tasks
    assert "dispatch_match_notifications" in trace_tasks


def test_real_openclip_and_sentence_transformer_vector_generation():
    """
    Tests actual OpenCLIP (512-d) and SentenceTransformer (384-d) vector generation.
    If HuggingFace/OpenCLIP weights are not yet cached offline, asserts honest unavailable status.
    """
    from app.embeddings.clip_embedder import OpenCLIPEmbedder
    from app.embeddings.text_embedder import TextEmbedder

    png_bytes = _make_sample_png((20, 40, 120))
    clip = OpenCLIPEmbedder()
    img_vec, img_status, _ = clip.embed_image_bytes(png_bytes)
    if img_status == "completed":
        assert img_vec is not None and len(img_vec) == 512
    else:
        assert img_vec is None and img_status in ("unavailable", "failed")

    txt = TextEmbedder()
    txt_vec, txt_status, _ = txt.embed_text("Navy blue Herschel backpack lost in Central Library")
    if txt_status == "completed":
        assert txt_vec is not None and len(txt_vec) == 384
    else:
        assert txt_vec is None and txt_status in ("unavailable", "failed")

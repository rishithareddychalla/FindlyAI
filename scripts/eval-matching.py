"""
Findly AI — Phase 3 Diverse Matching Evaluation Benchmark (Dev / Val / Test Splits)
Compares four retrieval & scoring strategies:
  1. image_only
  2. text_only
  3. hybrid (image + text)
  4. full_reranker (cross-angle image + text + geo + time + contradiction detection)

Across disjoint development, validation, and held-out test splits containing:
- Multi-angle images, missing metadata, noisy descriptions
- Visually similar different-brand decoys, similar-color different-object decoys
- Incorrect timestamps & cross-campus decoys
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "ai-engine"))

from app.embeddings.text_embedder import cosine_similarity  # noqa: E402
from app.matching.scorer import compute_cross_angle_visual_similarity, score_candidate_pair  # noqa: E402


def _norm_vec(seed: int, dim: int = 32, noise_scale: float = 0.0, base: list[float] | None = None) -> list[float]:
    rng = np.random.default_rng(seed)
    if base is None:
        v = rng.normal(0, 1, size=dim)
    else:
        v = np.asarray(base, dtype=np.float64) + rng.normal(0, noise_scale, size=dim)
    norm = float(np.linalg.norm(v))
    return (v / norm).tolist() if norm > 0 else v.tolist()


CATEGORIES = ["Backpack", "Electronics", "Water Bottle", "Wallet / ID", "Keys", "Clothing", "Books / Notes", "Accessories"]
BRANDS_BY_CAT = {
    "Backpack": ["Herschel", "North Face", "JanSport", "Osprey"],
    "Electronics": ["Apple", "Sony", "Samsung", "Logitech"],
    "Water Bottle": ["Hydro Flask", "Yeti", "Nalgene", "Contigo"],
    "Wallet / ID": ["Coach", "Fossil", "Bellroy", "Herschel"],
    "Keys": ["Tile", "KeySmart", "Orbit", None],
    "Clothing": ["Nike", "Patagonia", "Uniqlo", "Adidas"],
    "Books / Notes": ["Moleskine", "Oxford", "Pearson", None],
    "Accessories": ["Ray-Ban", "Oakley", "Casio", "Seiko"],
}
COLORS = ["Navy Blue", "Black", "Silver", "Teal", "Crimson Red", "Brown", "Gray", "Forest Green"]
BUILDINGS = [
    ("Central Library", 12.9718, 77.5948),
    ("Engineering Block", 12.9730, 77.5960),
    ("Student Union", 12.9712, 77.5941),
    ("Science Hall", 12.9705, 77.5930),
    ("Sports Complex", 12.9740, 77.5980),
    ("Main Cafeteria", 12.9708, 77.5935),
]


def generate_split(split_name: str, seed_offset: int, num_queries: int, num_hard_negatives: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, str]]:
    rng = np.random.default_rng(seed_offset)
    lost_items: list[dict[str, Any]] = []
    found_items: list[dict[str, Any]] = []
    truth: dict[str, str] = {}

    for i in range(num_queries):
        cat = CATEGORIES[i % len(CATEGORIES)]
        brand_pool = BRANDS_BY_CAT[cat]
        brand = brand_pool[i % len(brand_pool)]
        color = COLORS[i % len(COLORS)]
        bld, lat, lng = BUILDINGS[i % len(BUILDINGS)]
        day = 1 + (i % 10)
        lost_ts = f"2026-12-{day:02d}T10:00:00Z"

        base_img = _norm_vec(seed_offset + i * 100 + 1, 32)
        alt_angle_img = _norm_vec(seed_offset + i * 100 + 2, 32, noise_scale=0.20, base=base_img)
        txt_vec = _norm_vec(seed_offset + i * 100 + 3, 32)

        lid = f"{split_name}_L{i+1:02d}"
        fid = f"{split_name}_F{i+1:02d}"
        truth[lid] = fid

        # Noisy realistic lost report (every 4th query drops building or brand)
        lost_items.append({
            "id": lid,
            "campus_id": "C1",
            "category": cat,
            "brand": None if i % 5 == 4 else brand,
            "color": color,
            "building": None if i % 6 == 5 else bld,
            "latitude": None if i % 6 == 5 else lat,
            "longitude": None if i % 6 == 5 else lng,
            "event_timestamp": lost_ts,
            "image_embeddings": [base_img, alt_angle_img],
            "text_embedding": txt_vec,
        })

        # True found match with camera-angle shift, optional missing brand, color synonym, GPS drift
        found_brand = None if i % 3 == 0 else brand
        found_color = "Dark Blue" if color == "Navy Blue" else color
        found_img = _norm_vec(seed_offset + i * 100 + 4, 32, noise_scale=0.25, base=alt_angle_img)
        found_txt = _norm_vec(seed_offset + i * 100 + 5, 32, noise_scale=0.26, base=txt_vec)
        drift_lat = lat + float(rng.uniform(-0.001, 0.001))
        drift_lng = lng + float(rng.uniform(-0.001, 0.001))
        found_ts = f"2026-12-{day:02d}T{12 + (i % 8):02d}:30:00Z"

        found_items.append({
            "id": fid,
            "campus_id": "C1",
            "category": cat,
            "brand": found_brand,
            "color": found_color,
            "building": bld,
            "latitude": drift_lat,
            "longitude": drift_lng,
            "event_timestamp": found_ts,
            "image_embeddings": [found_img],
            "text_embedding": found_txt,
        })

    # Diverse Hard Negatives
    for j in range(num_hard_negatives):
        src_idx = j % num_queries
        src_lost = lost_items[src_idx]
        cat = src_lost["category"]
        brand_pool = [b for b in BRANDS_BY_CAT[cat] if b != src_lost.get("brand")]
        hn_id = f"{split_name}_HN{j+1:02d}"
        scenario = j % 6

        if scenario == 0:
            # Same category, same color, DIFFERENT brand, visually close
            hn_cat, hn_brand, hn_color = cat, (brand_pool[0] if brand_pool else "Generic"), src_lost["color"]
            hn_campus, hn_bld, hn_lat, hn_lng = "C1", BUILDINGS[src_idx % len(BUILDINGS)][0], BUILDINGS[src_idx % len(BUILDINGS)][1], BUILDINGS[src_idx % len(BUILDINGS)][2]
            hn_ts = src_lost["event_timestamp"].replace("T10:", "T14:")
            img_noise, txt_noise = 0.22, 0.28
        elif scenario == 1:
            # Different object with SAME color & similar description embedding
            other_cat = CATEGORIES[(src_idx + 2) % len(CATEGORIES)]
            hn_cat, hn_brand, hn_color = other_cat, None, src_lost["color"]
            hn_campus, hn_bld, hn_lat, hn_lng = "C1", BUILDINGS[src_idx % len(BUILDINGS)][0], BUILDINGS[src_idx % len(BUILDINGS)][1], BUILDINGS[src_idx % len(BUILDINGS)][2]
            hn_ts = src_lost["event_timestamp"].replace("T10:", "T15:")
            img_noise, txt_noise = 0.30, 0.22
        elif scenario == 2:
            # Visually close, same category, IMPOSSIBLE timestamp (found 3 days BEFORE lost)
            hn_cat, hn_brand, hn_color = cat, None, src_lost["color"]
            hn_campus, hn_bld, hn_lat, hn_lng = "C1", BUILDINGS[src_idx % len(BUILDINGS)][0], BUILDINGS[src_idx % len(BUILDINGS)][1], BUILDINGS[src_idx % len(BUILDINGS)][2]
            hn_ts = "2026-11-28T09:00:00Z"
            img_noise, txt_noise = 0.24, 0.25
        elif scenario == 3:
            # Same item profile on DIFFERENT campus (C2)
            hn_cat, hn_brand, hn_color = cat, src_lost.get("brand"), src_lost["color"]
            hn_campus, hn_bld, hn_lat, hn_lng = "C2", "North Campus Annex", 12.9850, 77.6050
            hn_ts = src_lost["event_timestamp"].replace("T10:", "T13:")
            img_noise, txt_noise = 0.20, 0.22
        elif scenario == 4:
            # Same category, DIFFERENT color + distant building
            diff_color = COLORS[(src_idx + 3) % len(COLORS)]
            far_bld, far_lat, far_lng = BUILDINGS[(src_idx + 3) % len(BUILDINGS)]
            hn_cat, hn_brand, hn_color = cat, None, diff_color
            hn_campus, hn_bld, hn_lat, hn_lng = "C1", far_bld, far_lat, far_lng
            hn_ts = src_lost["event_timestamp"].replace("T10:", "T16:")
            img_noise, txt_noise = 0.35, 0.32
        else:
            # Noisy incomplete lookalike (no brand, distant building, missing color)
            far_bld, far_lat, far_lng = BUILDINGS[(src_idx + 2) % len(BUILDINGS)]
            hn_cat, hn_brand, hn_color = cat, None, None
            hn_campus, hn_bld, hn_lat, hn_lng = "C1", far_bld, far_lat, far_lng
            hn_ts = src_lost["event_timestamp"].replace("T10:", "T19:")
            img_noise, txt_noise = 0.26, 0.30

        hn_img = _norm_vec(seed_offset + 5000 + j, 32, noise_scale=img_noise, base=src_lost["image_embeddings"][0])
        hn_txt = _norm_vec(seed_offset + 6000 + j, 32, noise_scale=txt_noise, base=src_lost["text_embedding"])

        found_items.append({
            "id": hn_id,
            "campus_id": hn_campus,
            "category": hn_cat,
            "brand": hn_brand,
            "color": hn_color,
            "building": hn_bld,
            "latitude": hn_lat,
            "longitude": hn_lng,
            "event_timestamp": hn_ts,
            "image_embeddings": [hn_img],
            "text_embedding": hn_txt,
        })

    return lost_items, found_items, truth


def _score_mode(lost: dict[str, Any], found: dict[str, Any], mode: str) -> tuple[float, bool]:
    if mode == "image_only":
        v, _, _ = compute_cross_angle_visual_similarity(lost, found)
        s = v or 0.0
        return s, s >= 0.65
    if mode == "text_only":
        s = cosine_similarity(lost["text_embedding"], found["text_embedding"])
        return s, s >= 0.65
    if mode == "hybrid":
        v, _, _ = compute_cross_angle_visual_similarity(lost, found)
        t = cosine_similarity(lost["text_embedding"], found["text_embedding"])
        s = (0.60 * (v or 0.0)) + (0.40 * t)
        return s, s >= 0.62
    res = score_candidate_pair(lost, found)
    return res.overall_score, res.recommendation in ("investigate", "request_info")


def evaluate_split(lost_items: list[dict[str, Any]], found_items: list[dict[str, Any]], truth: dict[str, str], mode: str) -> dict[str, Any]:
    hits_at_3 = 0
    hits_at_5 = 0
    mrr_sum = 0.0
    ndcg5_sum = 0.0
    tp = fp = fn = tn = 0

    for lost in lost_items:
        scored = []
        for found in found_items:
            score, pred_pos = _score_mode(lost, found, mode)
            scored.append((found["id"], score, pred_pos))
        scored.sort(key=lambda x: x[1], reverse=True)

        expected_id = truth[lost["id"]]
        ranked_ids = [x[0] for x in scored]

        if expected_id in ranked_ids[:3]:
            hits_at_3 += 1
        if expected_id in ranked_ids[:5]:
            hits_at_5 += 1

        rank_pos = ranked_ids.index(expected_id) + 1
        mrr_sum += 1.0 / rank_pos
        if rank_pos <= 5:
            ndcg5_sum += 1.0 / math.log2(rank_pos + 1)

        for fid, _score, pred_pos in scored:
            actual_pos = fid == expected_id
            if pred_pos and actual_pos:
                tp += 1
            elif pred_pos and not actual_pos:
                fp += 1
            elif not pred_pos and actual_pos:
                fn += 1
            else:
                tn += 1

    n_q = len(lost_items)
    return {
        "precision_at_3": round(hits_at_3 / (n_q * 3), 4),
        "recall_at_3": round(hits_at_3 / n_q, 4),
        "precision_at_5": round(hits_at_5 / (n_q * 5), 4),
        "recall_at_5": round(hits_at_5 / n_q, 4),
        "mrr": round(mrr_sum / n_q, 4),
        "ndcg_at_5": round(ndcg5_sum / n_q, 4),
        "classification_precision": round(tp / max(tp + fp, 1), 4),
        "classification_recall": round(tp / max(tp + fn, 1), 4),
        "false_positive_rate": round(fp / max(fp + tn, 1), 4),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
    }


def evaluate_all_splits() -> dict[str, Any]:
    splits = {
        "development": generate_split("DEV", 1000, num_queries=12, num_hard_negatives=18),
        "validation": generate_split("VAL", 2000, num_queries=12, num_hard_negatives=18),
        "test": generate_split("TEST", 3000, num_queries=16, num_hard_negatives=24),
    }

    report: dict[str, Any] = {"splits": {}}
    for split_name, (lost, found, truth) in splits.items():
        modes = {}
        for mode in ("image_only", "text_only", "hybrid", "full_reranker"):
            modes[mode] = evaluate_split(lost, found, truth, mode)
        report["splits"][split_name] = {
            "lost_queries": len(lost),
            "found_candidates": len(found),
            "total_pairs": len(lost) * len(found),
            "strategies": modes,
        }

    # Convenience top-level summary from held-out test split full_reranker
    test_full = report["splits"]["test"]["strategies"]["full_reranker"]
    report["test_summary"] = {
        "total_pairs_evaluated": report["splits"]["test"]["total_pairs"],
        **test_full,
    }
    return report


def main() -> None:
    metrics = evaluate_all_splits()
    out_path = ROOT / "docs" / "matching-evaluation-results.json"
    out_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()

"""
Findly AI — Offline Matching Evaluation Runner
Measures Precision@3, Recall@3, Precision, Recall, and False-Positive Rate
using the multimodal scorer on the labelled evaluation suite.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "ai-engine"))

from app.matching.scorer import score_candidate_pair  # noqa: E402


def main() -> None:
    lost_items = [
        {
            "id": "L1", "campus_id": "C1", "category": "Backpack", "brand": "Herschel",
            "color": "Navy Blue", "building": "Central Library",
            "event_timestamp": "2026-12-07T09:00:00Z",
            "image_embedding": [0.82, 0.56, 0.10], "text_embedding": [0.90, 0.40, 0.15],
        },
        {
            "id": "L2", "campus_id": "C1", "category": "Electronics", "brand": "Apple",
            "color": "White", "building": "Science Hall",
            "event_timestamp": "2026-12-07T11:00:00Z",
            "image_embedding": [0.10, 0.95, 0.25], "text_embedding": [0.15, 0.92, 0.35],
        },
        {
            "id": "L3", "campus_id": "C1", "category": "Water Bottle", "brand": "Hydro Flask",
            "color": "Teal", "building": "Gymnasium",
            "event_timestamp": "2026-12-07T14:00:00Z",
            "image_embedding": [0.25, 0.20, 0.94], "text_embedding": [0.20, 0.25, 0.94],
        },
    ]

    found_items = [
        {
            "id": "F1", "campus_id": "C1", "category": "Backpack", "brand": "Herschel",
            "color": "Dark Blue", "building": "Central Library",
            "event_timestamp": "2026-12-07T12:30:00Z",
            "image_embedding": [0.80, 0.58, 0.12], "text_embedding": [0.89, 0.42, 0.16],
        },
        {
            "id": "F_DECOY", "campus_id": "C1", "category": "Backpack", "brand": "JanSport",
            "color": "Crimson Red", "building": "Cafeteria",
            "event_timestamp": "2026-12-01T10:00:00Z",
            "image_embedding": [-0.5, 0.2, 0.8], "text_embedding": [0.1, -0.4, 0.9],
        },
        {
            "id": "F2", "campus_id": "C1", "category": "Electronics", "brand": "Apple",
            "color": "White", "building": "Science Hall",
            "event_timestamp": "2026-12-07T13:00:00Z",
            "image_embedding": [0.12, 0.94, 0.28], "text_embedding": [0.16, 0.91, 0.36],
        },
        {
            "id": "F3", "campus_id": "C1", "category": "Water Bottle", "brand": "Hydro Flask",
            "color": "Teal", "building": "Gymnasium",
            "event_timestamp": "2026-12-07T15:30:00Z",
            "image_embedding": [0.24, 0.22, 0.94], "text_embedding": [0.22, 0.26, 0.94],
        },
    ]

    truth = {"L1": "F1", "L2": "F2", "L3": "F3"}
    hits_at_3, tp, fp, fn, tn = 0, 0, 0, 0, 0

    for lost in lost_items:
        scored = sorted(
            [score_candidate_pair(lost, found) for found in found_items],
            key=lambda s: s.overall_score,
            reverse=True,
        )
        top3 = [s.found_report_id for s in scored[:3]]
        if truth[lost["id"]] in top3:
            hits_at_3 += 1

        for s in scored:
            pred = s.recommendation in ("investigate", "request_info")
            actual = s.found_report_id == truth[lost["id"]]
            if pred and actual:
                tp += 1
            elif pred and not actual:
                fp += 1
            elif not pred and actual:
                fn += 1
            else:
                tn += 1

    print(f"Precision@3 (1 relevant/query): {hits_at_3 / (len(lost_items) * 3):.4f}")
    print(f"Recall@3:                       {hits_at_3 / len(lost_items):.4f}")
    print(f"Precision:                      {tp / max(tp + fp, 1):.4f}")
    print(f"Recall:                         {tp / max(tp + fn, 1):.4f}")
    print(f"False Positive Rate:            {fp / max(fp + tn, 1):.4f}")


if __name__ == "__main__":
    main()

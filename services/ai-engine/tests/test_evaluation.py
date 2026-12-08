from app.matching.scorer import score_candidate_pair


def test_matching_evaluation_dataset_metrics():
    """
    Evaluates matching precision, recall, and false-positive rate across a labelled
    dataset of true pairs and deliberately confusing decoys.
    """
    lost_items = [
        {
            "id": "L1",
            "campus_id": "C1",
            "category": "Backpack",
            "brand": "Herschel",
            "color": "Navy Blue",
            "building": "Central Library",
            "event_timestamp": "2026-12-07T09:00:00Z",
            "image_embedding": [0.82, 0.56, 0.10],
            "text_embedding": [0.90, 0.40, 0.15],
        },
        {
            "id": "L2",
            "campus_id": "C1",
            "category": "Electronics",
            "brand": "Apple",
            "color": "White",
            "building": "Science Hall",
            "event_timestamp": "2026-12-07T11:00:00Z",
            "image_embedding": [0.10, 0.95, 0.25],
            "text_embedding": [0.15, 0.92, 0.35],
        },
        {
            "id": "L3",
            "campus_id": "C1",
            "category": "Water Bottle",
            "brand": "Hydro Flask",
            "color": "Teal",
            "building": "Gymnasium",
            "event_timestamp": "2026-12-07T14:00:00Z",
            "image_embedding": [0.25, 0.20, 0.94],
            "text_embedding": [0.20, 0.25, 0.94],
        },
    ]

    found_items = [
        # True match for L1
        {
            "id": "F1",
            "campus_id": "C1",
            "category": "Backpack",
            "brand": "Herschel",
            "color": "Dark Blue",
            "building": "Central Library",
            "event_timestamp": "2026-12-07T12:30:00Z",
            "image_embedding": [0.80, 0.58, 0.12],
            "text_embedding": [0.89, 0.42, 0.16],
        },
        # Confusing decoy for L1 (same category, wrong brand/color/building)
        {
            "id": "F_DECOY_1",
            "campus_id": "C1",
            "category": "Backpack",
            "brand": "JanSport",
            "color": "Crimson Red",
            "building": "Cafeteria",
            "event_timestamp": "2026-12-01T10:00:00Z",
            "image_embedding": [-0.5, 0.2, 0.8],
            "text_embedding": [0.1, -0.4, 0.9],
        },
        # True match for L2
        {
            "id": "F2",
            "campus_id": "C1",
            "category": "Electronics",
            "brand": "Apple",
            "color": "White",
            "building": "Science Hall",
            "event_timestamp": "2026-12-07T13:00:00Z",
            "image_embedding": [0.12, 0.94, 0.28],
            "text_embedding": [0.16, 0.91, 0.36],
        },
        # True match for L3
        {
            "id": "F3",
            "campus_id": "C1",
            "category": "Water Bottle",
            "brand": "Hydro Flask",
            "color": "Teal",
            "building": "Gymnasium",
            "event_timestamp": "2026-12-07T15:30:00Z",
            "image_embedding": [0.24, 0.22, 0.94],
            "text_embedding": [0.22, 0.26, 0.94],
        },
    ]

    truth = {"L1": "F1", "L2": "F2", "L3": "F3"}

    hits_at_3 = 0
    tp = 0
    fp = 0
    fn = 0

    for lost in lost_items:
        scored = sorted(
            [score_candidate_pair(lost, found) for found in found_items],
            key=lambda s: s.overall_score,
            reverse=True,
        )
        top3_ids = [s.found_report_id for s in scored[:3]]
        expected_id = truth[lost["id"]]
        if expected_id in top3_ids:
            hits_at_3 += 1

        for s in scored:
            predicted_positive = s.recommendation in ("investigate", "request_info")
            is_true = s.found_report_id == expected_id
            if predicted_positive and is_true:
                tp += 1
            elif predicted_positive and not is_true:
                fp += 1
            elif not predicted_positive and is_true:
                fn += 1

    recall_at_3 = hits_at_3 / len(lost_items)
    precision = tp / max(tp + fp, 1)
    recall = tp / max(tp + fn, 1)

    assert recall_at_3 == 1.0
    assert precision == 1.0
    assert recall == 1.0

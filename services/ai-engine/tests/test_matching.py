import numpy as np
from app.embeddings.text_embedder import cosine_similarity
from app.matching.scorer import haversine_meters, score_candidate_pair


def test_cosine_similarity_bounds():
    assert cosine_similarity([1.0, 0.0], [1.0, 0.0]) > 0.99
    assert cosine_similarity([1.0, 0.0], [0.0, 1.0]) == 0.0
    assert cosine_similarity([], []) == 0.0


def test_haversine_distance():
    # ~0m for same point
    assert haversine_meters(12.9716, 77.5946, 12.9716, 77.5946) < 1.0
    # ~111m per 0.001 degree latitude
    d = haversine_meters(12.9716, 77.5946, 12.9726, 77.5946)
    assert 100 < d < 125


def test_high_confidence_backpack_match():
    lost = {
        "id": "lost-1",
        "campus_id": "campus-1",
        "category": "Backpack",
        "brand": "Herschel",
        "color": "Navy Blue",
        "building": "Central Library",
        "latitude": 12.9716,
        "longitude": 77.5946,
        "event_timestamp": "2026-12-07T10:00:00Z",
        "image_embedding": [0.8, 0.6, 0.0],
        "text_embedding": [0.9, 0.4, 0.1],
    }
    found = {
        "id": "found-1",
        "campus_id": "campus-1",
        "category": "Backpack",
        "brand": "Herschel",
        "color": "Dark Blue",
        "building": "Central Library",
        "latitude": 12.9718,
        "longitude": 77.5947,
        "event_timestamp": "2026-12-07T13:00:00Z",
        "image_embedding": [0.79, 0.61, 0.02],
        "text_embedding": [0.88, 0.45, 0.12],
    }
    res = score_candidate_pair(lost, found)
    assert res.overall_score >= 0.80
    assert res.recommendation == "investigate"
    assert res.visual_score is not None and res.visual_score > 0.95
    assert len(res.positive_evidence) >= 3
    assert len(res.contradictory_evidence) == 0


def test_incompatible_category_rejected():
    lost = {
        "id": "lost-2",
        "campus_id": "campus-1",
        "category": "Wallet / ID",
        "brand": "Coach",
        "color": "Brown",
        "building": "Central Library",
    }
    found = {
        "id": "found-2",
        "campus_id": "campus-1",
        "category": "Backpack",
        "brand": "Nike",
        "color": "Black",
        "building": "Sports Complex",
    }
    res = score_candidate_pair(lost, found)
    assert res.recommendation == "reject"
    assert res.overall_score <= 0.25
    assert len(res.contradictory_evidence) >= 1


def test_missing_signals_recorded_not_treated_as_zero():
    lost = {
        "id": "lost-3",
        "campus_id": "campus-1",
        "category": "Electronics",
        "brand": "Apple",
        "color": "Silver",
        "building": "Engineering Block",
    }
    found = {
        "id": "found-3",
        "campus_id": "campus-1",
        "category": "Electronics",
        "brand": "Apple",
        "color": "Silver",
        "building": "Engineering Block",
    }
    res = score_candidate_pair(lost, found)
    assert res.visual_score is None
    assert len(res.missing_signals) >= 1
    assert res.overall_score >= 0.70

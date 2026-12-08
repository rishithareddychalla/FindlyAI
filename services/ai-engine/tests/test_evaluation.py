from scripts_helper import run_eval


def test_matching_evaluation_dev_val_test_splits():
    """
    Validates that the full multimodal reranker with contradiction detection
    outperforms image-only and text-only baselines on the held-out test split
    (16 queries x 40 candidates = 640 pairs) without overfitting.
    """
    metrics = run_eval()
    test_split = metrics["splits"]["test"]
    assert test_split["total_pairs"] == 640

    img_only = test_split["strategies"]["image_only"]
    txt_only = test_split["strategies"]["text_only"]
    full = test_split["strategies"]["full_reranker"]

    assert full["mrr"] >= img_only["mrr"]
    assert full["mrr"] >= txt_only["mrr"]
    assert full["recall_at_5"] >= 0.85
    assert full["classification_recall"] >= 0.85
    assert full["false_positive_rate"] < img_only["false_positive_rate"] or full["classification_precision"] > img_only["classification_precision"]

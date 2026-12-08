from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

from app.config.settings import get_settings
from app.embeddings.text_embedder import cosine_similarity
from app.models.schemas import MatchScoreBreakdown


@dataclass(frozen=True)
class MatchWeights:
    visual: float = 0.40
    description: float = 0.25
    location: float = 0.20
    time: float = 0.15


@dataclass(frozen=True)
class MatchThresholds:
    high_confidence: float = 0.72
    medium_confidence: float = 0.50
    reject_below: float = 0.30


def get_configured_weights() -> MatchWeights:
    s = get_settings()
    return MatchWeights(
        visual=s.match_weight_visual,
        description=s.match_weight_description,
        location=s.match_weight_location,
        time=s.match_weight_time,
    )


def get_configured_thresholds() -> MatchThresholds:
    s = get_settings()
    return MatchThresholds(
        high_confidence=s.match_threshold_high,
        medium_confidence=s.match_threshold_medium,
        reject_below=s.match_threshold_reject,
    )


DEFAULT_WEIGHTS = MatchWeights()
DEFAULT_THRESHOLDS = MatchThresholds()

# Coarse category groups: distinct non-empty categories from different groups are incompatible
CATEGORY_GROUPS: list[set[str]] = [
    {"backpack", "bag", "luggage", "satchel", "tote", "duffel"},
    {"electronics", "phone", "laptop", "tablet", "headphones", "earbuds", "charger"},
    {"wallet / id", "wallet", "id card", "cardholder", "purse"},
    {"keys", "keychain"},
    {"water bottle", "bottle", "tumbler", "flask"},
    {"clothing", "jacket", "hoodie", "coat", "hat", "cap", "scarf"},
    {"books / notes", "book", "notebook", "textbook", "binder"},
    {"accessories", "watch", "glasses", "sunglasses", "jewelry"},
]

COLOR_FAMILIES: list[set[str]] = [
    {"blue", "navy", "dark blue", "cobalt", "indigo", "royal blue", "light blue"},
    {"black", "charcoal", "obsidian", "dark gray", "dark grey"},
    {"gray", "grey", "silver", "slate", "space gray"},
    {"red", "crimson", "maroon", "burgundy", "scarlet"},
    {"green", "olive", "forest", "emerald", "mint", "teal"},
    {"white", "ivory", "cream", "off-white"},
    {"brown", "tan", "khaki", "beige", "camel"},
    {"yellow", "gold", "amber", "orange"},
    {"purple", "violet", "lavender", "pink", "magenta"},
]


def _category_group_index(cat: str) -> Optional[int]:
    c = cat.strip().lower()
    for idx, grp in enumerate(CATEGORY_GROUPS):
        if c in grp:
            return idx
    return None


def _color_family_index(color: str) -> Optional[int]:
    c = color.strip().lower()
    for idx, fam in enumerate(COLOR_FAMILIES):
        if c in fam or any(tok in fam for tok in c.replace("/", " ").split()):
            return idx
    return None


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def parse_timestamp(val: Any) -> Optional[datetime]:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val, str) and val.strip():
        try:
            dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def compute_cross_angle_visual_similarity(
    lost: dict[str, Any],
    found: dict[str, Any],
) -> tuple[Optional[float], list[str], list[str]]:
    """
    Computes pairwise cosine similarity across all uploaded images/angles of both items.
    Uses max cross-angle similarity with a slight multi-angle consensus boost when >=2 pairs align.
    """
    l_model = lost.get("image_embedding_model")
    f_model = found.get("image_embedding_model")
    if l_model and f_model and l_model != f_model:
        return (
            None,
            [],
            [f"Incompatible image embedding models ({l_model} vs {f_model}); skipped cross-model visual similarity."],
        )

    l_vecs: list[list[float]] = list(lost.get("image_embeddings") or [])
    if not l_vecs and lost.get("image_embedding"):
        l_vecs = [lost["image_embedding"]]

    f_vecs: list[list[float]] = list(found.get("image_embeddings") or [])
    if not f_vecs and found.get("image_embedding"):
        f_vecs = [found["image_embedding"]]

    if not l_vecs or not f_vecs:
        return None, [], []

    sims: list[float] = []
    for lv in l_vecs:
        for fv in f_vecs:
            sims.append(cosine_similarity(lv, fv))

    sims.sort(reverse=True)
    max_sim = sims[0]
    if len(sims) > 1:
        # Cross-angle consensus: 80% best angle pair + 20% second-best pair
        visual_score = min(1.0, (0.80 * max_sim) + (0.20 * sims[1]))
    else:
        visual_score = max_sim

    positive: list[str] = []
    contradictory: list[str] = []
    angle_note = f" across {len(l_vecs)}x{len(f_vecs)} image angle pairs" if len(sims) > 1 else ""
    if visual_score >= 0.78:
        positive.append(f"High OpenCLIP visual similarity ({visual_score:.0%}{angle_note}).")
    elif visual_score < 0.45:
        contradictory.append(f"Low OpenCLIP visual similarity ({visual_score:.0%}{angle_note}).")

    return visual_score, positive, contradictory


def compute_location_score(
    lost: dict[str, Any],
    found: dict[str, Any],
) -> tuple[Optional[float], list[str], list[str], list[str]]:
    positive: list[str] = []
    contradictory: list[str] = []
    missing: list[str] = []

    l_campus, f_campus = lost.get("campus_id"), found.get("campus_id")
    if l_campus and f_campus and l_campus != f_campus:
        contradictory.append("Items reported on different campuses.")
        return 0.15, positive, contradictory, missing

    l_lat, l_lng = lost.get("latitude"), lost.get("longitude")
    f_lat, f_lng = found.get("latitude"), found.get("longitude")
    l_bld = (lost.get("building") or "").strip().lower()
    f_bld = (found.get("building") or "").strip().lower()

    if isinstance(l_lat, (int, float)) and isinstance(l_lng, (int, float)) and isinstance(f_lat, (int, float)) and isinstance(f_lng, (int, float)):
        dist = haversine_meters(float(l_lat), float(l_lng), float(f_lat), float(f_lng))
        if dist <= 100:
            positive.append(f"Reported within {int(dist)}m of each other.")
            return 0.96, positive, contradictory, missing
        if dist <= 350:
            positive.append(f"Reported within walking distance ({int(dist)}m).")
            return 0.80, positive, contradictory, missing
        if dist <= 1000:
            return 0.55, positive, contradictory, missing
        contradictory.append(f"Reported {int(dist)}m apart on campus.")
        return 0.25, positive, contradictory, missing

    if l_bld and f_bld:
        if l_bld == f_bld or l_bld in f_bld or f_bld in l_bld:
            positive.append(f"Both reports reference building '{lost.get('building')}'.")
            return 0.92, positive, contradictory, missing
        contradictory.append(f"Different buildings reported ('{lost.get('building')}' vs '{found.get('building')}').")
        return 0.40, positive, contradictory, missing

    if l_campus and f_campus and l_campus == f_campus:
        missing.append("Building/GPS coordinates unavailable; matched at campus level only.")
        return 0.65, positive, contradictory, missing

    missing.append("Location coordinates and building metadata unavailable.")
    return None, positive, contradictory, missing


def compute_time_score(
    lost: dict[str, Any],
    found: dict[str, Any],
    half_life_hours: float = 168.0,
) -> tuple[Optional[float], list[str], list[str], list[str]]:
    positive: list[str] = []
    contradictory: list[str] = []
    missing: list[str] = []

    t_lost = parse_timestamp(lost.get("event_timestamp"))
    t_found = parse_timestamp(found.get("event_timestamp"))

    if not t_lost or not t_found:
        missing.append("One or both reports lack an exact event timestamp.")
        return None, positive, contradictory, missing

    delta_hours = (t_found - t_lost).total_seconds() / 3600.0
    if delta_hours < -24.0:
        contradictory.append(
            f"Found timestamp precedes lost timestamp by {abs(delta_hours):.1f} hours."
        )
        return 0.05, positive, contradictory, missing

    abs_hours = abs(delta_hours)
    score = math.exp(-abs_hours / max(half_life_hours, 1.0))
    if delta_hours >= 0 and abs_hours <= 48:
        positive.append(f"Found {abs_hours:.1f} hours after item was last seen.")
    elif delta_hours >= -24 and delta_hours < 0:
        positive.append("Timestamps are within the same 24-hour reporting window.")
    return max(0.0, min(1.0, score)), positive, contradictory, missing


def compute_attribute_compatibility(
    lost: dict[str, Any],
    found: dict[str, Any],
) -> tuple[float, bool, list[str], list[str]]:
    positive: list[str] = []
    contradictory: list[str] = []
    hard_reject = False

    l_cat = (lost.get("category") or "").strip().lower()
    f_cat = (found.get("category") or "").strip().lower()
    if l_cat and f_cat:
        if l_cat == f_cat:
            positive.append(f"Category match: {lost.get('category')}.")
            cat_score = 1.0
        else:
            g_l = _category_group_index(l_cat)
            g_f = _category_group_index(f_cat)
            if g_l is not None and g_l == g_f:
                positive.append(f"Compatible category group ({lost.get('category')} / {found.get('category')}).")
                cat_score = 0.85
            elif l_cat != "other" and f_cat != "other":
                hard_reject = True
                cat_score = 0.10
                contradictory.append(f"Incompatible categories: {lost.get('category')} vs {found.get('category')}.")
            else:
                cat_score = 0.55
    else:
        cat_score = 0.5

    l_brand = (lost.get("brand") or "").strip().lower()
    f_brand = (found.get("brand") or "").strip().lower()
    brand_score = 0.65
    if l_brand and f_brand:
        if l_brand == f_brand or l_brand in f_brand or f_brand in l_brand:
            brand_score = 1.0
            positive.append(f"Exact brand match: {lost.get('brand')}.")
        else:
            brand_score = 0.05
            hard_reject = True
            contradictory.append(f"Conflicting brands: {lost.get('brand')} vs {found.get('brand')}.")

    l_color = (lost.get("color") or "").strip().lower()
    f_color = (found.get("color") or "").strip().lower()
    color_score = 0.65
    if l_color and f_color:
        l_fam = _color_family_index(l_color)
        f_fam = _color_family_index(f_color)
        l_tokens = set(l_color.replace("/", " ").split())
        f_tokens = set(f_color.replace("/", " ").split())
        if l_color == f_color or (l_tokens & f_tokens) or (l_fam is not None and l_fam == f_fam):
            color_score = 0.95
            positive.append(f"Compatible color profile ({lost.get('color')} / {found.get('color')}).")
        else:
            color_score = 0.10
            contradictory.append(f"Color mismatch: {lost.get('color')} vs {found.get('color')}.")

    l_model = (lost.get("model") or "").strip().lower()
    f_model = (found.get("model") or "").strip().lower()
    if l_model and f_model:
        if l_model == f_model or l_model in f_model or f_model in l_model:
            positive.append(f"Model match: {lost.get('model')}.")
        else:
            contradictory.append(f"Model mismatch: {lost.get('model')} vs {found.get('model')}.")

    attr_score = (cat_score * 0.45) + (brand_score * 0.30) + (color_score * 0.25)
    return attr_score, hard_reject, positive, contradictory


def score_candidate_pair(
    lost: dict[str, Any],
    found: dict[str, Any],
    weights: Optional[MatchWeights] = None,
    thresholds: Optional[MatchThresholds] = None,
) -> MatchScoreBreakdown:
    weights = weights or get_configured_weights()
    thresholds = thresholds or get_configured_thresholds()

    positive: list[str] = []
    contradictory: list[str] = []
    missing_signals: list[str] = []

    # 1. Cross-angle OpenCLIP visual similarity
    visual_score, vis_pos, vis_contra = compute_cross_angle_visual_similarity(lost, found)
    positive.extend(vis_pos)
    contradictory.extend(vis_contra)
    if visual_score is None:
        if any("Incompatible image embedding models" in c for c in vis_contra):
            missing_signals.append("Image embedding model mismatch; falling back to metadata and text signals.")
        else:
            missing_signals.append("OpenCLIP image embedding unavailable for one or both items.")

    # 2. Text/semantic similarity + attribute contradiction check
    attr_score, hard_reject, attr_pos, attr_contra = compute_attribute_compatibility(lost, found)
    positive.extend(attr_pos)
    contradictory.extend(attr_contra)

    description_score: Optional[float] = None
    l_txt_emb = lost.get("text_embedding")
    f_txt_emb = found.get("text_embedding")
    l_txt_model = lost.get("text_embedding_model")
    f_txt_model = found.get("text_embedding_model")
    if l_txt_emb and f_txt_emb and l_txt_model and f_txt_model and l_txt_model != f_txt_model:
        missing_signals.append(
            f"Incompatible text embedding models ({l_txt_model} vs {f_txt_model}); skipped cross-space cosine similarity."
        )
        description_score = attr_score
    elif l_txt_emb and f_txt_emb:
        txt_sim = cosine_similarity(l_txt_emb, f_txt_emb)
        description_score = (txt_sim * 0.65) + (attr_score * 0.35)
        if txt_sim >= 0.70:
            positive.append(f"Strong semantic description alignment ({txt_sim:.0%}).")
        elif txt_sim < 0.35:
            contradictory.append(f"Weak semantic text alignment ({txt_sim:.0%}).")
    else:
        missing_signals.append("Text embedding unavailable; falling back to structured attributes.")
        description_score = attr_score

    # 3. Location compatibility
    location_score, loc_pos, loc_contra, loc_missing = compute_location_score(lost, found)
    positive.extend(loc_pos)
    contradictory.extend(loc_contra)
    missing_signals.extend(loc_missing)

    # 4. Time compatibility
    time_score, time_pos, time_contra, time_missing = compute_time_score(lost, found)
    positive.extend(time_pos)
    contradictory.extend(time_contra)
    missing_signals.extend(time_missing)

    # Re-normalize weights across available signals only
    available: list[tuple[float, float]] = []
    if visual_score is not None:
        available.append((weights.visual, visual_score))
    if description_score is not None:
        available.append((weights.description, description_score))
    if location_score is not None:
        available.append((weights.location, location_score))
    if time_score is not None:
        available.append((weights.time, time_score))

    if available:
        total_w = sum(w for w, _ in available)
        overall_score = sum((w / total_w) * s for w, s in available)
    else:
        overall_score = attr_score

    # Penalize multi-contradiction candidates (color + building mismatch) even if categories match
    if len(contradictory) >= 2 and not hard_reject:
        overall_score *= 0.72

    if hard_reject:
        overall_score = min(overall_score, 0.25)

    overall_score = round(max(0.0, min(1.0, overall_score)), 4)

    if hard_reject or overall_score < thresholds.reject_below:
        recommendation = "reject"
    elif overall_score >= thresholds.high_confidence:
        recommendation = "investigate"
    elif overall_score >= thresholds.medium_confidence:
        recommendation = "request_info"
    else:
        recommendation = "low_confidence"

    explanation_parts = []
    if positive:
        explanation_parts.append("Supporting evidence: " + " ".join(positive))
    if contradictory:
        explanation_parts.append("Contradictions: " + " ".join(contradictory))
    if missing_signals:
        explanation_parts.append("Unavailable signals: " + " ".join(missing_signals))

    return MatchScoreBreakdown(
        lost_report_id=str(lost["id"]),
        found_report_id=str(found["id"]),
        overall_score=overall_score,
        visual_score=round(visual_score, 4) if visual_score is not None else None,
        description_score=round(description_score, 4) if description_score is not None else None,
        location_score=round(location_score, 4) if location_score is not None else None,
        time_score=round(time_score, 4) if time_score is not None else None,
        attribute_score=round(attr_score, 4),
        missing_signals=missing_signals,
        positive_evidence=positive,
        contradictory_evidence=contradictory,
        recommendation=recommendation,
        explanation=" ".join(explanation_parts) or "Evaluated available multimodal attributes.",
    )

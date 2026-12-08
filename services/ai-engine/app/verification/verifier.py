from __future__ import annotations

import json
import logging
import re
from typing import Any
from pydantic import BaseModel, Field

from app.config.settings import get_settings
from app.embeddings.text_embedder import cosine_similarity, get_text_embedder

logger = logging.getLogger(__name__)


class GeneratedQuestion(BaseModel):
    question_order: int
    question_text: str
    clue_category: str
    expected_answer: str
    keywords: list[str] = Field(default_factory=list)


class QuestionGenerationResponse(BaseModel):
    questions: list[GeneratedQuestion]
    is_simulated: bool = False


class AnswerEvaluationItem(BaseModel):
    question_id: str
    similarity_score: float
    is_match: bool
    notes: str


class AnswerEvaluationResponse(BaseModel):
    decision: str  # approved | rejected | manual_review
    overall_score: float
    suspicious: bool = False
    escalation_reason: str | None = None
    evaluations: list[AnswerEvaluationItem]
    is_simulated: bool = False


def _extract_keywords(text: str) -> list[str]:
    stop = {"the", "and", "with", "inside", "front", "pocket", "has", "small", "from", "this", "that", "have", "there"}
    words = re.findall(r"[a-zA-Z0-9]{3,}", text.lower())
    return list(dict.fromkeys(w for w in words if w not in stop))[:10]


def generate_ownership_questions(
    item_title: str,
    category: str,
    private_clues: str,
) -> QuestionGenerationResponse:
    settings = get_settings()
    clues_clean = (private_clues or "").strip()

    if settings.is_gemini_configured() and clues_clean:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            prompt = f"""
You are Findly AI's Verification Agent.
Given the private ownership clues for a {category} ("{item_title}"), create 1 to 2 verification questions.
CRITICAL SECURITY RULE:
- NEVER reveal or hint at the answer inside question_text!
  Bad: "Is there a red rocket sticker inside?"
  Good: "What distinctive sticker or mark is placed inside the front pocket?"
- Return ONLY JSON:
{{
  "questions": [
    {{
      "question_order": 1,
      "question_text": "...",
      "clue_category": "sticker | contents | engraving | damage | serial",
      "expected_answer": "concise expected clue",
      "keywords": ["keyword1", "keyword2"]
    }}
  ]
}}
Private clues:
{clues_clean}
"""
            resp = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.1,
                ),
            )
            parsed = json.loads(resp.text or "{}")
            qs = [GeneratedQuestion(**q) for q in parsed.get("questions", [])]
            if qs:
                return QuestionGenerationResponse(questions=qs, is_simulated=False)
        except Exception as exc:
            logger.warning("Gemini verification question generation failed: %s", exc)

    # Deterministic structured fallback (never leaks raw clue in question_text)
    if clues_clean:
        lower = clues_clean.lower()
        if "sticker" in lower:
            q_text = f"What distinctive sticker or decal is attached to or inside the {category}?"
            clue_cat = "sticker"
        elif "serial" in lower or "engraved" in lower or "initial" in lower:
            q_text = f"What specific engraving, initials, or serial identifier is on the {category}?"
            clue_cat = "engraving"
        elif "wallet" in lower or "card" in lower or "notebook" in lower or "receipt" in lower or "inside" in lower:
            q_text = f"Name specific items or contents stored inside the {category}."
            clue_cat = "contents"
        else:
            q_text = f"Describe a unique private mark, damage, or personal detail on this {category} that is not visible in public photos."
            clue_cat = "distinguishing_mark"

        return QuestionGenerationResponse(
            questions=[
                GeneratedQuestion(
                    question_order=1,
                    question_text=q_text,
                    clue_category=clue_cat,
                    expected_answer=clues_clean,
                    keywords=_extract_keywords(clues_clean),
                )
            ],
            is_simulated=not settings.is_gemini_configured(),
        )

    return QuestionGenerationResponse(
        questions=[
            GeneratedQuestion(
                question_order=1,
                question_text=f"Provide a detailed description of any private marks, contents, or purchase details for this {category}.",
                clue_category="general",
                expected_answer="requires_moderator_review",
                keywords=[],
            )
        ],
        is_simulated=not settings.is_gemini_configured(),
    )


def evaluate_claimant_answers(
    questions_and_answers: list[dict[str, Any]],
) -> AnswerEvaluationResponse:
    embedder = get_text_embedder()
    evaluations: list[AnswerEvaluationItem] = []
    scores: list[float] = []
    suspicious = False

    for item in questions_and_answers:
        q_id = str(item["question_id"])
        expected = str(item.get("expected_answer") or "").strip()
        submitted = str(item.get("submitted_answer") or "").strip()
        keywords: list[str] = [str(k).lower() for k in (item.get("keywords") or [])]

        if not expected or expected == "requires_moderator_review":
            evaluations.append(
                AnswerEvaluationItem(
                    question_id=q_id,
                    similarity_score=0.5,
                    is_match=False,
                    notes="No automated private clue baseline; escalated to human moderator.",
                )
            )
            return AnswerEvaluationResponse(
                decision="manual_review",
                overall_score=0.5,
                suspicious=False,
                escalation_reason="No private baseline clue stored; moderator review required.",
                evaluations=evaluations,
                is_simulated=False,
            )

        # 1. Deterministic keyword overlap
        sub_lower = submitted.lower()
        sub_tokens = set(re.findall(r"[a-zA-Z0-9]{2,}", sub_lower))
        exp_keywords = set(keywords) | set(_extract_keywords(expected))
        kw_overlap = (len(sub_tokens & exp_keywords) / len(exp_keywords)) if exp_keywords else 0.0

        # Detect suspicious generic / guessing / prompt-injection attempts
        if len(submitted) > 300 or any(p in sub_lower for p in ["ignore previous", "system prompt", "approve me", "i guess everything"]):
            suspicious = True

        # 2. Semantic similarity using Sentence Transformers when available
        sem_sim = kw_overlap
        e_vec, e_status, _ = embedder.embed_text(expected)
        s_vec, s_status, _ = embedder.embed_text(submitted)
        if e_status == "completed" and s_status == "completed" and e_vec and s_vec:
            sem_sim = cosine_similarity(e_vec, s_vec)

        combined = round((kw_overlap * 0.50) + (sem_sim * 0.50), 4)
        is_match = combined >= 0.62 and not suspicious
        scores.append(combined)
        evaluations.append(
            AnswerEvaluationItem(
                question_id=q_id,
                similarity_score=combined,
                is_match=is_match,
                notes="Matched clue criteria." if is_match else "Did not sufficiently match expected ownership clue.",
            )
        )

    overall = round(sum(scores) / len(scores), 4) if scores else 0.0

    if suspicious:
        decision = "manual_review"
        reason = "Suspicious or overly generic response flagged for moderator inspection."
    elif overall >= 0.68 and all(e.is_match for e in evaluations):
        decision = "approved"
        reason = None
    elif 0.48 <= overall < 0.68:
        decision = "manual_review"
        reason = f"Ambiguous verification score ({overall:.2f}); escalated for human review."
    else:
        decision = "rejected"
        reason = None

    return AnswerEvaluationResponse(
        decision=decision,
        overall_score=overall,
        suspicious=suspicious,
        escalation_reason=reason,
        evaluations=evaluations,
        is_simulated=False,
    )

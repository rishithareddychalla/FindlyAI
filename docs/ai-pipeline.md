# Findly AI — Multi-Agent AI Pipeline

## LangGraph Workflow Graph

```mermaid
flowchart TD
  Start([New Report Event]) --> SupReceive[Supervisor Agent: Initialize & Check Idempotency]
  SupReceive --> Vision[Vision Intelligence Agent: Gemini Vision + OpenCLIP + Text Embedder]
  Vision -->|Transient Failure & retry <= 2| Vision
  Vision -->|Embeddings Ready| Match[Semantic Matching Agent: pgvector + Multimodal Scorer]
  Match --> SupEval[Supervisor Agent: Evaluate Confidence Thresholds]
  SupEval -->|overall_score < 0.50| Finalize([Finalize & Wait for More Data])
  SupEval -->|overall_score >= 0.50| Verif[Verification Agent: Prepare Challenge Policy]
  Verif --> Notif[Notification Agent: Dispatch Safe Alerts]
  Notif --> Recov[Recovery Coordination Agent: Ready Handover Policy]
  Recov --> Finalize
```

## Agent Specifications

1. **Supervisor Agent**: Creates idempotent `agent_runs` checkpoints (`idempotency_key`), routes state transitions, handles bounded retries (`max_retries = 2`), and decides escalation vs waiting.
2. **Vision Intelligence Agent**: Validates image downloads, calls Gemini Vision for structured JSON (`category`, `object_name`, `colors`, `brand`, `model`, `visible_features`, `shape`, `material`, `confidence`), generates normalized 512-dim OpenCLIP embeddings when available, and builds 384-dim Sentence Transformer embeddings.
3. **Semantic Matching Agent**: Evaluates candidate opposite-type items within the same `institution_id` using configurable weights:
   - `0.40 * Visual` + `0.25 * Semantic Description` + `0.20 * Campus Location` + `0.15 * Temporal Decay`
   - Automatically re-normalizes weights when a signal (such as an image embedding or GPS pin) is missing, explicitly recording `missing_signals`.
   - Rejects impossible pairs (incompatible categories or conflicting brands).
4. **Verification Agent**: Generates clue-based questions without leaking answers in `question_text`, evaluates claimant responses using keyword overlap + Sentence Transformer similarity, flags prompt injection/guessing, enforces `max_attempts = 3`, and escalates ambiguous scores (`0.48 - 0.68`) to `manual_review`.
5. **Notification Agent**: Dispatches deduplicated (`dedupe_key`) in-app and optional email alerts without exposing private clues.
6. **Recovery Coordination Agent**: Manages handover proposals, staffed campus handover spot suggestions, dual confirmation, rescheduling, and completion closure.

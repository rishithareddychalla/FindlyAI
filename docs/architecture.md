# Findly AI — System Architecture

## Three-Layer Design

```mermaid
flowchart TB
  User[Campus Student / Finder / Moderator / Admin] --> Web[React + Vite + Tailwind + Leaflet]
  Web -->|HTTPS + Supabase JWT| API[Node.js + Express + TypeScript API]
  Web -->|Auth & Realtime Subscriptions| SupaAuth[Supabase Auth & Realtime]
  API -->|Service Role / RLS + Encrypted Clues| Postgres[(Supabase PostgreSQL + pgvector)]
  API -->|Signed Uploads| Storage[Supabase Storage item-images]
  API -->|x-ai-secret Authenticated REST| AI[Python FastAPI + LangGraph Engine]
  AI -->|Vision & Reasoning| Gemini[Google Gemini Vision API]
  AI -->|512-d Vectors| OpenCLIP[OpenCLIP ViT-B-32]
  AI -->|384-d Vectors| ST[Sentence Transformers]
  AI -->|Vector Persistence & Search| Postgres
  API -->|Optional Email Alerts| Resend[Resend Email API]
```

## Responsibility Boundaries

- **Node.js API (`apps/api`)**: Owns authentication verification, institution-level RBAC, AES-256-GCM encryption/decryption of private ownership clues, secure image upload validation, verification attempt enforcement, recovery state machine, audit logging, and notifications.
- **Python AI Engine (`services/ai-engine`)**: Owns multimodal vision attribute extraction, OpenCLIP image embeddings, Sentence Transformer text embeddings, spatio-temporal + vector match scoring, verification question generation/evaluation, and LangGraph state orchestration.
- **Supabase PostgreSQL**: Owns persistent state across 22 tables, HNSW pgvector similarity indexes, Row-Level Security (RLS) policies, column-level privilege revocation on private clues, and Realtime broadcasts.

## Privacy & Security Boundaries

1. `items.private_clues_encrypted` and `verification_questions.expected_answer_encrypted` have column-level `SELECT` revoked from `anon` and `authenticated` roles in PostgreSQL.
2. Public discovery endpoints never select or transmit private clues.
3. Location coordinates can be coarsened (`hide_exact_location = true`) for sensitive items.
4. Administrators are blocked server-side (`SELF_REVIEW_FORBIDDEN`) from approving their own verification sessions.

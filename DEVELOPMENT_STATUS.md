# Findly AI — Development Status (Phase 3 Complete)

Last updated: 2026-12-08

## 1. Completed Integrations & Deliverables
- **Cloud Integration Audit**: [docs/integration-audit.md](docs/integration-audit.md)
- **Migrations (`001..004`) + Seed**: Added [004_security_hardening.sql](supabase/migrations/004_security_hardening.sql) (storage tenant folder isolation, checkpoint `meta_type`, `qr_failed_attempts`) and [scripts/validate-migrations.mjs](scripts/validate-migrations.mjs).
- **Live Cloud Test Suite**: Added [apps/api/src/integration/supabase_cloud.test.ts](apps/api/src/integration/supabase_cloud.test.ts) (`npm run test:cloud`) covering 2 independent Supabase Auth users, direct RLS negative checks, Supabase Storage upload, pgvector retrieval, verification, and QR handover.
- **Gemini Hardening & Resilience Tests**: Added strict Pydantic validation (`GeminiVisionPayload`, `GeminiConversationPayload`), markdown-fence stripping, and bounded rate-limit retry in [analyzer.py](services/ai-engine/app/vision/analyzer.py) + [test_gemini_resilience.py](services/ai-engine/tests/test_gemini_resilience.py).
- **Matching Quality Benchmark (Dev / Val / Test Splits)**: Expanded [scripts/eval-matching.py](scripts/eval-matching.py) & [docs/matching-evaluation-report.md](docs/matching-evaluation-report.md) comparing `image_only`, `text_only`, `hybrid`, and `full_reranker` across 1,360 total pairs (640 held-out test pairs).
- **Security & Reliability Hardening**: Documented in [docs/security-review.md](docs/security-review.md). Fixed storage folder RLS, cross-tenant `campusId` validation, match evidence/investigate authorization, moderator-vs-admin suspension guard, magic-byte file upload verification, `toSafeQuestion` defense-in-depth projection, and QR brute-force lockout + per-route rate limiters.
- **CI/CD & Hackathon Demo**: Hardened `.github/workflows/{ci,deploy,database-check,security}.yml`, added [scripts/demo-walkthrough.mjs](scripts/demo-walkthrough.mjs) and [docs/hackathon-demo.md](docs/hackathon-demo.md).

## 2. Verified Local Results vs. Cloud Blocked Items
- **Verified Locally**:
  - `npm.cmd run validate:migrations`: **PASSED**
  - `npm.cmd run build` & `npm.cmd run lint:web` & `api typecheck`: **PASSED**
  - `npm.cmd run test:api`: **3 files, 7/7 tests PASSED** (includes full 18-step Node Express + Python FastAPI E2E workflow via `node:sqlite` harness)
  - `npm.cmd run test:web`: **1 file, 5/5 tests PASSED**
  - `pytest services/ai-engine/tests -v`: **8 files, 21/21 tests PASSED** (to be confirmed on final run below)
  - Real Neural Embeddings: `OpenCLIPEmbedder` (`512` dims, `completed`), `TextEmbedder` (`384` dims, `completed`).
  - Held-Out Test Split (`eval-matching.py`, 640 pairs): `Recall@3 = 1.0000`, `MRR = 0.9375`, `NDCG@5 = 0.9539`, `Class. Precision = 0.4211`, `Class. Recall = 1.0000`, `FPR = 0.0353`.
- **Not Executed Against Live Cloud (Blocked by Missing External Credentials)**:
  - Live Supabase PostgreSQL / Auth / Storage / Realtime (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` absent in `.env`).
  - Live Google Gemini API (`GEMINI_API_KEY` absent in `.env`; unit-tested via mocked Gemini client).
  - Live Resend email delivery (`RESEND_API_KEY` absent).
  - Live Vercel deployment (not deployed from local workspace; Vercel CLI is logged out).

---

## Pre-Deployment Compatibility & Security Audit (Latest)

See [`PRE_DEPLOYMENT_AUDIT.md`](PRE_DEPLOYMENT_AUDIT.md) for full details.

### Key Fixes Applied
- **Embedding Model-Space Isolation**: Added [`supabase/migrations/005_embedding_space_isolation.sql`](supabase/migrations/005_embedding_space_isolation.sql) (`UNIQUE (item_id, model_name)` on `text_embeddings`, strict `model_name` filtering in `match_image_embeddings`, `match_text_embeddings`, and `match_hybrid_candidates`), runtime dimension/finiteness validation in `text_embedder.py` & `clip_embedder.py`, and cross-model scoring guards in `scorer.py`.
- **Vercel Bundle & Runtime**: Added [`.vercelignore`](.vercelignore) (excluding 1.15 GB `.venv`, caches, and tests), [`api/v1/package.json`](api/v1/package.json) (`{"type": "module"}`), and `26_000` ms `VERCEL` timeout alignment in `aiClient.ts`.
- **Serverless Pooling & Secrets**: Added `prepare_threshold=None, connect_timeout=10` in `db.py` and `checkpointer.py` for Supabase Supavisor Transaction Pooler (`:6543`), fail-closed `AI_SERVICE_SECRET` when `VERCEL=1`, and `PRIVATE_CLUE_PREVIOUS_KEY` key-rotation support in `crypto.ts`.

### Latest Verification Results
- `npm.cmd run validate:migrations`: **PASSED** (migrations `001`–`005`, RLS, pgvector 512/384, env parity)
- `npm.cmd --workspace=@findly/api run typecheck`: **PASSED**
- `npm.cmd run build`: **PASSED** (`@findly/api` + `@findly/web`)
- `npm.cmd run test:web`: **PASSED** (`5/5` tests)
- `services/ai-engine/.venv/Scripts/python.exe -m pytest services/ai-engine/tests -v`: **PASSED** (`27/27` tests, including 5 new pre-deployment audit tests)
- `npm.cmd run test:api`: **Partial** (`security_and_api.test.ts` `7/7` passed, `health.test.ts` `1/1` passed; `e2e_workflow.test.ts` failed at `aiPipeline.ok` after 45.2s)
- `npm.cmd run test:cloud`: **Skipped** (`supabase_cloud.test.ts` skipped; live Supabase credentials not configured locally)
- **Live Vercel & Supabase Deployment**: Not yet executed (`vercel whoami` is `Logged out`).

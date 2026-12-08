# Findly AI — Phase 3 Cloud Integration Audit

Audited: 2026-12-08  
Files Audited: `.env.example`, `apps/api/src/config/{env,supabase}.ts`, `services/ai-engine/app/tools/db.py`, `services/ai-engine/app/graph/{checkpointer,workflow}.py`, `services/ai-engine/app/main.py`, `services/ai-engine/app/vision/analyzer.py`, `supabase/migrations/001..004`, `.github/workflows/*.yml`, `vercel.json`.

## Integration Status Matrix

| Component | Cloud Readiness | Local Test Status | Notes & Verified Findings |
|---|---|---|---|
| **Supabase Auth & Profiles** | Ready; **Blocked by missing credentials** in workspace | Tested via mocked Supabase Auth JWT in `e2e_workflow.test.ts` | `apps/api/src/config/supabase.ts` & `auth.ts` call `supabase.auth.getUser(token)`. Dedicated live cloud test created at `apps/api/src/integration/supabase_cloud.test.ts`. |
| **PostgreSQL & pgvector** | Ready (`001..004` validated); **Blocked by missing `DATABASE_URL`** | Migration parity verified (`validate-migrations.mjs`); Node E2E uses `node:sqlite` harness | Vector dimensions verified consistent: `vector(512)` (OpenCLIP `ViT-B-32`) and `vector(384)` (`all-MiniLM-L6-v2`). `match_hybrid_candidates` RPC added in `003`. |
| **Supabase Storage (`item-images`)** | Ready; **Blocked by missing credentials** | Tested via in-memory Storage stub in `e2e_workflow.test.ts`; magic-byte checks unit tested | Fixed cross-tenant bucket policy gap in `004_security_hardening.sql` to require `(storage.foldername(name))[1] = current_user_institution_id()::text`. |
| **LangGraph Durable Checkpointing** | Ready (`PostgresCheckpointSaver` via `langgraph_checkpoints`) | Tested across process restart & human-review `interrupt()`/`Command(resume)` | Fixed `meta_type` column bug in `checkpointer.py` and `004_security_hardening.sql`. Uses PostgreSQL when `DATABASE_URL` is set, durable SQLite (`.cache/checkpoints.db`) locally. |
| **Node-to-Python AI Communication** | **Operational** | Tested live over HTTP (`127.0.0.1:8011`) in `e2e_workflow.test.ts` | Authenticated via `x-ai-secret`, bounded timeouts, graceful `ai_service_unavailable` fallback. |
| **OpenCLIP (512-d) & Sentence Transformers (384-d)** | **Operational** | **Verified real local model inference** (`OpenCLIP: 512`, `SentenceTransformer: 384`) | Weights cached and tested locally; degrades cleanly if unavailable in constrained RAM containers. |
| **Google Gemini Vision & Chat** | Ready; **Blocked by missing `GEMINI_API_KEY`** | Schema validation, markdown-fence stripping, 429 retry, and API failure tested with mocked client | Enforces `GeminiVisionPayload` & `GeminiConversationPayload` Pydantic schemas. Explicitly distinguishes `completed`, `failed`, `provider_unavailable`, and `demo_fallback`. |
| **Resend Email Notifications** | Ready; **Blocked by missing `RESEND_API_KEY`** | In-app notifications tested E2E; Resend skipped cleanly when key is unset | Checks `user_preferences.email_notifications` and deduplicates via `dedupe_key`. |
| **Env Variable Parity** | **Verified** | Validated by `scripts/validate-migrations.mjs` | `.env.example`, `apps/api/src/config/env.ts`, `services/ai-engine/app/config/settings.py`, `apps/web`, and `vercel.json` are aligned. |
| **GitHub Actions CI/CD** | Ready (workflows configured; not yet pushed to a GitHub remote) | Local equivalents executed; `database-check.yml` includes `001..004` + `seed.sql` | `deploy.yml` enforces destructive SQL guard, staging deploy first, and manual `production` environment approval gate. |

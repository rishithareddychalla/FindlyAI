# Findly AI — Pre-Deployment Compatibility & Security Audit

## 1. Embedding Compatibility (Highest Priority)

### Findings & Fixes Applied
- **Vector Space Isolation (`SentenceTransformer` vs `Gemini`)**:
  - Local `SentenceTransformer` (`all-MiniLM-L6-v2`) and Vercel `Gemini` (`gemini-embedding-001:384`) both output 384-dimensional vectors but occupy **incompatible latent vector spaces**.
  - **Fixed** via [`supabase/migrations/005_embedding_space_isolation.sql`](supabase/migrations/005_embedding_space_isolation.sql):
    - Replaced `UNIQUE (item_id)` on `text_embeddings` with `UNIQUE (item_id, model_name)`, and added `provider`, `model_version`, and `dimension` metadata columns.
    - Enriched `image_embeddings` with `provider` and `dimension` metadata.
    - Replaced `match_image_embeddings`, `match_text_embeddings`, and `match_hybrid_candidates` RPCs to filter strictly by `model_name` (and `dimension = 384` for text).
  - **Fixed** in [`services/ai-engine/app/embeddings/text_embedder.py`](services/ai-engine/app/embeddings/text_embedder.py), [`services/ai-engine/app/tools/db.py`](services/ai-engine/app/tools/db.py), [`services/ai-engine/app/graph/workflow.py`](services/ai-engine/app/graph/workflow.py), and [`services/ai-engine/app/main.py`](services/ai-engine/app/main.py):
    - `TextEmbedder.embed_text_with_meta()` now returns exact `model_name` (`all-MiniLM-L6-v2` vs `gemini-embedding-001:384`), `provider`, `model_version`, and `dimension`.
    - Runtime validation checks exact `384` dimensions, finiteness, and non-zero norm for Gemini and SentenceTransformer outputs (and `512` dimensions for OpenCLIP in [`clip_embedder.py`](services/ai-engine/app/embeddings/clip_embedder.py)).
    - `cosine_similarity` clamps negative cosine similarity cleanly to `0.0` (`max(0.0, min(1.0, sim))`).
  - **Fixed** in [`services/ai-engine/app/matching/scorer.py`](services/ai-engine/app/matching/scorer.py):
    - `score_candidate_pair` and `compute_cross_angle_visual_similarity` refuse to compute cross-model cosine similarity if `text_embedding_model` or `image_embedding_model` differs between lost and found items, recording the mismatch in `missing_signals`.
- **OpenCLIP vs Gemini Vision**:
  - OpenCLIP (`ViT-B-32`) and Gemini Vision (`gemini-2.5-flash`) are kept strictly separated; on Vercel where PyTorch/OpenCLIP is omitted, OpenCLIP reports `embedding_generated: false` without fabricating visual vectors.
- **Model Change & Re-Embedding Strategy**:
  - Documented in [`docs/deployment.md`](docs/deployment.md): `UNIQUE (item_id, model_name)` allows coexisting old and new model embeddings during zero-downtime backfills.

---

## 2. Vercel Runtime Audit

### Findings & Fixes Applied
- **Bundle Size & Exclusions**:
  - Local `services/ai-engine/.venv` measured ~1.15 GB (`1152.5 MB`) and no `.vercelignore` existed.
  - **Fixed**: Created [`.vercelignore`](.vercelignore) excluding `.venv/`, `services/ai-engine/.venv/`, `.cache/`, `tests/`, `.pytest_cache/`, `__pycache__/`, `node_modules/`, `apps/*/dist/`, `.env*` (except `.env.example`), `supabase/seed.sql`, and `scripts/eval-matching.py`.
- **ESM / Entrypoint Compatibility**:
  - Added [`api/v1/package.json`](api/v1/package.json) (`{"type": "module"}`) so `@vercel/node` resolves `../../apps/api/dist/app.js` cleanly as ESM.
  - Verified [`api/ai/index.py`](api/ai/index.py) `PrefixStripperASGI` routes `/ai/health` -> `/health` via `httpx.ASGITransport` unit test.
- **Timeout Alignment**:
  - [`vercel.json`](vercel.json) sets `maxDuration: 30` on both `api/v1/index.ts` and `api/ai/index.py`.
  - Updated [`apps/api/src/services/aiClient.ts`](apps/api/src/services/aiClient.ts) `processReport` timeout to `26_000` ms when `VERCEL` is set so Node receives a structured timeout before Vercel's 30s hard limit.
- **Ephemeral Filesystem**:
  - `multer.memoryStorage()` is used in [`items.routes.ts`](apps/api/src/modules/items/items.routes.ts) (no disk writes).
  - `settings.py` routes SQLite fallback checkpoints to `/tmp/findly_checkpoints.db` only when `DATABASE_URL` is absent; PostgreSQL (`langgraph_checkpoints`) is used when `DATABASE_URL` is configured.
- **Unverified Until Live Vercel Deployment**:
  - Live Vercel cold starts, Python dependency bundle size (< 250 MB unzipped), and preview Deployment Protection behavior between `/api/v1` and `/ai` have **not** been tested on Vercel yet (`vercel whoami` is `Logged out`).

---

## 3. Supabase Connection & Security Audit

### Findings & Fixes Applied
- **Key Separation**:
  - Browser (`apps/web/src/lib/supabase.ts`) uses only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. No `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `AI_SERVICE_SECRET`, or `PRIVATE_CLUE_ENCRYPTION_KEY` is exposed to Vite.
  - Backend uses `getSupabaseAdmin()` only in trusted Express routes after `requireAuth` JWT validation and explicit ownership/role/institution checks.
- **Serverless Connection Pooling (`DATABASE_URL`)**:
  - **Fixed** in [`services/ai-engine/app/tools/db.py`](services/ai-engine/app/tools/db.py) and [`services/ai-engine/app/graph/checkpointer.py`](services/ai-engine/app/graph/checkpointer.py): added `prepare_threshold=None, connect_timeout=10` to `psycopg.connect(...)` for compatibility with **Supabase Supavisor Transaction Pooler (port `6543`)**.

---

## 4. Encryption & Secrets Audit

### Findings & Fixes Applied
- **AES-256-GCM (`apps/api/src/utils/crypto.ts`)**:
  - Uses 32-byte key (`64` hex chars or SHA-256 hash), unique 12-byte random IV per encryption, and auth-tag verification on decrypt.
  - **Fixed**: Enforces `PRIVATE_CLUE_ENCRYPTION_KEY` when `VERCEL=1` (in addition to `NODE_ENV=production`), adds optional `PRIVATE_CLUE_PREVIOUS_KEY` support for zero-downtime key rotation, supports `v2:` prefix alongside existing `iv:tag:cipher` format, and throws on tampered auth tags instead of returning raw ciphertext.
- **`AI_SERVICE_SECRET` (`services/ai-engine/app/main.py`)**:
  - **Fixed**: `verify_service_secret` now uses `hmac.compare_digest` and fails closed with HTTP `503` when `VERCEL=1` and `AI_SERVICE_SECRET` is unset.

---

## 5. Deployment Validation Status

- **Local / Static Checks**: Verified after final edits (see latest command results in `DEVELOPMENT_STATUS.md`).
- **Live Cloud / Vercel Deployment**: **Not yet executed** — local `.env` is absent, `vercel whoami` is `Logged out`, and `005_embedding_space_isolation.sql` must be applied in Supabase SQL Editor before deploying.

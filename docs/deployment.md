# Findly AI — 100% Vercel + Supabase Deployment Guide

## Stack Architecture on Cloud
- **Database, Vector Search (`pgvector`), Auth, Storage, Realtime**: **Supabase PostgreSQL**
- **Frontend (`apps/web`), Node.js Express API (`/api/v1/*`), & Python FastAPI/LangGraph AI Engine (`/ai/*`)**: **Vercel** (unified monorepo via root [vercel.json](file:///d:/Flutter Projects/FindlyAI/vercel.json), or 3 standalone Vercel projects).

---

## Step 1: Supabase Database Setup
In your Supabase Dashboard → **SQL Editor**, run these scripts in order:
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_rls_and_storage.sql`
3. `supabase/migrations/003_phase2_checkpoints_qr_analytics.sql`
4. `supabase/migrations/004_security_hardening.sql`
5. `supabase/seed.sql` (demo institutions, campuses, handover desks, sample items)

---

## Step 2: Deploy Everything on Vercel (Single Project — Recommended)
1. Go to [vercel.com](https://vercel.com) → **Add New…** → **Project** → import `rishithareddychalla/FindlyAI`.
2. Leave **Root Directory** at `./` (repository root). Root [vercel.json](file:///d:/Flutter Projects/FindlyAI/vercel.json) automatically deploys:
   - React + Vite frontend (`apps/web/dist`) at `/`
   - Node.js Express API (`api/v1/index.ts`) at `/api/v1/*`
   - Python FastAPI + LangGraph AI Engine (`api/ai/index.py` using `requirements-vercel.txt`) at `/ai/*`
3. Add these **Environment Variables** in Vercel Project Settings:
   - `VITE_SUPABASE_URL` — Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` — Supabase Publishable / Anon Key (`sb_publishable_...`)
   - `VITE_API_URL` — `/api/v1`
   - `SUPABASE_URL` — Supabase Project URL
   - `SUPABASE_ANON_KEY` — Supabase Publishable / Anon Key
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase Secret / Service Role Key (`sb_secret_...`)
   - `DATABASE_URL` — Supabase PostgreSQL Connection String
   - `GEMINI_API_KEY` — Google AI Studio Gemini API Key
   - `AI_SERVICE_SECRET` — Shared random secret (e.g., 32+ random chars)
   - `PRIVATE_CLUE_ENCRYPTION_KEY` — 32+ char random encryption key for private ownership clues
   - `FRONTEND_URL` — Your Vercel URL (e.g., `https://findly-ai.vercel.app`)
   - `DEMO_MODE` — `false` (set `true` only if `GEMINI_API_KEY` is omitted)
   - `RESEND_API_KEY` — *(Optional)* Resend email API key
4. Click **Deploy**.

### Important Note on Vercel Python Bundle Size
Vercel Python Serverless Functions enforce a 250 MB bundle size limit, so root `requirements.txt` installs `services/ai-engine/requirements-vercel.txt` (omitting 1.5 GB+ PyTorch/OpenCLIP binaries). On Vercel:
- **Vision Intelligence** uses **Google Gemini Vision** (`gemini-2.5-flash`).
- **Semantic Text Embeddings (384-dim `pgvector`)** use **Google Gemini Embeddings** (`gemini-embedding-001`, `output_dimensionality=384`) when `GEMINI_API_KEY` is configured.
- **OpenCLIP (`ViT-B-32` 512-dim)** runs when deployed locally or in Docker (`services/ai-engine/requirements.txt`), and cleanly reports `embedding_generated: false` on Vercel without fabricating vectors.

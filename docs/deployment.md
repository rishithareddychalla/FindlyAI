# Findly AI — Deployment Guide

## Free-Tier Deployment Stack
- **Database, Auth, Storage, Realtime**: Supabase
- **Frontend (`apps/web`)**: Vercel (`apps/web/vercel.json`)
- **Node.js API (`apps/api`)**: Render Web Service (`render.yaml`)
- **Python AI Engine (`services/ai-engine`)**: Render / Docker (`services/ai-engine/Dockerfile`)

## Step 1: Supabase Database Setup
Execute migrations in order in Supabase SQL Editor (or via `supabase db push`):
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_rls_and_storage.sql`
3. `supabase/migrations/003_phase2_checkpoints_qr_analytics.sql`
4. `supabase/migrations/004_security_hardening.sql`
5. Optional demo seed data: `supabase/seed.sql`

## Step 2: Python AI Engine (`services/ai-engine`)
- Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Required env vars: `GEMINI_API_KEY`, `AI_SERVICE_SECRET`, `DATABASE_URL`, `DEMO_MODE=false`
- **Memory note**: Loading OpenCLIP (`ViT-B-32`) + PyTorch requires ~1.5GB RAM. On 512MB free-tier hosts, `OpenCLIPEmbedder` falls back gracefully to `unavailable` while Gemini Vision + metadata matching remain operational; use a >=2GB container for full OpenCLIP vector inference.

## Step 3: Node.js API (`apps/api`)
- Build: `npm install && npm run build` | Start: `npm start`
- Required env vars: `PORT`, `NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `AI_SERVICE_URL`, `AI_SERVICE_SECRET`, `PRIVATE_CLUE_ENCRYPTION_KEY`, `FRONTEND_URL`, `DEMO_MODE=false` (optional: `RESEND_API_KEY`).

## Step 4: Frontend (`apps/web`)
- Build: `npm run build` (`dist/`)
- Required env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`

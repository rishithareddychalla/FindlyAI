# Findly AI — Deployment Guide

## Free-Tier Deployment Stack

- **Database, Auth, Storage, Realtime**: Supabase Free Tier
- **Frontend (`apps/web`)**: Vercel or Netlify (`apps/web/vercel.json` included)
- **Node.js API (`apps/api`)**: Render Web Service (`render.yaml` included)
- **Python AI Engine (`services/ai-engine`)**: Render Web Service or Railway (`services/ai-engine/Dockerfile` included)

## Step 1: Supabase Setup
1. Create a Supabase project.
2. In the SQL Editor, execute `supabase/migrations/001_initial_schema.sql`, then `002_rls_and_storage.sql`, then `supabase/seed.sql`.
3. Copy `Project URL`, `anon` key, `service_role` key, and PostgreSQL connection string (`DATABASE_URL`).

## Step 2: Python AI Engine (`services/ai-engine`)
- Deploy via Docker or Render Python runtime using `services/ai-engine/requirements.txt`.
- Set `GEMINI_API_KEY`, `AI_SERVICE_SECRET`, `DATABASE_URL`.
- **Memory note for 512MB free-tier instances**: OpenCLIP (`ViT-B-32`) + PyTorch requires ~1.5GB RAM when loaded in-process. On 512MB free tiers, either deploy the AI engine on a 2GB container/HF Space, or let `OpenCLIPEmbedder` gracefully report `unavailable` while Gemini Vision + Sentence Transformers / metadata matching continue operating without crashing.

## Step 3: Node.js API (`apps/api`)
- Build: `npm install && npm run build`
- Start: `npm start`
- Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_SERVICE_URL`, `AI_SERVICE_SECRET`, `PRIVATE_CLUE_ENCRYPTION_KEY`, `FRONTEND_URL`.

## Step 4: Frontend (`apps/web`)
- Build: `npm run build` (output `dist/`)
- Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL` pointing to your deployed Node API `/api/v1`.

## Local Docker Compose
```bash
cp .env.example .env
# Fill in SUPABASE_* and GEMINI_API_KEY
docker compose up --build
```

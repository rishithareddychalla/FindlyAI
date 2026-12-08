# Findly AI — The Autonomous Lost-and-Found Intelligence Network

**Your belongings. Found intelligently.**

Findly AI is a production-oriented, multi-tenant campus and institutional lost-and-found platform powered by multimodal computer vision (**Gemini Vision + OpenCLIP**), **Sentence Transformers**, **pgvector**, and a **LangGraph multi-agent orchestration pipeline**.

---

## Core Architecture

1. **Application Layer (`apps/web`)**: React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui-style primitives, TanStack Query, React Hook Form + Zod, Leaflet + OpenStreetMap, Recharts, Framer Motion.
2. **Backend API Layer (`apps/api`)**: Node.js, Express, TypeScript, Zod validation, Supabase Auth JWT verification, AES-256-GCM encrypted private ownership clues, Swagger/OpenAPI docs (`/api/v1/docs`), Resend email integration.
3. **Multi-Agent AI Engine (`services/ai-engine`)**: Python 3.12, FastAPI, Pydantic, LangGraph (`Supervisor Agent` + 5 specialized agents: `Vision Intelligence`, `Semantic Matching`, `Verification`, `Notification`, `Recovery Coordination`), OpenCLIP, Sentence Transformers, Gemini Vision.
4. **Database & Infrastructure (`supabase/`)**: Supabase PostgreSQL (22 tables), `pgvector` HNSW indexes, Row-Level Security (RLS) with institution-level isolation, Supabase Storage (`item-images`), Supabase Realtime.

---

## Repository Structure

```text
findly-ai/
├── apps/
│   ├── web/              # React + TypeScript + Vite frontend
│   └── api/              # Node.js + Express + TypeScript REST API (/api/v1)
├── services/
│   └── ai-engine/        # Python + FastAPI + LangGraph AI pipeline
├── supabase/
│   ├── migrations/       # 001_initial_schema.sql, 002_rls_and_storage.sql
│   ├── seed.sql          # 50+ lost, 50+ found reports & Central Library demo case
│   └── config.toml
├── docs/                 # Architecture, AI pipeline, DB schema, API, deployment, pitch
├── scripts/              # demo-reset.mjs, eval-matching.py
├── .env.example
└── docker-compose.yml
```

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js `>= 20`
- Python `>= 3.11`
- A Supabase project (PostgreSQL + pgvector + Auth + Storage + Realtime)
- A Google Gemini API key (`GEMINI_API_KEY`)

### 2. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root and create `apps/web/.env` with the `VITE_*` variables:

```bash
cp .env.example .env
```

Fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GEMINI_API_KEY`, `AI_SERVICE_SECRET`, and `PRIVATE_CLUE_ENCRYPTION_KEY`.
If `GEMINI_API_KEY` is omitted during evaluation, set `DEMO_MODE=true` to use explicitly labelled fallback metadata extraction (image embeddings remain ungenerated unless OpenCLIP is installed and loaded).

### 3. Database Setup
Run the SQL migrations and seed data in your Supabase SQL Editor (or via Supabase CLI):
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_rls_and_storage.sql`
3. `supabase/seed.sql` (adds 2 institutions, campuses, handover desks, 50 lost + 50 found items, and the Central Library navy blue backpack demo scenario)

### 4. Install Dependencies & Run Services

```bash
# 1. Install Node workspaces
npm install

# 2. Setup Python AI Engine
python -m venv services/ai-engine/.venv
# Windows:
services\ai-engine\.venv\Scripts\python.exe -m pip install -r services\ai-engine\requirements.txt
# macOS/Linux:
# source services/ai-engine/.venv/bin/activate && pip install -r services/ai-engine/requirements.txt

# 3. Start Python AI Engine (port 8000)
services\ai-engine\.venv\Scripts\uvicorn.exe app.main:app --app-dir services/ai-engine --port 8000 --reload

# 4. Start Node.js API (port 4000)
npm run dev:api

# 5. Start React Frontend (port 5173)
npm run dev:web
```

API interactive docs are available at `http://localhost:4000/api/v1/docs`.

---

## Running Tests & Matching Evaluation

```bash
# Node API tests
npm run test:api

# React frontend tests
npm run test:web

# Python AI & LangGraph tests
services\ai-engine\.venv\Scripts\python.exe -m pytest services/ai-engine/tests -v

# Offline matching evaluation metrics (Precision@3, Recall@3, Precision, Recall, FPR)
services\ai-engine\.venv\Scripts\python.exe scripts/eval-matching.py
```

---

## Documentation
- [Architecture Overview](docs/architecture.md)
- [Multi-Agent AI Pipeline](docs/ai-pipeline.md)
- [Database Schema](docs/database-schema.md)
- [REST API Reference](docs/api-reference.md)
- [Deployment Guide](docs/deployment.md)
- [Hackathon Presentation Outline](docs/hackathon-presentation.md)

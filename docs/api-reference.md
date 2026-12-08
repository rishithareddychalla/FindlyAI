# Findly AI — REST API Reference

Base URL: `/api/v1`  
Interactive Swagger UI: `GET /api/v1/docs`  
OpenAPI JSON Spec: `GET /api/v1/openapi.json`

## Endpoints Overview

### Health & Auth
- `GET /api/v1/health` — Service health & integration readiness (Supabase, AI engine, Resend).
- `POST /api/v1/auth/profile` — Initialize or update campus user profile.
- `GET /api/v1/auth/me` — Fetch authenticated profile & preferences.
- `PATCH /api/v1/auth/preferences` — Update notification/privacy preferences.

### Campuses
- `GET /api/v1/campuses/institutions` — Public list of active institutions and campuses.
- `GET /api/v1/campuses` — Institution campuses.
- `GET /api/v1/campuses/:id/locations` — Campus buildings.
- `GET /api/v1/campuses/:id/handover-locations` — Approved safe handover desks.

### Items
- `POST /api/v1/items/lost` — Submit a lost item report (or save draft) and trigger LangGraph pipeline.
- `POST /api/v1/items/found` — Submit a found item report and trigger LangGraph pipeline.
- `GET /api/v1/items` — Search/filter safe public listings within institution.
- `GET /api/v1/items/my-reports` — List current user's lost and found reports.
- `GET /api/v1/items/:id` — Item details + vision attributes + agent timeline (private clues owner-only).
- `PATCH /api/v1/items/:id` — Update report or publish draft.
- `DELETE /api/v1/items/:id` — Archive/remove report.
- `POST /api/v1/items/:id/images` — Upload up to 5 validated images (JPEG/PNG/WebP/GIF, <=10MB).

### Matches & Verification
- `GET /api/v1/matches` — List candidate/verified matches.
- `GET /api/v1/matches/:id` — Full side-by-side comparison, evidence, and agent events.
- `POST /api/v1/matches/:id/investigate` — Re-run multi-agent pipeline on match.
- `PATCH /api/v1/matches/:id/status` — Reject or update match status.
- `POST /api/v1/verification/:matchId/start` — Start attempt-limited ownership challenge.
- `GET /api/v1/verification/:sessionId/questions` — Fetch questions without expected answers.
- `POST /api/v1/verification/:sessionId/answers` — Submit answers for evaluation.
- `POST /api/v1/verification/:sessionId/review` — Moderator/admin manual review (cannot self-approve).

### Recovery, Notifications, Dashboard & Admin
- `POST /api/v1/recovery/:matchId/request`, `GET /api/v1/recovery`, `PATCH /api/v1/recovery/:id/{confirm,reschedule,cancel,complete}`
- `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, `PATCH /api/v1/notifications/read-all`
- `GET /api/v1/dashboard/public-stats`, `GET /api/v1/dashboard/student`, `GET /api/v1/dashboard/admin`
- `GET /api/v1/admin/{reports,agent-runs,audit-logs,users,verification-queue}`

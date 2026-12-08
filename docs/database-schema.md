# Findly AI — Database Schema (22 Tables)

Migrations are located in `supabase/migrations/`:
- `001_initial_schema.sql`: Extensions (`pgcrypto`, `vector`), enums, 22 tables, indexes, HNSW pgvector indexes, and cosine RPCs.
- `002_rls_and_storage.sql`: Tenant isolation helper functions, column-level revocations (`private_clues_encrypted`, `expected_answer_encrypted`), RLS policies across all 22 tables, `item-images` Storage bucket policies, and Realtime publications.

## Tables Summary

| # | Table | Purpose |
|---|-------|---------|
| 1 | `institutions` | Multi-tenant university/organization directory |
| 2 | `campuses` | Campuses belonging to each institution |
| 3 | `campus_locations` | Hierarchy: Building, floor, room/area, coordinates |
| 4 | `profiles` | Authenticated user profiles linked to `auth.users` & role |
| 5 | `user_preferences` | Notification, privacy, and theme preferences |
| 6 | `items` | Lost & found reports (`private_clues_encrypted` protected) |
| 7 | `item_images` | Uploaded photo metadata & signed/storage paths |
| 8 | `item_attributes` | Structured Gemini Vision / fallback attribute extractions |
| 9 | `image_embeddings` | Normalized `vector(512)` OpenCLIP embeddings + HNSW index |
| 10 | `text_embeddings` | Normalized `vector(384)` Sentence Transformer embeddings |
| 11 | `matches` | Ranked candidate lost-found pairs & score breakdowns |
| 12 | `match_evidence` | Positive, contradictory, and unavailable signal explanations |
| 13 | `verification_sessions` | Attempt-limited ownership verification state |
| 14 | `verification_questions` | Generated questions (`expected_answer_encrypted` protected) |
| 15 | `verification_answers` | Claimant attempt submissions & similarity scores |
| 16 | `handover_locations` | Staffed safe campus handover desks |
| 17 | `recovery_requests` | Proposed times, dual confirmations, completion status |
| 18 | `notifications` | Deduplicated in-app & email alerts |
| 19 | `agent_runs` | LangGraph workflow checkpoints & idempotency records |
| 20 | `agent_events` | Step-by-step agent observability timeline |
| 21 | `audit_logs` | Immutable security & governance event trail |
| 22 | `reports` | Moderation, abuse, and dispute reports |

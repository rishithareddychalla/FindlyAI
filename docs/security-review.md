# Findly AI — Security Review & Hardening Report

Audited: 2026-12-08  
Test Coverage: [security_and_api.test.ts](file:///d:/Flutter Projects/FindlyAI/apps/api/src/routes/security_and_api.test.ts), [e2e_workflow.test.ts](file:///d:/Flutter Projects/FindlyAI/apps/api/src/routes/e2e_workflow.test.ts), [002_rls_and_storage.sql](file:///d:/Flutter Projects/FindlyAI/supabase/migrations/002_rls_and_storage.sql), [004_security_hardening.sql](file:///d:/Flutter Projects/FindlyAI/supabase/migrations/004_security_hardening.sql)

## Security Audit Findings & Mitigations Implemented

| Area | Finding During Audit | Remediation Implemented |
|---|---|---|
| **Supabase Storage Tenant Isolation** | `002_rls_and_storage.sql` allowed any authenticated user to read/insert `item-images` if they knew the object path. | Added `004_security_hardening.sql` enforcing `(storage.foldername(name))[1] = current_user_institution_id()::text` on both `SELECT` and `INSERT`. |
| **Cross-Tenant Campus Spoofing** | `POST /items/lost` and `POST /items/found` accepted any `campusId` UUID without checking it belonged to `req.user.institutionId`. | Added server-side lookup verifying `campuses.institution_id === req.user.institutionId` (`403 CROSS_TENANT_CAMPUS_FORBIDDEN`). |
| **Match Evidence & Re-investigation Auth** | `GET /matches/:id/evidence` and `POST /matches/:id/investigate` only checked `institution_id`, not whether the caller was a match party or staff. | Enforced `lost_item.reporter_id === req.user.id || found_item.reporter_id === req.user.id || isStaff`. |
| **Moderator Privilege Escalation** | `PATCH /admin/users/:id/suspend` allowed a `moderator` to suspend an `admin`. | Added role check (`TARGET_IS_ADMIN_FORBIDDEN`) blocking moderators from suspending admins. |
| **File Upload MIME Spoofing** | `multer` checked only client-supplied `file.mimetype` header. | Added [fileValidation.ts](file:///d:/Flutter Projects/FindlyAI/apps/api/src/utils/fileValidation.ts) (`validateImageMagicBytes`) checking binary JPEG/PNG/GIF/WebP headers on uploads and visual search. |
| **Private Clue Exposure** | Defense-in-depth check caught potential exposure if a DB driver returns unselected fields (`keywords` / `expected_answer_encrypted`). | Added `toSafeQuestion` DTO mapper in `verification.routes.ts` + PostgreSQL column-level `REVOKE SELECT` + AES-256-GCM encryption in `crypto.ts`. |
| **QR Token Replay, Expiration & Brute Force** | One-time QR verification lacked per-route rate limit and failed-attempt lockout. | Added `qrVerifyLimiter` (20 req/15m), 24h expiry, SHA-256 `timingSafeEqual`, `qr_used_at` replay rejection (`QR_ALREADY_USED`), and 5-attempt lockout (`423 QR_LOCKED`). |
| **Verification Brute Force** | Verification answer endpoint relied only on global 300/15m limiter and `max_attempts = 3`. | Added `verificationAnswerLimiter` (20 req/15m) in `verification.routes.ts`. |
| **Admin Self-Approval** | Checked `verification.routes.ts` `POST /:sessionId/review`. | Already enforced: `if (session.claimant_id === req.user.id)` returns `403 SELF_REVIEW_FORBIDDEN`. |
| **SQL Injection & Input Validation** | Checked all Node routes and Python psycopg queries. | Node uses Supabase SDK query builders + Zod schemas; Python uses parameterized `%s` psycopg placeholders. |
| **CORS, Headers & Secret Leakage** | Checked `app.ts`, `errorHandler.ts`, `.gitignore`, `ci/security.yml`. | `helmet()`, explicit `FRONTEND_URL` CORS origin list, generic 500 error messages, and regex secret scanning in `.github/workflows/security.yml`. |

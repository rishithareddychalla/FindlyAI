# Findly AI — CI/CD & GitHub Actions Secrets Guide

## Workflows
- [.github/workflows/ci.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/ci.yml): Runs `validate:migrations`, frontend lint/typecheck/tests/build, Node API typecheck/tests/build, Python syntax/lint/pytest, and the matching evaluation benchmark.
- [.github/workflows/database-check.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/database-check.yml): Boots `pgvector/pgvector:pg15`, applies `001..004` migrations + `seed.sql`, and asserts pgvector + table counts.
- [.github/workflows/security.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/security.yml): Scans for leaked key patterns, runs `npm audit`, and runs API security tests.
- [.github/workflows/deploy.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/deploy.yml):
  1. `guard-destructive-migrations`: Blocks `DROP TABLE`, `DROP SCHEMA`, or `TRUNCATE` in migrations.
  2. `deploy-staging`: Deploys staging Supabase migrations, Vercel preview, Render staging services, and runs staging smoke checks.
  3. `deploy-production`: Depends on `deploy-staging` and targets GitHub `environment: production` (configure Required Reviewers in GitHub Environment settings for manual approval before production deploy).

## Required GitHub Repository Secrets & Variables

| Name | Type | Used By | Purpose |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | Secret | `deploy.yml` | Supabase CLI auth |
| `SUPABASE_STAGING_PROJECT_ID` / `SUPABASE_STAGING_DB_PASSWORD` | Secret | `deploy.yml` | Staging DB migration push |
| `SUPABASE_PROJECT_ID` / `SUPABASE_DB_PASSWORD` | Secret | `deploy.yml` | Production DB migration push |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Secret | `deploy.yml` | Vercel frontend deployments |
| `RENDER_STAGING_API_DEPLOY_HOOK`, `RENDER_STAGING_AI_DEPLOY_HOOK` | Secret | `deploy.yml` | Render staging deploy triggers |
| `RENDER_API_DEPLOY_HOOK`, `RENDER_AI_DEPLOY_HOOK` | Secret | `deploy.yml` | Render production deploy triggers |
| `STAGING_API_URL`, `STAGING_AI_URL` | Variable | `deploy.yml` | Staging smoke test URLs |
| `API_BASE_URL`, `AI_ENGINE_URL`, `FRONTEND_URL` | Variable | `deploy.yml` | Production smoke test URLs |

# Findly AI — CI/CD & GitHub Actions Secrets Guide

## Workflows
- [.github/workflows/ci.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/ci.yml): Runs `validate:migrations`, frontend lint/typecheck/tests/build, Node API typecheck/tests/build, Python syntax/lint/pytest, and the matching evaluation benchmark.
- [.github/workflows/database-check.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/database-check.yml): Boots `pgvector/pgvector:pg15`, applies `001..004` migrations + `seed.sql`, and asserts pgvector + table counts.
- [.github/workflows/security.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/security.yml): Scans for leaked key patterns, runs `npm audit`, and runs API security tests.
- [.github/workflows/deploy.yml](file:///d:/Flutter Projects/FindlyAI/.github/workflows/deploy.yml):
  1. `guard-destructive-migrations`: Blocks `DROP TABLE`, `DROP SCHEMA`, or `TRUNCATE` in migrations.
  2. `deploy-staging`: Runs staging Supabase migrations, deploys unified monorepo to Vercel Preview, and runs `/api/v1/health` + `/ai/health` smoke checks.
  3. `deploy-production`: Depends on `deploy-staging` and targets GitHub `environment: production` (configure Required Reviewers in GitHub Environment settings for manual approval before production deploy).

## Required GitHub Repository Secrets & Variables

| Name | Type | Used By | Purpose |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | Secret | `deploy.yml` | Supabase CLI auth |
| `SUPABASE_STAGING_PROJECT_ID` / `SUPABASE_STAGING_DB_PASSWORD` | Secret | `deploy.yml` | Staging DB migration push |
| `SUPABASE_PROJECT_ID` / `SUPABASE_DB_PASSWORD` | Secret | `deploy.yml` | Production DB migration push |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Secret | `deploy.yml` | Vercel full-stack deployments |
| `STAGING_URL` | Variable | `deploy.yml` | Staging Vercel URL for smoke checks |
| `PRODUCTION_URL` | Variable | `deploy.yml` | Production Vercel URL for smoke checks |

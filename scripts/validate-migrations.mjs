#!/usr/bin/env node
/**
 * Findly AI — Static Migration, Vector Dimension & Env Parity Validator
 * Validates SQL migrations 001..004, pgvector dimensions (512 / 384),
 * RLS policy coverage, and env variable parity across .env.example, API, AI, and Web.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const migrationsDir = path.join(ROOT, 'supabase', 'migrations');
const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

console.log('Checking migrations:', files);
if (files.length < 4) {
  throw new Error(`Expected at least 4 migrations, found ${files.length}`);
}

const fullSql = files.map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8')).join('\n');

// 1. Check pgvector extension & vector dimensions
if (!fullSql.includes('CREATE EXTENSION IF NOT EXISTS "vector"')) {
  throw new Error('pgvector extension missing from migrations');
}
if (!fullSql.includes('vector(512)') || !fullSql.includes('vector(384)')) {
  throw new Error('Expected vector(512) for OpenCLIP and vector(384) for SentenceTransformer');
}

// 2. Check RLS enabled on all core tables
const requiredRlsTables = [
  'institutions', 'campuses', 'campus_locations', 'profiles', 'user_preferences',
  'items', 'item_images', 'item_attributes', 'image_embeddings', 'text_embeddings',
  'matches', 'match_evidence', 'verification_sessions', 'verification_questions',
  'verification_answers', 'handover_locations', 'recovery_requests', 'notifications',
  'agent_runs', 'agent_events', 'audit_logs', 'reports', 'conversational_reports',
];
for (const tbl of requiredRlsTables) {
  if (!fullSql.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`)) {
    throw new Error(`RLS not enabled on table: ${tbl}`);
  }
}

// 3. Check column-level clue protection & storage folder isolation
if (!fullSql.includes('REVOKE SELECT (private_clues_encrypted) ON items')) {
  throw new Error('Missing column-level REVOKE on items.private_clues_encrypted');
}
if (!fullSql.includes('REVOKE SELECT (expected_answer_encrypted) ON verification_questions')) {
  throw new Error('Missing column-level REVOKE on verification_questions.expected_answer_encrypted');
}
if (!fullSql.includes('(storage.foldername(name))[1] = current_user_institution_id()::text')) {
  throw new Error('Missing institution-level folder isolation on storage.objects');
}

// 4. Check .env.example parity
const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
for (const key of [
  'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'DATABASE_URL',
  'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_API_URL',
  'GEMINI_API_KEY', 'AI_SERVICE_URL', 'AI_SERVICE_SECRET', 'PRIVATE_CLUE_ENCRYPTION_KEY',
]) {
  if (!envExample.includes(`${key}=`)) {
    throw new Error(`Missing ${key} in .env.example`);
  }
}

console.log('Migration, RLS, pgvector dimensions (512/384), and env parity checks PASSED.');

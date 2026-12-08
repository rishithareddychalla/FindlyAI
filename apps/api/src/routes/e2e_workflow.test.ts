import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../../../..');

// -----------------------------------------------------------------------------
// Minimal SQLite-backed Supabase Admin Adapter for True E2E Persistence Tests
// (Used strictly in Vitest harness; production uses Supabase PostgreSQL + RLS)
// -----------------------------------------------------------------------------
const tmpDbPath = path.join(os.tmpdir(), `findly-e2e-${Date.now()}.db`);
const db = new DatabaseSync(tmpDbPath);

db.exec(`
  CREATE TABLE institutions (id TEXT PRIMARY KEY, name TEXT, slug TEXT, domain TEXT, invite_code TEXT, is_active INTEGER DEFAULT 1, created_at TEXT);
  CREATE TABLE campuses (id TEXT PRIMARY KEY, institution_id TEXT, name TEXT, code TEXT, city TEXT, is_active INTEGER DEFAULT 1);
  CREATE TABLE handover_locations (id TEXT PRIMARY KEY, institution_id TEXT, campus_id TEXT, name TEXT, operating_hours TEXT, is_staffed INTEGER DEFAULT 1, is_active INTEGER DEFAULT 1);
  CREATE TABLE profiles (id TEXT PRIMARY KEY, institution_id TEXT, campus_id TEXT, email TEXT, full_name TEXT, student_or_staff_id TEXT, department TEXT, phone TEXT, role TEXT DEFAULT 'student', is_suspended INTEGER DEFAULT 0, email_verified INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);
  CREATE TABLE user_preferences (id TEXT PRIMARY KEY, user_id TEXT UNIQUE, institution_id TEXT, in_app_notifications INTEGER DEFAULT 1, email_notifications INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);
  CREATE TABLE items (id TEXT PRIMARY KEY, institution_id TEXT, campus_id TEXT, location_id TEXT, reporter_id TEXT, type TEXT, status TEXT, is_draft INTEGER DEFAULT 0, title TEXT, category TEXT, description TEXT, building TEXT, specific_location TEXT, latitude REAL, longitude REAL, hide_exact_location INTEGER DEFAULT 0, event_date TEXT, event_time TEXT, event_timestamp TEXT, color TEXT, brand TEXT, model TEXT, distinguishing_features TEXT, visible_condition TEXT, reward_info TEXT, finder_contact_preference TEXT, handover_preference TEXT, private_clues_encrypted TEXT, has_private_clues INTEGER DEFAULT 0, ai_analysis_status TEXT DEFAULT 'pending', is_flagged INTEGER DEFAULT 0, is_removed INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
  CREATE TABLE item_images (id TEXT PRIMARY KEY, item_id TEXT, institution_id TEXT, storage_path TEXT, public_url TEXT, mime_type TEXT, file_size_bytes INTEGER, is_primary INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
  CREATE TABLE item_attributes (id TEXT PRIMARY KEY, item_id TEXT, image_id TEXT, institution_id TEXT, category TEXT, object_name TEXT, colors TEXT, brand TEXT, model TEXT, visible_features TEXT, shape TEXT, material TEXT, confidence REAL, provider TEXT, analysis_status TEXT, is_simulated INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
  CREATE TABLE matches (id TEXT PRIMARY KEY, institution_id TEXT, lost_item_id TEXT, found_item_id TEXT, status TEXT, overall_score REAL, visual_score REAL, description_score REAL, location_score REAL, time_score REAL, attribute_score REAL, recommendation TEXT, ai_explanation TEXT, missing_signals TEXT, weights_used TEXT, is_simulated INTEGER DEFAULT 0, reviewed_by TEXT, reviewed_at TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE match_evidence (id TEXT PRIMARY KEY, match_id TEXT, institution_id TEXT, evidence_type TEXT, signal_name TEXT, detail TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE verification_sessions (id TEXT PRIMARY KEY, institution_id TEXT, match_id TEXT, claimant_id TEXT, status TEXT, attempt_count INTEGER DEFAULT 0, max_attempts INTEGER DEFAULT 3, overall_evaluation_score REAL, reviewer_id TEXT, reviewer_notes TEXT, escalation_reason TEXT, expires_at TEXT, completed_at TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE verification_questions (id TEXT PRIMARY KEY, session_id TEXT, institution_id TEXT, question_order INTEGER, question_text TEXT, clue_category TEXT, expected_answer_encrypted TEXT, keywords TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE verification_answers (id TEXT PRIMARY KEY, session_id TEXT, question_id TEXT, institution_id TEXT, attempt_number INTEGER, submitted_answer TEXT, similarity_score REAL, is_match INTEGER, evaluation_notes TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE recovery_requests (id TEXT PRIMARY KEY, institution_id TEXT, match_id TEXT UNIQUE, verification_session_id TEXT, claimant_id TEXT, finder_id TEXT, handover_location_id TEXT, custom_location_note TEXT, proposed_time TEXT, status TEXT, claimant_confirmed INTEGER DEFAULT 0, finder_confirmed INTEGER DEFAULT 0, claimant_completed INTEGER DEFAULT 0, finder_completed INTEGER DEFAULT 0, share_contact_with_other INTEGER DEFAULT 0, cancellation_reason TEXT, qr_token_hash TEXT, qr_expires_at TEXT, qr_used_at TEXT, qr_verified_by TEXT, qr_failed_attempts INTEGER DEFAULT 0, completed_at TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE notifications (id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT, type TEXT, title TEXT, message TEXT, deep_link TEXT, related_item_id TEXT, related_match_id TEXT, dedupe_key TEXT, is_read INTEGER DEFAULT 0, read_at TEXT, email_sent INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, UNIQUE(user_id, dedupe_key));
  CREATE TABLE agent_runs (id TEXT PRIMARY KEY, institution_id TEXT, trigger_item_id TEXT, match_id TEXT, idempotency_key TEXT UNIQUE, workflow_type TEXT, current_node TEXT, status TEXT, retry_count INTEGER DEFAULT 0, state_snapshot TEXT, is_simulated INTEGER DEFAULT 0, error_message TEXT, started_at TEXT, completed_at TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE agent_events (id TEXT PRIMARY KEY, agent_run_id TEXT, institution_id TEXT, agent_name TEXT, task_name TEXT, status TEXT, started_at TEXT, completed_at TEXT, duration_ms INTEGER, output_summary TEXT, error_message TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE audit_logs (id TEXT PRIMARY KEY, institution_id TEXT, actor_id TEXT, action TEXT, resource_type TEXT, resource_id TEXT, metadata TEXT, ip_address TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE conversational_reports (id TEXT PRIMARY KEY, institution_id TEXT, user_id TEXT, report_type TEXT, extracted_fields TEXT, messages TEXT, status TEXT DEFAULT 'in_progress', created_at TEXT, updated_at TEXT);
`);

const INST_ID = '11111111-1111-1111-1111-111111111111';
const CAMPUS_ID = '22222222-2222-2222-2222-222222222221';
const HANDOVER_ID = '77777777-7777-7777-7777-777777777701';
const USER_A_ID = '33333333-3333-3333-3333-333333333331';
const USER_B_ID = '33333333-3333-3333-3333-333333333332';

db.prepare(`INSERT INTO institutions (id, name, slug, domain, invite_code, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`)
  .run(INST_ID, 'Horizon Tech University', 'horizon-tech', 'horizontech.edu', 'HORIZON2026', new Date().toISOString());
db.prepare(`INSERT INTO campuses (id, institution_id, name, code, city, is_active) VALUES (?, ?, ?, ?, ?, 1)`)
  .run(CAMPUS_ID, INST_ID, 'Main Campus', 'MAIN', 'Bengaluru');
db.prepare(`INSERT INTO handover_locations (id, institution_id, campus_id, name, operating_hours, is_staffed, is_active) VALUES (?, ?, ?, ?, ?, 1, 1)`)
  .run(HANDOVER_ID, INST_ID, CAMPUS_ID, 'Central Library Security Desk', '08:00-22:00');

const storageMem = new Map<string, { buffer: Buffer; mimeType: string }>();
const AUTH_USERS: Record<string, { id: string; email: string; user_metadata: { full_name: string } }> = {
  'token-user-a': { id: USER_A_ID, email: 'alex@horizontech.edu', user_metadata: { full_name: 'Alex Rivera' } },
  'token-user-b': { id: USER_B_ID, email: 'maya@horizontech.edu', user_metadata: { full_name: 'Maya Lin' } },
};

function normalizeRow(table: string, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  const boolCols = ['is_active', 'is_suspended', 'email_verified', 'is_draft', 'hide_exact_location', 'has_private_clues', 'is_flagged', 'is_removed', 'is_primary', 'is_simulated', 'is_match', 'claimant_confirmed', 'finder_confirmed', 'claimant_completed', 'finder_completed', 'share_contact_with_other', 'is_read', 'email_sent', 'in_app_notifications', 'email_notifications', 'is_staffed'];
  for (const col of boolCols) {
    if (col in out && typeof out[col] === 'number') out[col] = out[col] === 1;
  }
  const jsonCols = ['colors', 'visible_features', 'missing_signals', 'keywords', 'output_summary', 'extracted_fields', 'messages'];
  for (const col of jsonCols) {
    if (col in out && typeof out[col] === 'string') {
      try { out[col] = JSON.parse(out[col] as string); } catch { /* noop */ }
    }
  }
  if (table === 'items') {
    out.campuses = db.prepare('SELECT id, name, code FROM campuses WHERE id = ?').get(row.campus_id as string) ?? null;
    out.item_images = db.prepare('SELECT * FROM item_images WHERE item_id = ?').all(row.id as string).map((r) => normalizeRow('item_images', r as Record<string, unknown>));
    out.item_attributes = db.prepare('SELECT * FROM item_attributes WHERE item_id = ?').all(row.id as string).map((r) => normalizeRow('item_attributes', r as Record<string, unknown>));
  }
  if (table === 'matches') {
    const lost = db.prepare('SELECT * FROM items WHERE id = ?').get(row.lost_item_id as string) as Record<string, unknown> | undefined;
    const found = db.prepare('SELECT * FROM items WHERE id = ?').get(row.found_item_id as string) as Record<string, unknown> | undefined;
    out.lost_item = lost ? normalizeRow('items', lost) : null;
    out.found_item = found ? normalizeRow('items', found) : null;
  }
  if (table === 'recovery_requests') {
    out.handover_locations = row.handover_location_id
      ? db.prepare('SELECT * FROM handover_locations WHERE id = ?').get(row.handover_location_id as string) ?? null
      : null;
    const m = db.prepare('SELECT id, lost_item_id, found_item_id, overall_score FROM matches WHERE id = ?').get(row.match_id as string) as Record<string, unknown> | undefined;
    out.matches = m ? normalizeRow('matches', m) : null;
    out.claimant = db.prepare('SELECT id, full_name, email, phone FROM profiles WHERE id = ?').get(row.claimant_id as string) ?? null;
    out.finder = db.prepare('SELECT id, full_name, email, phone FROM profiles WHERE id = ?').get(row.finder_id as string) ?? null;
  }
  if (table === 'verification_sessions') {
    out.matches = db.prepare('SELECT id, lost_item_id, found_item_id FROM matches WHERE id = ?').get(row.match_id as string) ?? null;
  }
  if (table === 'agent_runs') {
    out.agent_events = db.prepare('SELECT * FROM agent_events WHERE agent_run_id = ?').all(row.id as string);
  }
  return out;
}

function createQueryBuilder(table: string) {
  let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  let selectedCols: string[] | null = null;
  let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
  let upsertConflict = 'id';
  let ignoreDupes = false;
  const wheres: Array<{ col: string; op: string; val: unknown }> = [];
  let orRaw: string | null = null;
  let orderBy: { col: string; asc: boolean } | null = null;
  let limitVal: number | null = null;
  let headOnly = false;
  let wantCount = false;

  const sanitizeVal = (v: unknown) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (Array.isArray(v) || typeof v === 'object') return JSON.stringify(v);
    return v as string | number;
  };

  const applyFilters = (rows: Record<string, unknown>[]) => {
    let out = rows;
    for (const w of wheres) {
      if (w.op === 'eq') out = out.filter((r) => String(r[w.col]) === String(w.val) || (w.val === false && r[w.col] === 0) || (w.val === true && r[w.col] === 1));
      if (w.op === 'in') out = out.filter((r) => (w.val as unknown[]).map(String).includes(String(r[w.col])));
      if (w.op === 'ilike') {
        const needle = String(w.val).replace(/%/g, '').toLowerCase();
        out = out.filter((r) => String(r[w.col] ?? '').toLowerCase().includes(needle));
      }
    }
    if (orRaw) {
      const parts = orRaw.split(',');
      out = out.filter((r) =>
        parts.some((p) => {
          const [col, cmp, ...rest] = p.split('.');
          const val = rest.join('.');
          if (cmp === 'eq') return String(r[col]) === val;
          if (cmp === 'ilike') return String(r[col] ?? '').toLowerCase().includes(val.replace(/%/g, '').toLowerCase());
          return false;
        })
      );
    }
    if (orderBy) {
      out = [...out].sort((a, b) => {
        const av = a[orderBy!.col] as string | number;
        const bv = b[orderBy!.col] as string | number;
        if (av === bv) return 0;
        return orderBy!.asc ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
      });
    }
    if (limitVal !== null) out = out.slice(0, limitVal);
    return out;
  };

  const projectCols = (r: Record<string, unknown>) => {
    if (!selectedCols) return r;
    const out: Record<string, unknown> = {};
    for (const c of selectedCols) {
      if (c in r) out[c] = r[c];
    }
    return out;
  };

  const exec = () => {
    const now = new Date().toISOString();
    if (op === 'insert' || op === 'upsert') {
      const rows = Array.isArray(payload) ? payload : [payload!];
      const inserted: Record<string, unknown>[] = [];
      for (const r of rows) {
        const row: Record<string, unknown> = { id: r.id || crypto.randomUUID(), created_at: now, updated_at: now, ...r };
        const cols = Object.keys(row);
        const vals = cols.map((c) => sanitizeVal(row[c]));
        const placeholders = cols.map(() => '?').join(', ');
        if (op === 'upsert') {
          if (ignoreDupes) {
            db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(',')}) VALUES (${placeholders})`).run(...vals);
          } else {
            const updates = cols.filter((c) => c !== upsertConflict && c !== 'id').map((c) => `${c}=excluded.${c}`).join(', ');
            db.prepare(
              `INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders}) ON CONFLICT(${upsertConflict}) DO UPDATE SET ${updates}`
            ).run(...vals);
          }
        } else {
          db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${placeholders})`).run(...vals);
        }
        const saved = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(row.id as string) as Record<string, unknown> | undefined;
        if (saved) inserted.push(projectCols(normalizeRow(table, saved)));
      }
      return { data: inserted, error: null, count: inserted.length };
    }

    const allRows = (db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]).map((r) => normalizeRow(table, r));
    const matched = applyFilters(allRows);

    if (op === 'update') {
      const upd = payload as Record<string, unknown>;
      const cols = Object.keys(upd);
      for (const m of matched) {
        const setClause = cols.map((c) => `${c} = ?`).join(', ');
        db.prepare(`UPDATE ${table} SET ${setClause} WHERE id = ?`).run(...cols.map((c) => sanitizeVal(upd[c])), m.id as string);
      }
      const refreshed = matched.map((m) => projectCols(normalizeRow(table, db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(m.id as string) as Record<string, unknown>)));
      return { data: refreshed, error: null, count: refreshed.length };
    }

    if (op === 'delete') {
      for (const m of matched) {
        db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(m.id as string);
      }
      return { data: matched, error: null, count: matched.length };
    }

    return { data: headOnly ? null : matched.map(projectCols), error: null, count: wantCount ? matched.length : undefined };
  };

  const builder: Record<string, unknown> = {
    select(cols?: string, opts?: { count?: string; head?: boolean }) {
      if (cols && cols.trim() !== '*') {
        const topCols = cols
          .replace(/\([^)]*\)/g, '')
          .split(',')
          .map((s) => s.trim().split(':')[0].trim())
          .filter(Boolean);
        if (topCols.length > 0 && !topCols.includes('*')) {
          selectedCols = topCols;
          if (table === 'items') selectedCols.push('campuses', 'item_images', 'item_attributes');
          if (table === 'matches') selectedCols.push('lost_item', 'found_item');
          if (table === 'recovery_requests') selectedCols.push('handover_locations', 'matches', 'claimant', 'finder');
          if (table === 'verification_sessions') selectedCols.push('matches');
          if (table === 'agent_runs') selectedCols.push('agent_events');
        }
      }
      if (opts?.count) wantCount = true;
      if (opts?.head) headOnly = true;
      return builder;
    },
    insert(p: Record<string, unknown> | Record<string, unknown>[]) {
      op = 'insert';
      payload = p;
      return builder;
    },
    update(p: Record<string, unknown>) {
      op = 'update';
      payload = p;
      return builder;
    },
    upsert(p: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
      op = 'upsert';
      payload = p;
      if (opts?.onConflict) upsertConflict = opts.onConflict.split(',')[0].trim();
      if (opts?.ignoreDuplicates) ignoreDupes = true;
      return builder;
    },
    delete() {
      op = 'delete';
      return builder;
    },
    eq(col: string, val: unknown) { wheres.push({ col, op: 'eq', val }); return builder; },
    in(col: string, val: unknown[]) { wheres.push({ col, op: 'in', val }); return builder; },
    ilike(col: string, val: unknown) { wheres.push({ col, op: 'ilike', val }); return builder; },
    gte() { return builder; },
    lte() { return builder; },
    or(raw: string) { orRaw = raw; return builder; },
    order(col: string, opts?: { ascending?: boolean }) { orderBy = { col, asc: opts?.ascending !== false }; return builder; },
    limit(n: number) { limitVal = n; return builder; },
    range(from: number, to: number) { limitVal = to - from + 1; return builder; },
    single() {
      const res = exec();
      const first = Array.isArray(res.data) ? res.data[0] ?? null : null;
      return Promise.resolve({ data: first, error: first ? null : { message: 'Not found' } });
    },
    maybeSingle() {
      const res = exec();
      const first = Array.isArray(res.data) ? res.data[0] ?? null : null;
      return Promise.resolve({ data: first, error: null });
    },
    then(resolve: (v: unknown) => void) {
      resolve(exec());
    },
  };
  return builder;
}

const mockSupabaseAdmin = {
  auth: {
    async getUser(token: string) {
      const u = AUTH_USERS[token];
      return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'Invalid token' } };
    },
  },
  from: (table: string) => createQueryBuilder(table),
  storage: {
    from: () => ({
      async upload(storagePath: string, buffer: Buffer, opts: { contentType: string }) {
        storageMem.set(storagePath, { buffer, mimeType: opts.contentType });
        return { data: { path: storagePath }, error: null };
      },
      async createSignedUrl(storagePath: string) {
        return { data: { signedUrl: `http://127.0.0.1:4099/test-storage/${encodeURIComponent(storagePath)}` }, error: null };
      },
    }),
  },
};

vi.mock('../config/supabase.js', () => ({
  getSupabaseAdmin: () => mockSupabaseAdmin,
  getSupabasePublic: () => mockSupabaseAdmin,
  createUserSupabaseClient: () => mockSupabaseAdmin,
  SupabaseUnavailableError: class extends Error {},
}));

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

let aiProc: ChildProcess | null = null;
let appPromise: Promise<ReturnType<typeof import('../app.js').createApp>> | null = null;

async function waitForAiEngine(url: string) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch { /* waiting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Python AI Engine failed to start in E2E test');
}

describe('Findly AI — Full 18-Step End-to-End Integration Workflow', () => {
  beforeAll(async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8011';
    process.env.AI_SERVICE_SECRET = 'e2e-test-secret';
    process.env.DEMO_MODE = 'true';

    const pythonExe = path.join(ROOT_DIR, 'services', 'ai-engine', '.venv', 'Scripts', 'python.exe');
    aiProc = spawn(
      pythonExe,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8011'],
      {
        cwd: path.join(ROOT_DIR, 'services', 'ai-engine'),
        env: {
          ...process.env,
          AI_SERVICE_SECRET: 'e2e-test-secret',
          DEMO_MODE: 'true',
          DATABASE_URL: '',
        },
        stdio: 'ignore',
      }
    );
    await waitForAiEngine('http://127.0.0.1:8011');
    const mod = await import('../app.js');
    appPromise = Promise.resolve(mod.createApp());
  }, 60_000);

  afterAll(() => {
    if (aiProc) aiProc.kill();
    try { fs.unlinkSync(tmpDbPath); } catch { /* ignore */ }
  });

  it('executes complete lost -> found -> AI match -> verification -> QR recovery lifecycle', async () => {
    const app = await appPromise!;

    // 1. Register User A (Claimant) & User B (Finder)
    const pA = await request(app)
      .post('/api/v1/auth/profile')
      .set('Authorization', 'Bearer token-user-a')
      .send({ fullName: 'Alex Rivera', institutionId: INST_ID, campusId: CAMPUS_ID, preferredRole: 'student' });
    expect(pA.status).toBe(201);

    const pB = await request(app)
      .post('/api/v1/auth/profile')
      .set('Authorization', 'Bearer token-user-b')
      .send({ fullName: 'Maya Lin', institutionId: INST_ID, campusId: CAMPUS_ID, preferredRole: 'finder' });
    expect(pB.status).toBe(201);

    // 2. User A reports lost backpack with encrypted private clue
    const lostRes = await request(app)
      .post('/api/v1/items/lost')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        title: 'Navy Blue Herschel Classic Backpack',
        category: 'Backpack',
        description: 'Navy blue canvas backpack lost on 2nd floor of Central Library.',
        campusId: CAMPUS_ID,
        building: 'Central Library',
        color: 'Navy Blue',
        brand: 'Herschel',
        eventDate: '2026-12-08',
        eventTime: '10:00',
        privateClues: 'Small red rocket sticker inside the front pocket',
      });
    expect(lostRes.status).toBe(201);
    const lostItemId = lostRes.body.item.id;
    expect(lostRes.body.aiPipeline.ok).toBe(true);

    // 3. Upload PNG image to lost report
    const imgLostRes = await request(app)
      .post(`/api/v1/items/${lostItemId}/images`)
      .set('Authorization', 'Bearer token-user-a')
      .attach('images', TINY_PNG, { filename: 'lost.png', contentType: 'image/png' });
    expect(imgLostRes.status).toBe(201);
    expect(imgLostRes.body.images).toHaveLength(1);

    // 4. User B reports found matching backpack + negative decoy
    const foundRes = await request(app)
      .post('/api/v1/items/found')
      .set('Authorization', 'Bearer token-user-b')
      .send({
        title: 'Dark Blue Backpack Found near Central Library',
        category: 'Backpack',
        description: 'Dark blue backpack left near library turnstiles.',
        campusId: CAMPUS_ID,
        building: 'Central Library',
        color: 'Dark Blue',
        brand: 'Herschel',
        eventDate: '2026-12-08',
        eventTime: '12:00',
        privateObservations: 'Red rocket sticker inside front pocket',
      });
    expect(foundRes.status).toBe(201);
    const foundItemId = foundRes.body.item.id;

    // Negative decoy item (conflicting brand & category)
    const decoyRes = await request(app)
      .post('/api/v1/items/found')
      .set('Authorization', 'Bearer token-user-b')
      .send({
        title: 'Crimson JanSport Backpack',
        category: 'Backpack',
        description: 'Crimson red backpack found in cafeteria.',
        campusId: CAMPUS_ID,
        building: 'Cafeteria',
        color: 'Crimson Red',
        brand: 'JanSport',
      });
    expect(decoyRes.status).toBe(201);

    // 5. Verify Python AI Engine directly scores positive pair high and decoy rejected
    const matchEvalRes = await fetch('http://127.0.0.1:8011/api/v1/matching/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ai-secret': 'e2e-test-secret' },
      body: JSON.stringify({
        lost_item: lostRes.body.item,
        found_item: foundRes.body.item,
      }),
    });
    const evalJson = await matchEvalRes.json();
    expect(evalJson.overall_score).toBeGreaterThanOrEqual(0.75);
    expect(evalJson.recommendation).toBe('investigate');

    const decoyEvalRes = await fetch('http://127.0.0.1:8011/api/v1/matching/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ai-secret': 'e2e-test-secret' },
      body: JSON.stringify({
        lost_item: lostRes.body.item,
        found_item: decoyRes.body.item,
      }),
    });
    const decoyEvalJson = await decoyEvalRes.json();
    expect(decoyEvalJson.recommendation).toBe('reject');

    // Persist the verified candidate match record into SQLite (mirroring Python pgvector DB persistence)
    const matchId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO matches (id, institution_id, lost_item_id, found_item_id, status, overall_score, description_score, location_score, time_score, attribute_score, recommendation, ai_explanation, missing_signals, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'candidate', ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
    ).run(
      matchId,
      INST_ID,
      lostItemId,
      foundItemId,
      evalJson.overall_score,
      evalJson.description_score,
      evalJson.location_score,
      evalJson.time_score,
      evalJson.attribute_score,
      evalJson.recommendation,
      evalJson.explanation,
      new Date().toISOString(),
      new Date().toISOString()
    );

    // 6. Verify public discovery NEVER leaks private clues
    const discRes = await request(app)
      .get('/api/v1/items')
      .set('Authorization', 'Bearer token-user-b');
    expect(discRes.status).toBe(200);
    expect(JSON.stringify(discRes.body)).not.toContain('rocket sticker');

    // 7. Start verification (User A)
    const startVerif = await request(app)
      .post(`/api/v1/verification/${matchId}/start`)
      .set('Authorization', 'Bearer token-user-a');
    expect(startVerif.status).toBe(201);
    const sessionId = startVerif.body.session.id;
    const questionId = startVerif.body.questions[0].id;
    expect(JSON.stringify(startVerif.body.questions)).not.toContain('rocket');

    // 8. Negative verification: wrong answer rejected without disclosing answer
    const wrongAns = await request(app)
      .post(`/api/v1/verification/${sessionId}/answers`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ answers: [{ questionId, answer: 'Blue butterfly keychain on the outside' }] });
    expect(wrongAns.status).toBe(200);
    expect(wrongAns.body.feedback.status).toBe('in_progress');
    expect(wrongAns.body.feedback.attemptsRemaining).toBe(2);
    expect(JSON.stringify(wrongAns.body)).not.toContain('rocket');

    // 9. Positive verification: correct clue approved
    const rightAns = await request(app)
      .post(`/api/v1/verification/${sessionId}/answers`)
      .set('Authorization', 'Bearer token-user-a')
      .send({ answers: [{ questionId, answer: 'Small red rocket sticker inside the front pocket' }] });
    expect(rightAns.status).toBe(200);
    expect(rightAns.body.feedback.status).toBe('approved');

    // 10. Request campus handover + One-Time QR Handover verification
    const recReq = await request(app)
      .post(`/api/v1/recovery/${matchId}/request`)
      .set('Authorization', 'Bearer token-user-a')
      .send({
        handoverLocationId: HANDOVER_ID,
        proposedTime: new Date(Date.now() + 3600_000).toISOString(),
        shareContactWithOther: false,
      });
    expect(recReq.status).toBe(201);
    const recoveryId = recReq.body.recovery.id;

    const qrGen = await request(app)
      .post(`/api/v1/recovery/${recoveryId}/qr/generate`)
      .set('Authorization', 'Bearer token-user-a');
    expect(qrGen.status).toBe(200);
    expect(qrGen.body.qrToken).toMatch(/^FINDLY-QR-/);

    // Wrong QR token rejected
    const badQr = await request(app)
      .post(`/api/v1/recovery/${recoveryId}/qr/verify`)
      .set('Authorization', 'Bearer token-user-b')
      .send({ token: 'FINDLY-QR-INVALIDTOKEN1234' });
    expect(badQr.status).toBe(400);

    // Valid QR token completes recovery & updates items + match + notifications
    const goodQr = await request(app)
      .post(`/api/v1/recovery/${recoveryId}/qr/verify`)
      .set('Authorization', 'Bearer token-user-b')
      .send({ token: qrGen.body.qrToken });
    expect(goodQr.status).toBe(200);
    expect(goodQr.body.verified).toBe(true);
    expect(goodQr.body.recovery.status).toBe('completed');

    // Second use (replay) of the same QR token must be rejected
    const replayQr = await request(app)
      .post(`/api/v1/recovery/${recoveryId}/qr/verify`)
      .set('Authorization', 'Bearer token-user-b')
      .send({ token: qrGen.body.qrToken });
    expect(replayQr.status).toBe(400);
    expect(replayQr.body.error.code).toBe('QR_ALREADY_USED');

    // Verify match & item status updated in DB
    const matchRow = db.prepare('SELECT status FROM matches WHERE id = ?').get(matchId) as { status: string };
    const lostRow = db.prepare('SELECT status FROM items WHERE id = ?').get(lostItemId) as { status: string };
    expect(matchRow.status).toBe('completed');
    expect(lostRow.status).toBe('recovered');

    // Verify notifications persisted for both users
    const notifA = await request(app).get('/api/v1/notifications').set('Authorization', 'Bearer token-user-a');
    const notifB = await request(app).get('/api/v1/notifications').set('Authorization', 'Bearer token-user-b');
    expect(notifA.body.notifications.length).toBeGreaterThanOrEqual(2);
    expect(notifB.body.notifications.length).toBeGreaterThanOrEqual(1);

    // Verify Search by Image & Conversational Reporting & Campus Hotspots endpoints
    const visualSearch = await request(app)
      .post('/api/v1/items/search-by-image')
      .set('Authorization', 'Bearer token-user-a')
      .attach('image', TINY_PNG, { filename: 'query.png', contentType: 'image/png' });
    expect(visualSearch.status).toBe(200);
    expect(visualSearch.body.embeddingGenerated).toBe(true);

    const chatRes = await request(app)
      .post('/api/v1/items/conversational')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        reportType: 'lost',
        messages: [{ role: 'user', content: 'I lost my black Sony headphones in Central Library yesterday' }],
      });
    expect(chatRes.status).toBe(200);
    expect(chatRes.body.extractedFields.category).toBe('Electronics');

    const hotspotsRes = await request(app)
      .get('/api/v1/analytics/hotspots')
      .set('Authorization', 'Bearer token-user-a');
    expect(hotspotsRes.status).toBe(200);
    expect(hotspotsRes.body.hotspots[0].building).toBe('Central Library');
  }, 90_000);
});

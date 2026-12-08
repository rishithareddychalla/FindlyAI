import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { env, getIntegrationStatus } from '../config/env.js';

const { supabaseConfigured } = getIntegrationStatus();
const describeCloud = supabaseConfigured ? describe : describe.skip;

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

describeCloud('Findly AI — Live Supabase Two-User Cloud Integration Test', () => {
  it('executes full 20-step cloud workflow with two independent Supabase Auth accounts & RLS checks', async () => {
    const app = createApp();
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const anonA = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const anonB = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const suffix = crypto.randomUUID().slice(0, 8);
    const emailA = `cloud-claimant-${suffix}@horizontech.edu`;
    const emailB = `cloud-finder-${suffix}@horizontech.edu`;
    const password = `FindlyTest!${suffix}99`;

    // Ensure seeded institution & campus exist
    const { data: inst } = await admin.from('institutions').select('id').eq('slug', 'horizon-tech').single();
    const { data: campus } = await admin.from('campuses').select('id').eq('institution_id', inst!.id).limit(1).single();
    const { data: handover } = await admin.from('handover_locations').select('id').eq('campus_id', campus!.id).limit(1).single();

    // 1. Register User A & User B via Supabase Auth
    const createdA = await admin.auth.admin.createUser({ email: emailA, password, email_confirm: true });
    const createdB = await admin.auth.admin.createUser({ email: emailB, password, email_confirm: true });
    expect(createdA.error).toBeNull();
    expect(createdB.error).toBeNull();

    const userAId = createdA.data.user!.id;
    const userBId = createdB.data.user!.id;

    try {
      const signInA = await anonA.auth.signInWithPassword({ email: emailA, password });
      const signInB = await anonB.auth.signInWithPassword({ email: emailB, password });
      const tokenA = signInA.data.session!.access_token;
      const tokenB = signInB.data.session!.access_token;

      await request(app)
        .post('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ fullName: 'Cloud Claimant', institutionId: inst!.id, campusId: campus!.id, preferredRole: 'student' })
        .expect(201);

      await request(app)
        .post('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ fullName: 'Cloud Finder', institutionId: inst!.id, campusId: campus!.id, preferredRole: 'finder' })
        .expect(201);

      // 2. User A reports lost navy backpack
      const lostRes = await request(app)
        .post('/api/v1/items/lost')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          title: `Cloud Navy Backpack ${suffix}`,
          category: 'Backpack',
          description: 'Lost navy blue Herschel backpack in Central Library 2nd floor.',
          campusId: campus!.id,
          building: 'Central Library',
          color: 'Navy Blue',
          brand: 'Herschel',
          privateClues: 'Red rocket sticker inside front pocket',
        })
        .expect(201);

      const lostId = lostRes.body.item.id;

      // 3. Verify User B direct Supabase client query CANNOT read private_clues_encrypted
      const directClueAttempt = await anonB
        .from('items')
        .select('id, private_clues_encrypted')
        .eq('id', lostId)
        .maybeSingle();
      expect(directClueAttempt.error).not.toBeNull();

      // 4. Upload PNG image to Supabase Storage for Lost & Found items
      await request(app)
        .post(`/api/v1/items/${lostId}/images`)
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('images', TINY_PNG, { filename: 'lost.png', contentType: 'image/png' })
        .expect(201);

      const foundRes = await request(app)
        .post('/api/v1/items/found')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          title: `Cloud Dark Blue Backpack ${suffix}`,
          category: 'Backpack',
          description: 'Found dark blue Herschel backpack outside Central Library turnstiles.',
          campusId: campus!.id,
          building: 'Central Library',
          color: 'Dark Blue',
          brand: 'Herschel',
          privateObservations: 'Red rocket sticker inside front pouch',
        })
        .expect(201);

      const foundId = foundRes.body.item.id;

      await request(app)
        .post(`/api/v1/items/${foundId}/images`)
        .set('Authorization', `Bearer ${tokenB}`)
        .attach('images', TINY_PNG, { filename: 'found.png', contentType: 'image/png' })
        .expect(201);

      // 5. Verify match persisted via pgvector & AI pipeline
      const matchesRes = await request(app)
        .get('/api/v1/matches')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      const targetMatch = matchesRes.body.matches.find(
        (m: { lost_item_id: string; found_item_id: string }) =>
          m.lost_item_id === lostId && m.found_item_id === foundId
      );
      expect(targetMatch).toBeDefined();

      // 6. Verification flow: wrong answer rejected, right answer approved
      const startVerif = await request(app)
        .post(`/api/v1/verification/${targetMatch.id}/start`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(201);

      const sessionId = startVerif.body.session.id;
      const questionId = startVerif.body.questions[0].id;

      const wrongRes = await request(app)
        .post(`/api/v1/verification/${sessionId}/answers`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ answers: [{ questionId, answer: 'Green keychain outside' }] })
        .expect(200);
      expect(wrongRes.body.feedback.status).toBe('in_progress');

      const rightRes = await request(app)
        .post(`/api/v1/verification/${sessionId}/answers`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ answers: [{ questionId, answer: 'Red rocket sticker inside front pocket' }] })
        .expect(200);
      expect(rightRes.body.feedback.status).toBe('approved');

      // 7. Recovery + One-Time QR generation + verify + replay rejection
      const recRes = await request(app)
        .post(`/api/v1/recovery/${targetMatch.id}/request`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          handoverLocationId: handover?.id ?? null,
          proposedTime: new Date(Date.now() + 3600_000).toISOString(),
        })
        .expect(201);

      const qrRes = await request(app)
        .post(`/api/v1/recovery/${recRes.body.recovery.id}/qr/generate`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      await request(app)
        .post(`/api/v1/recovery/${recRes.body.recovery.id}/qr/verify`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ token: qrRes.body.qrToken })
        .expect(200);

      // Replay must fail
      await request(app)
        .post(`/api/v1/recovery/${recRes.body.recovery.id}/qr/verify`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ token: qrRes.body.qrToken })
        .expect(400);
    } finally {
      await admin.auth.admin.deleteUser(userAId);
      await admin.auth.admin.deleteUser(userBId);
    }
  }, 120_000);
});

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { decryptSensitiveText, encryptSensitiveText } from '../utils/crypto.js';
import { validateImageMagicBytes } from '../utils/fileValidation.js';

describe('Security, Crypto & API Contract Tests', () => {
  const app = createApp();

  it('validates image magic bytes and rejects spoofed non-image uploads', () => {
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const spoofedHtml = Buffer.from('<script>alert(1)</script>');

    expect(validateImageMagicBytes(validPng, 'image/png')).toBe(true);
    expect(validateImageMagicBytes(validJpeg, 'image/jpeg')).toBe(true);
    expect(validateImageMagicBytes(spoofedHtml, 'image/png')).toBe(false);
    expect(validateImageMagicBytes(validPng, 'image/jpeg')).toBe(false);
  });

  it('encrypts and decrypts private ownership clues safely', () => {
    const clue = 'Small red rocket sticker inside the front pocket';
    const encrypted = encryptSensitiveText(clue);
    expect(encrypted).not.toContain('rocket');
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptSensitiveText(encrypted)).toBe(clue);
  });

  it('supports key rotation via PRIVATE_CLUE_PREVIOUS_KEY and rejects tampered ciphertexts', async () => {
    const prevEnvKey = process.env.PRIVATE_CLUE_ENCRYPTION_KEY;
    const prevPrevKey = process.env.PRIVATE_CLUE_PREVIOUS_KEY;
    const { env } = await import('../config/env.js');
    const origCurrent = env.PRIVATE_CLUE_ENCRYPTION_KEY;
    const origPrevious = env.PRIVATE_CLUE_PREVIOUS_KEY;

    try {
      env.PRIVATE_CLUE_ENCRYPTION_KEY = 'old-rotation-key-material-111';
      env.PRIVATE_CLUE_PREVIOUS_KEY = '';
      const ciphertextFromOldKey = encryptSensitiveText('Blue sticker under laptop');

      // Rotate primary key while keeping old key in PRIVATE_CLUE_PREVIOUS_KEY
      env.PRIVATE_CLUE_ENCRYPTION_KEY = 'new-rotation-key-material-222';
      env.PRIVATE_CLUE_PREVIOUS_KEY = 'old-rotation-key-material-111';

      expect(decryptSensitiveText(ciphertextFromOldKey)).toBe('Blue sticker under laptop');

      const ciphertextFromNewKey = encryptSensitiveText('Engraved initials RK');
      expect(decryptSensitiveText(ciphertextFromNewKey)).toBe('Engraved initials RK');
      expect(decryptSensitiveText(`v2:${ciphertextFromNewKey}`)).toBe('Engraved initials RK');

      // Tampering with encrypted payload must throw, never fall back to raw ciphertext
      const [iv, tag, data] = ciphertextFromNewKey.split(':');
      const tampered = `${iv}:${tag}:${Buffer.from('tampered-payload').toString('base64')}`;
      expect(() => decryptSensitiveText(tampered)).toThrow();
    } finally {
      env.PRIVATE_CLUE_ENCRYPTION_KEY = origCurrent;
      env.PRIVATE_CLUE_PREVIOUS_KEY = origPrevious;
      if (prevEnvKey === undefined) delete process.env.PRIVATE_CLUE_ENCRYPTION_KEY;
      else process.env.PRIVATE_CLUE_ENCRYPTION_KEY = prevEnvKey;
      if (prevPrevKey === undefined) delete process.env.PRIVATE_CLUE_PREVIOUS_KEY;
      else process.env.PRIVATE_CLUE_PREVIOUS_KEY = prevPrevKey;
    }
  });

  it('rejects unauthenticated access to protected endpoints', async () => {
    const endpoints = [
      { method: 'get', path: '/api/v1/items' },
      { method: 'post', path: '/api/v1/items/lost' },
      { method: 'get', path: '/api/v1/matches' },
      { method: 'get', path: '/api/v1/notifications' },
      { method: 'get', path: '/api/v1/dashboard/admin' },
      { method: 'get', path: '/api/v1/admin/audit-logs' },
    ] as const;

    for (const ep of endpoints) {
      const res = await request(app)[ep.method](ep.path);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('serves OpenAPI specification JSON', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.paths['/items/lost']).toBeDefined();
  });

  it('returns public stats safely even when Supabase is unconfigured', async () => {
    const res = await request(app).get('/api/v1/dashboard/public-stats');
    expect(res.status).toBe(200);
    expect(res.body.stats).toBeDefined();
    expect(typeof res.body.stats.totalLostReports).toBe('number');
  });

  it('returns structured 404 for unknown endpoints', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

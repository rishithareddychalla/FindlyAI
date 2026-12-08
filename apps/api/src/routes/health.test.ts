import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

describe('Health endpoint', () => {
  it('returns service metadata and integration status', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('findly-api');
    expect(res.body.status).toBe('ok');
    expect(res.body.integrations).toBeDefined();
  });
});

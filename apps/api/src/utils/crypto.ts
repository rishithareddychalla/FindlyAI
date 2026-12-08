import crypto from 'crypto';
import { env } from '../config/env.js';

function getAesKey(): Buffer {
  const raw = env.PRIVATE_CLUE_ENCRYPTION_KEY;
  if (!raw || raw.includes('replace-with')) {
    // Derive deterministic dev-only key from AI_SERVICE_SECRET or fallback only in dev/test
    // In production, PRIVATE_CLUE_ENCRYPTION_KEY must be configured.
    if (env.NODE_ENV === 'production') {
      throw new Error('PRIVATE_CLUE_ENCRYPTION_KEY must be set in production.');
    }
    return crypto.createHash('sha256').update(env.AI_SERVICE_SECRET || 'findly-dev-clue-key').digest();
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSensitiveText(plaintext: string): string {
  const key = getAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSensitiveText(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    return ciphertext;
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getAesKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

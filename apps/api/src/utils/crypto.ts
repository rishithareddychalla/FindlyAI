import crypto from 'crypto';
import { env } from '../config/env.js';

function deriveAesKey(raw: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

function getPrimaryAesKey(): Buffer {
  const raw = env.PRIVATE_CLUE_ENCRYPTION_KEY;
  if (!raw || raw.includes('replace-with')) {
    if (env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)) {
      throw new Error('PRIVATE_CLUE_ENCRYPTION_KEY must be set in production.');
    }
    return crypto.createHash('sha256').update(env.AI_SERVICE_SECRET || 'findly-dev-clue-key').digest();
  }
  return deriveAesKey(raw);
}

function getDecryptionCandidateKeys(): Buffer[] {
  const keys = [getPrimaryAesKey()];
  const prev = env.PRIVATE_CLUE_PREVIOUS_KEY;
  if (prev && !prev.includes('replace-with')) {
    const prevKey = deriveAesKey(prev);
    if (!prevKey.equals(keys[0])) {
      keys.push(prevKey);
    }
  }
  return keys;
}

function decryptWithKey(ivB64: string, tagB64: string, dataB64: string, key: Buffer): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function encryptSensitiveText(plaintext: string): string {
  const key = getPrimaryAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSensitiveText(ciphertext: string): string {
  if (!ciphertext) {
    return ciphertext;
  }

  const parts = ciphertext.split(':');
  let ivB64: string;
  let tagB64: string;
  let dataB64: string;

  if (parts.length === 4 && parts[0] === 'v2') {
    [, ivB64, tagB64, dataB64] = parts;
  } else if (parts.length === 3) {
    [ivB64, tagB64, dataB64] = parts;
  } else {
    return ciphertext;
  }

  const keys = getDecryptionCandidateKeys();
  let lastError: unknown;
  for (const key of keys) {
    try {
      return decryptWithKey(ivB64, tagB64, dataB64, key);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to decrypt sensitive text.');
}

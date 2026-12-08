import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, getIntegrationStatus } from './env.js';

let adminClient: SupabaseClient | null = null;
let publicClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  const status = getIntegrationStatus();
  if (!status.supabaseConfigured) {
    throw new SupabaseUnavailableError(
      'Supabase is not configured. Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in .env.'
    );
  }
  if (!adminClient) {
    adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

export function getSupabasePublic(): SupabaseClient {
  const status = getIntegrationStatus();
  if (!status.supabaseConfigured) {
    throw new SupabaseUnavailableError(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env.'
    );
  }
  if (!publicClient) {
    publicClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return publicClient;
}

export function createUserSupabaseClient(accessToken: string): SupabaseClient {
  const status = getIntegrationStatus();
  if (!status.supabaseConfigured) {
    throw new SupabaseUnavailableError(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env.'
    );
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export class SupabaseUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'SERVICE_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'SupabaseUnavailableError';
  }
}

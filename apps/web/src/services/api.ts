import { supabase } from '@/lib/supabase';

const API_BASE =
  (import.meta.env.VITE_API_URL as string) ||
  (import.meta.env.PROD ? '/api/v1' : 'http://localhost:4000/api/v1');

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!options.skipAuth) {
    const token = await getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errObj = payload?.error ?? {};
    throw new ApiError(
      errObj.message || `Request failed with status ${res.status}`,
      res.status,
      errObj.code || 'API_ERROR',
      errObj.details
    );
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string, opts?: { skipAuth?: boolean }) => apiRequest<T>(path, { method: 'GET', ...opts }),
  post: <T>(path: string, body?: unknown, opts?: { skipAuth?: boolean }) =>
    apiRequest<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
      ...opts,
    }),
  patch: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
};

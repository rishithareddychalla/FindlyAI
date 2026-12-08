import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  DATABASE_URL: z.string().optional().default(''),
  AI_SERVICE_URL: z
    .string()
    .optional()
    .default(
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/ai`
        : process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL}/ai`
          : 'http://localhost:8000'
    ),
  AI_SERVICE_SECRET: z.string().optional().default(''),
  PRIVATE_CLUE_ENCRYPTION_KEY: z.string().optional().default(''),
  PRIVATE_CLUE_PREVIOUS_KEY: z.string().optional().default(''),
  RESEND_API_KEY: z.string().optional().default(''),
  RESEND_FROM_EMAIL: z.string().default('Findly AI <notifications@findly.example.com>'),
  DEMO_MODE: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

export const env = parsed.data;

export function getIntegrationStatus() {
  const isPlaceholder = (val: string) =>
    !val || val.includes('your-project') || val.includes('your-supabase') || val.includes('replace-with');

  return {
    supabaseConfigured:
      !isPlaceholder(env.SUPABASE_URL) &&
      !isPlaceholder(env.SUPABASE_ANON_KEY) &&
      !isPlaceholder(env.SUPABASE_SERVICE_ROLE_KEY),
    aiSecretConfigured: !isPlaceholder(env.AI_SERVICE_SECRET),
    resendConfigured: Boolean(env.RESEND_API_KEY) && !isPlaceholder(env.RESEND_API_KEY),
    clueEncryptionConfigured: Boolean(env.PRIVATE_CLUE_ENCRYPTION_KEY) && !isPlaceholder(env.PRIVATE_CLUE_ENCRYPTION_KEY),
    demoMode: env.DEMO_MODE,
  };
}

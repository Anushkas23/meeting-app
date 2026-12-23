import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env if present (supports running from workspace root or server/)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  PUBLIC_ORIGIN: z
    .string()
    .trim()
    .url('PUBLIC_ORIGIN must be a valid URL (e.g. http://localhost:5173).')
    .transform((val) => val.replace(/\/+$/, ''))
    .default('http://localhost:5173'),
  MONGODB_URI: z
    .string()
    .trim()
    .min(1, 'MONGODB_URI is required to connect to MongoDB.'),
  MEETING_EXPIRY_HOURS: z.coerce.number().positive().max(24 * 30).default(24),
  DISCONNECT_GRACE_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
  STUN_URL: z.string().trim().default('stun:stun.l.google.com:19302'),
  TURN_PROVIDER: z.enum(['', 'cloudflare']).default(''),
  TURN_KEY_ID: z.string().trim().default(''),
  TURN_API_KEY: z.string().trim().default(''),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function loadEnv(overrides?: Partial<Record<string, string>>): AppEnv {
  const raw = {
    ...process.env,
    ...overrides,
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  const data = parsed.data;
  if (data.TURN_PROVIDER === 'cloudflare' && (!data.TURN_KEY_ID || !data.TURN_API_KEY)) {
    throw new Error(
      'Invalid environment configuration:\n  - TURN_KEY_ID and TURN_API_KEY are required when TURN_PROVIDER is "cloudflare".',
    );
  }

  return data;
}

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = loadEnv();
  }
  return cachedEnv;
}

export function setEnvForTesting(env: AppEnv): void {
  cachedEnv = env;
}

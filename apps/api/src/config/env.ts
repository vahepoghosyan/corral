import { hostname } from 'node:os';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Public URL of the app (used in password-reset links). */
  APP_URL: z.string().url().default('http://localhost:8080'),
  /** Identifies this replica in logs and health output. Defaults to the container hostname. */
  INSTANCE_ID: z.string().min(1).default(hostname()),

  DATABASE_URL: z.string().min(1),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  REDIS_URL: z.string().min(1),

  /** Reverse proxies in front of the API (nginx in compose = 1). 0 when the API is exposed directly. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),

  FILES_DIR: z.string().min(1).default('/data/files'),

  SESSION_COOKIE_NAME: z.string().min(1).default('sid'),
  /** Session lifetime when "keep me signed in" is checked. */
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_SECURE: bool.default(false),

  SMTP_HOST: z.string().default('mailpit'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  MAIL_FROM: z.string().default('Corral <no-reply@corral.local>'),

  SEED_DEMO: bool.default(false),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return result.data;
}

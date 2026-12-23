import { z } from 'zod';
import { sessionSecret } from './session-secret.ts';

const blank = z.string().trim().optional().transform((v) => v || undefined);

const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is missing. Copy .env.example to .env.'),
  SESSION_SECRET: z.string('SESSION_SECRET is missing.').min(32, 'SESSION_SECRET needs at least 32 characters.'),
  /** For the live updates. LISTEN needs a direct connection, not a pooled one. */
  DATABASE_URL_UNPOOLED: blank,
  WEB_ORIGIN: z.url().default('http://localhost:3000').transform((u) => new URL(u).origin),
  PORT: z.coerce.number().int().default(4000),
  /** Set by Vercel. Each new instance would otherwise print every route. */
  VERCEL: blank,
  MODEL_BASE_URL: blank,
  MODEL_API_KEY: blank,
  MODEL_NAME: blank,
  REMINDER_WEBHOOK_URL: blank,
  REMINDER_WEBHOOK_SECRET: blank,
});
export type Config = z.output<typeof schema>;
export const CONFIG = Symbol('CONFIG');

export function readConfig(source: NodeJS.ProcessEnv = process.env): Config {
  // Vercel knows its own address, so WEB_ORIGIN is only needed with another host or a custom domain.
  const known = source.VERCEL_PROJECT_PRODUCTION_URL && `https://${source.VERCEL_PROJECT_PRODUCTION_URL}`;
  const result = schema.safeParse({ ...source, WEB_ORIGIN: source.WEB_ORIGIN || known || undefined, SESSION_SECRET: sessionSecret(source) });
  if (!result.success) throw new Error(`Invalid environment:\n${result.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  const { MODEL_API_KEY, MODEL_BASE_URL, MODEL_NAME, REMINDER_WEBHOOK_URL, REMINDER_WEBHOOK_SECRET } = result.data;
  if ([MODEL_API_KEY, MODEL_BASE_URL, MODEL_NAME].filter(Boolean).length % 3 !== 0) throw new Error('Set MODEL_BASE_URL, MODEL_API_KEY and MODEL_NAME together, or none of them.');
  if (REMINDER_WEBHOOK_URL && !REMINDER_WEBHOOK_SECRET) throw new Error('REMINDER_WEBHOOK_SECRET is required with REMINDER_WEBHOOK_URL.');
  return result.data;
}

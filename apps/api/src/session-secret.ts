import { hkdfSync } from 'node:crypto';

/**
 * The key that signs sessions. SESSION_SECRET always wins.
 * On Vercel it may be left out: the key then comes from the database password, which is random there,
 * so there is one secret less to copy by hand. Elsewhere it is required, because a local password can be easy to guess.
 */
export function sessionSecret(source: NodeJS.ProcessEnv): string | undefined {
  if (source.SESSION_SECRET) return source.SESSION_SECRET;
  if (!source.VERCEL || !source.DATABASE_URL) return undefined;
  let password = '';
  try {
    password = decodeURIComponent(new URL(source.DATABASE_URL).password);
  } catch {
    return undefined;
  }
  if (password.length < 12) return undefined;
  return Buffer.from(hkdfSync('sha256', password, 'antesala', 'session signing key', 32)).toString('hex');
}

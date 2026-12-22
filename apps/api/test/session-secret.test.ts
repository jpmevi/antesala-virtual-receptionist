import { describe, expect, it } from 'vitest';
import { sessionSecret } from '../src/session-secret.ts';

const url = 'postgresql://owner:npg_abcdefghijkl@host.example/db';
const read = (env: Record<string, string>) => sessionSecret(env as unknown as NodeJS.ProcessEnv);

describe('the session key', () => {
  it('uses SESSION_SECRET when there is one', () => expect(read({ SESSION_SECRET: 'mine', VERCEL: '1', DATABASE_URL: url })).toBe('mine'));
  it('comes from the database password on Vercel, and changes with it', () => {
    const key = read({ VERCEL: '1', DATABASE_URL: url })!;
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(read({ VERCEL: '1', DATABASE_URL: url.replace('host.', 'pooled.') })).toBe(key);
    expect(read({ VERCEL: '1', DATABASE_URL: url.replace('npg_a', 'npg_b') })).not.toBe(key);
  });
  it('is never made up from a weak password or outside Vercel', () => {
    expect(read({ DATABASE_URL: url })).toBeUndefined();
    expect(read({ VERCEL: '1', DATABASE_URL: 'postgresql://a:short@host/db' })).toBeUndefined();
    expect(read({ VERCEL: '1', DATABASE_URL: 'nonsense' })).toBeUndefined();
  });
});

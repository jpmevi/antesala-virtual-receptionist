import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export type Database = NodePgDatabase<typeof schema>;
export const POOL = Symbol('POOL');
export const DB = Symbol('DB');

/** `require` already checks the certificate in this driver. Saying so by its name avoids a warning on every start. */
export const verified = (url: string) => url.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)\b/, '$1verify-full');

export const createPool = (connectionString: string, max = 10) => new Pool({ connectionString: verified(connectionString), max, idleTimeoutMillis: 20_000 });
export const createDb = (pool: Pool): Database => drizzle(pool, { schema });

/** PostgreSQL's code for "this row breaks an exclusion rule": two appointments at the same time. */
export function isOverlap(error: unknown): boolean {
  const e = error as { code?: string; cause?: unknown };
  return e?.code === '23P01' || (e?.cause !== undefined && isOverlap(e.cause));
}

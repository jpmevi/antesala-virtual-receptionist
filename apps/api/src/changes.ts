import { sql } from 'drizzle-orm';
import type { Database } from './database.ts';

export interface Change {
  businessId: string;
  type: 'appointment' | 'conversation' | 'business';
  id: string;
}

export const CHANNEL = 'antesala_changes';

/** Call it inside the transaction that makes the change: PostgreSQL delivers it only if that one is saved. */
export const announce = (db: Pick<Database, 'execute'>, change: Change) => db.execute(sql`select pg_notify(${CHANNEL}, ${JSON.stringify(change)})`);

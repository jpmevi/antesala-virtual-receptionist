import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { lt, sql } from 'drizzle-orm';
import { CONFIG, type Config } from '../config.ts';
import { DB, type Database } from '../database.ts';
import { rateLimits } from '../schema.ts';
import { Problem } from './errors.ts';

/** Counts requests in PostgreSQL, so the limit holds when several instances run. */
@Injectable()
export class Limits {
  constructor(@Inject(DB) private readonly db: Database, @Inject(CONFIG) private readonly config: Config) {}

  async use(action: string, who: string, max: number, seconds: number) {
    const key = `${action}:${createHmac('sha256', this.config.SESSION_SECRET).update(who).digest('hex').slice(0, 32)}`;
    const windowStart = new Date(Math.floor(Date.now() / (seconds * 1000)) * seconds * 1000);
    const [row] = await this.db
      .insert(rateLimits)
      .values({ key, windowStart })
      .onConflictDoUpdate({ target: [rateLimits.key, rateLimits.windowStart], set: { hits: sql`${rateLimits.hits} + 1` } })
      .returning({ hits: rateLimits.hits });
    if (row!.hits > max) throw new Problem('too_many');
  }

  clean = () => this.db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(Date.now() - 86_400_000)));
}

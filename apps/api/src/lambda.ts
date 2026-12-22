import type { ScheduledHandler } from 'aws-lambda';
import { sql } from 'drizzle-orm';
import { createDb, createPool } from './database.ts';
import { logSender, sendDueReminders, webhookSender } from './reminders.ts';

/** Kept between runs, so a warm function reuses its connection. */
let pool: ReturnType<typeof createPool> | undefined;

/** Runs every five minutes from EventBridge. Sends reminders and removes expired demo data. */
export const handler: ScheduledHandler = async () => {
  const { DATABASE_URL, REMINDER_WEBHOOK_URL, REMINDER_WEBHOOK_SECRET } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is missing');
  pool ??= createPool(DATABASE_URL, 1);
  const db = createDb(pool);
  const send = REMINDER_WEBHOOK_URL && REMINDER_WEBHOOK_SECRET ? webhookSender(REMINDER_WEBHOOK_URL, REMINDER_WEBHOOK_SECRET) : logSender;
  const result = await sendDueReminders(db, send);
  const removed = await db.execute(sql`delete from businesses where expires_at < now()`);
  console.log(JSON.stringify({ ...result, expired: removed.rowCount }));
};

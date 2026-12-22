import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { Database } from './database.ts';
import { announce } from './changes.ts';
import { sayDay, sayTime } from './brain/say.ts';
import type { Business } from '@antesala/contracts';
import { appointments, businesses, reminders, services } from './schema.ts';

export interface ReminderMessage {
  id: string;
  to: string;
  text: string;
}
export type Send = (message: ReminderMessage) => Promise<void>;

const MAX_ATTEMPTS = 3;
const BATCH = 25;

/** Posts each reminder to your own SMS or chat provider, signed so it can check where it came from. */
export function webhookSender(url: string, secret: string): Send {
  return async (message) => {
    const body = JSON.stringify(message);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Antesala-Signature': createHmac('sha256', secret).update(body).digest('hex'), 'Idempotency-Key': message.id },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`The provider answered ${response.status}`);
  };
}

/** Without a provider, reminders are marked as sent and only their id is logged. */
export const logSender: Send = async ({ id }) => console.log(`Reminder ${id} is ready. Set REMINDER_WEBHOOK_URL to deliver it.`);

/**
 * Sends what is due. Rows are taken with SKIP LOCKED, so two runs at the same time never pick the same reminder.
 */
export async function sendDueReminders(db: Database, send: Send, now = new Date()): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  for (let i = 0; i < BATCH; i++) {
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ reminder: reminders, appointment: appointments, business: businesses, service: services.name })
        .from(reminders)
        .innerJoin(appointments, eq(appointments.id, reminders.appointmentId))
        .innerJoin(businesses, eq(businesses.id, appointments.businessId))
        .innerJoin(services, eq(services.id, appointments.serviceId))
        .where(and(eq(reminders.status, 'pending'), eq(appointments.status, 'booked'), sql`${reminders.dueAt} <= ${now.toISOString()}`))
        .orderBy(reminders.dueAt)
        .limit(1)
        .for('update', { of: reminders, skipLocked: true });
      if (!row) return true;
      const { reminder, appointment, business } = row;
      const start = appointment.startsAt.toISOString();
      const b = { ...business, staff: [], services: [] } as unknown as Business;
      const text = business.locale === 'es'
        ? `${business.name}: te esperamos ${sayDay(b, start, now)} a las ${sayTime(b, start)} para ${row.service.toLowerCase()}. Código ${appointment.code}.`
        : `${business.name}: we expect you ${sayDay(b, start, now)} at ${sayTime(b, start)} for your ${row.service.toLowerCase()}. Code ${appointment.code}.`;
      const attempts = reminder.attempts + 1;
      try {
        await send({ id: reminder.id, to: appointment.customerPhone, text });
        await tx.update(reminders).set({ status: 'sent', sentAt: now, attempts }).where(eq(reminders.id, reminder.id));
        result.sent++;
      } catch (error) {
        console.error(`Reminder ${reminder.id} failed (attempt ${attempts})`, (error as Error).message);
        const retryAt = DateTime.fromJSDate(now).plus({ minutes: 5 * attempts }).toJSDate();
        await tx.update(reminders).set(attempts >= MAX_ATTEMPTS ? { status: 'failed', attempts } : { attempts, dueAt: retryAt }).where(eq(reminders.id, reminder.id));
        result.failed++;
      }
      await announce(tx, { businessId: business.id, type: 'appointment', id: appointment.id });
      return false;
    });
    if (done) break;
  }
  return result;
}

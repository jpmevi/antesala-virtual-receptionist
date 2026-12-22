import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, lt } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { Appointment, AppointmentSource, Slot } from '@antesala/contracts';
import type { BookingResult, CancelResult, TimeSearch } from '../brain/state.ts';
import { announce } from '../changes.ts';
import { DB, isOverlap, type Database } from '../database.ts';
import { Problem } from '../http/errors.ts';
import { fitsHours, freeSlots, suggest } from '../scheduling/availability.ts';
import { appointments, reminders, services } from '../schema.ts';
import { newCode, type LoadedBusiness } from './businesses.ts';

const REMIND_HOURS = 24;
const SEARCH_DAYS = 14;
const digits = (phone: string) => phone.replace(/\D/g, '').slice(-8);

export interface NewBooking {
  slot: Slot;
  serviceId: string;
  name: string;
  phone: string;
  source: AppointmentSource;
  conversationId?: string;
}

@Injectable()
export class Calendar {
  constructor(@Inject(DB) private readonly db: Database) {}

  async between(businessId: string, from: Date, to: Date): Promise<Appointment[]> {
    const rows = await this.query()
      .where(and(eq(appointments.businessId, businessId), eq(appointments.status, 'booked'), lt(appointments.startsAt, to), gt(appointments.endsAt, from)))
      .orderBy(asc(appointments.startsAt))
      .limit(500);
    return rows.map(toAppointment);
  }

  async one(businessId: string, id: string): Promise<Appointment> {
    const [row] = await this.query().where(and(eq(appointments.businessId, businessId), eq(appointments.id, id)));
    if (!row) throw new Problem('not_found');
    return toAppointment(row);
  }

  private query() {
    return this.db.select({ appointment: appointments, reminder: reminders }).from(appointments).leftJoin(reminders, eq(reminders.appointmentId, appointments.id)).$dynamic();
  }

  /** Looks on the day that was asked for, then on the following days. */
  async search({ business, services: offered }: LoadedBusiness, { serviceId, day, part, time }: TimeSearch, now = new Date()): Promise<{ slots: Slot[]; exact: boolean }> {
    const service = offered.find((s) => s.id === serviceId);
    if (!service?.staffIds.length) return { slots: [], exact: false };
    const today = DateTime.fromJSDate(now, { zone: business.timeZone }).startOf('day');
    const asked = day ? DateTime.fromISO(day, { zone: business.timeZone }) : null;
    const first = asked?.isValid && asked >= today ? asked : today;
    const days = Array.from({ length: SEARCH_DAYS }, (_, i) => first.plus({ days: i }).toISODate()!);
    const busy = await this.db
      .select({ staffId: appointments.staffId, start: appointments.startsAt, end: appointments.endsAt })
      .from(appointments)
      .where(and(
        eq(appointments.businessId, business.id), eq(appointments.status, 'booked'), inArray(appointments.staffId, service.staffIds),
        lt(appointments.startsAt, first.plus({ days: SEARCH_DAYS }).toJSDate()), gt(appointments.endsAt, first.toJSDate()),
      ));
    const all = freeSlots({ timeZone: business.timeZone, hours: business.hours, staffIds: service.staffIds, minutes: service.minutes, busy, days, now });
    const minuteOf = (slot: Slot) => {
      const local = DateTime.fromISO(slot.start, { zone: business.timeZone });
      return local.hour * 60 + local.minute;
    };
    const dayOf = (slot: Slot) => DateTime.fromISO(slot.start, { zone: business.timeZone }).toISODate();
    const inPart = (slot: Slot) => !part || (part === 'morning' ? minuteOf(slot) < 720 : minuteOf(slot) >= 720);
    const wanted = all.filter((s) => inPart(s) && (!day || dayOf(s) === day));

    if (time !== null && time !== undefined) {
      const hit = wanted.find((s) => minuteOf(s) === time);
      if (hit) return { slots: [hit], exact: true };
      const near = first.plus({ minutes: time }).toUTC().toISO()!;
      const pool = wanted.length ? wanted : all;
      return { slots: suggest(pool, { near }), exact: false };
    }
    if (wanted.length) {
      const nearest = dayOf(wanted[0]!);
      const sameDay = wanted.filter((s) => dayOf(s) === nearest);
      return { slots: suggest(day || part ? sameDay : wanted.slice(0, 40)), exact: true };
    }
    return { slots: suggest(all, { near: first.plus({ hours: part === 'afternoon' ? 15 : 9 }).toUTC().toISO()! }), exact: false };
  }

  /**
   * Books a time. The database has the last word: if two people confirm the same slot at once,
   * its exclusion rule lets only one through and the other gets `taken`.
   */
  async book({ business, services: offered }: LoadedBusiness, { slot, serviceId, name, phone, source, conversationId }: NewBooking, now = new Date()): Promise<(BookingResult & { ok: false }) | { ok: true; code: string; slot: Slot; id: string }> {
    const service = offered.find((s) => s.id === serviceId);
    const start = new Date(slot.start);
    if (!service?.staffIds.includes(slot.staffId)) return { ok: false, reason: 'closed' };
    if (start <= now || !fitsHours(business.hours, business.timeZone, start, service.minutes)) return { ok: false, reason: 'closed' };
    const end = new Date(start.getTime() + service.minutes * 60_000);
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = newCode(name);
      try {
        const id = await this.db.transaction(async (tx) => {
          const [row] = await tx
            .insert(appointments)
            .values({ code, businessId: business.id, staffId: slot.staffId, serviceId, conversationId, customerName: name, customerPhone: phone, startsAt: start, endsAt: end, source })
            .onConflictDoNothing({ target: [appointments.businessId, appointments.code] })
            .returning({ id: appointments.id });
          if (!row) return null;
          await tx.insert(reminders).values({ appointmentId: row.id, ...reminderFor(start, now) });
          await announce(tx, { businessId: business.id, type: 'appointment', id: row.id });
          return row.id;
        });
        if (id) return { ok: true, code, slot: { ...slot, end: end.toISOString() }, id };
      } catch (error) {
        if (isOverlap(error)) return { ok: false, reason: 'taken' };
        throw error;
      }
    }
    throw new Error('Could not find a free appointment code');
  }

  async move({ business }: LoadedBusiness, id: string, staffId: string, start: Date, now = new Date()) {
    const current = await this.one(business.id, id);
    const service = business.services.find((s) => s.id === current.serviceId)!;
    const minutes = (Date.parse(current.end) - Date.parse(current.start)) / 60_000;
    if (!service.staffIds.includes(staffId) || start <= now || !fitsHours(business.hours, business.timeZone, start, minutes)) throw new Problem('closed');
    try {
      await this.db.transaction(async (tx) => {
        const moved = await tx
          .update(appointments)
          .set({ staffId, startsAt: start, endsAt: new Date(start.getTime() + minutes * 60_000) })
          .where(and(eq(appointments.id, id), eq(appointments.businessId, business.id), eq(appointments.status, 'booked')))
          .returning({ id: appointments.id });
        if (!moved.length) throw new Problem('not_found');
        await tx.insert(reminders).values({ appointmentId: id, ...reminderFor(start, now) }).onConflictDoUpdate({ target: reminders.appointmentId, set: { ...reminderFor(start, now), attempts: 0, sentAt: null } });
        await announce(tx, { businessId: business.id, type: 'appointment', id });
      });
    } catch (error) {
      if (isOverlap(error)) throw new Problem('slot_taken');
      throw error;
    }
    return this.one(business.id, id);
  }

  async cancel(businessId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const done = await tx
        .update(appointments)
        .set({ status: 'cancelled' })
        .where(and(eq(appointments.id, id), eq(appointments.businessId, businessId), eq(appointments.status, 'booked')))
        .returning({ id: appointments.id });
      if (!done.length) throw new Problem('not_found');
      await tx.update(reminders).set({ status: 'cancelled' }).where(and(eq(reminders.appointmentId, id), eq(reminders.status, 'pending')));
      await announce(tx, { businessId, type: 'appointment', id });
    });
  }

  /** For customers: both the code and the phone number have to match. */
  async cancelByCode(businessId: string, code: string, phone: string): Promise<CancelResult> {
    const [row] = await this.db
      .select({ id: appointments.id, phone: appointments.customerPhone, start: appointments.startsAt, service: services.name })
      .from(appointments)
      .innerJoin(services, eq(services.id, appointments.serviceId))
      .where(and(eq(appointments.businessId, businessId), eq(appointments.code, code.toUpperCase()), eq(appointments.status, 'booked'), gt(appointments.startsAt, new Date())));
    if (!row || digits(row.phone) !== digits(phone) || digits(phone).length < 7) return { ok: false };
    await this.cancel(businessId, row.id);
    return { ok: true, serviceName: row.service, start: row.start.toISOString() };
  }
}

/** A day before. For appointments sooner than that, one hour before; closer still, no reminder. */
function reminderFor(start: Date, now: Date): { dueAt: Date; status: 'pending' | 'cancelled' } {
  const dayBefore = new Date(start.getTime() - REMIND_HOURS * 3_600_000);
  if (dayBefore > now) return { dueAt: dayBefore, status: 'pending' };
  const hourBefore = new Date(start.getTime() - 3_600_000);
  return { dueAt: hourBefore, status: hourBefore > now ? 'pending' : 'cancelled' };
}

function toAppointment({ appointment: a, reminder: r }: { appointment: typeof appointments.$inferSelect; reminder: typeof reminders.$inferSelect | null }): Appointment {
  return {
    id: a.id, code: a.code, staffId: a.staffId, serviceId: a.serviceId, conversationId: a.conversationId, customerName: a.customerName, customerPhone: a.customerPhone,
    start: a.startsAt.toISOString(), end: a.endsAt.toISOString(), source: a.source, status: a.status, reminder: r && { dueAt: r.dueAt.toISOString(), status: r.status },
  };
}

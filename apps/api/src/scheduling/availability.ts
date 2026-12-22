import { DateTime, Interval } from 'luxon';
import type { Hours, Slot } from '@antesala/contracts';

export interface Busy {
  staffId: string;
  start: Date;
  end: Date;
}

export interface SlotRequest {
  timeZone: string;
  hours: Hours;
  staffIds: string[];
  minutes: number;
  busy: Busy[];
  /** Local dates to look at, as yyyy-MM-dd. */
  days: string[];
  now: Date;
  /** Minutes between possible start times. */
  step?: number;
  /** Nobody can book closer than this to the start. */
  noticeMinutes?: number;
}

/** Every free start time, in order. Hours are read in the time zone of the business, so clock changes are handled. */
export function freeSlots({ timeZone, hours, staffIds, minutes, busy, days, now, step = 30, noticeMinutes = 30 }: SlotRequest): Slot[] {
  const earliest = DateTime.fromJSDate(now).plus({ minutes: noticeMinutes });
  const slots: Slot[] = [];
  for (const day of days) {
    const date = DateTime.fromISO(day, { zone: timeZone });
    if (!date.isValid) continue;
    for (const { open, close } of hours.filter((h) => h.day === date.weekday)) {
      for (let minute = open; minute + minutes <= close; minute += step) {
        const start = date.set({ hour: Math.floor(minute / 60), minute: minute % 60 });
        if (start < earliest || start.hour * 60 + start.minute !== minute) continue;
        const wanted = Interval.after(start, { minutes });
        for (const staffId of staffIds) {
          const taken = busy.some((b) => b.staffId === staffId && b.start < wanted.end!.toJSDate() && b.end > start.toJSDate());
          if (!taken) slots.push({ staffId, start: start.toUTC().toISO()!, end: wanted.end!.toUTC().toISO()! });
        }
      }
    }
  }
  return slots.sort((a, b) => a.start.localeCompare(b.start));
}

export function isOpenAt(hours: Hours, timeZone: string, moment: Date) {
  const local = DateTime.fromJSDate(moment, { zone: timeZone });
  const minute = local.hour * 60 + local.minute;
  return hours.some((h) => h.day === local.weekday && minute >= h.open && minute < h.close);
}

/** Whether an appointment fits completely inside one opening period. */
export function fitsHours(hours: Hours, timeZone: string, start: Date, minutes: number) {
  const local = DateTime.fromJSDate(start, { zone: timeZone });
  const from = local.hour * 60 + local.minute;
  return hours.some((h) => h.day === local.weekday && from >= h.open && from + minutes <= h.close);
}

/**
 * Picks a few options worth reading aloud: different times first, close to the time that was asked for.
 */
export function suggest(slots: Slot[], { near, count = 3 }: { near?: string; count?: number } = {}): Slot[] {
  const byTime = new Map<string, Slot>();
  for (const slot of slots) if (!byTime.has(slot.start)) byTime.set(slot.start, slot);
  const unique = [...byTime.values()];
  if (near) {
    const wanted = Date.parse(near);
    return unique
      .sort((a, b) => Math.abs(Date.parse(a.start) - wanted) - Math.abs(Date.parse(b.start) - wanted))
      .slice(0, count)
      .sort((a, b) => a.start.localeCompare(b.start));
  }
  if (unique.length <= count) return unique;
  // Spread them out instead of offering three starts in a row.
  const gap = (unique.length - 1) / (count - 1);
  return Array.from({ length: count }, (_, i) => unique[Math.round(i * gap)]!);
}

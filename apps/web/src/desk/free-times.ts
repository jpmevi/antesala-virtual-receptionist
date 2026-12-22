import type { Appointment, Business } from '@antesala/contracts';
import { dayOf, hoursOn, instant, minuteOf } from './time';

/** Start times to offer in the form. The server and the database check again before saving. */
export function freeTimes({ business, appointments, staffId, minutes, day, except, now = Date.now() }: { business: Business; appointments: Appointment[]; staffId: string; minutes: number; day: string; except?: string; now?: number }): number[] {
  const busy = appointments
    .filter((a) => a.staffId === staffId && a.id !== except && dayOf(a.start, business.timeZone) === day)
    .map((a) => [minuteOf(a.start, business.timeZone), minuteOf(a.start, business.timeZone) + (Date.parse(a.end) - Date.parse(a.start)) / 60_000] as const);
  const result: number[] = [];
  for (const { open, close } of hoursOn(business.hours, day)) {
    for (let minute = open; minute + minutes <= close; minute += 15) {
      if (busy.some(([from, to]) => from < minute + minutes && to > minute)) continue;
      if (Date.parse(instant(day, minute, business.timeZone)) <= now) continue;
      result.push(minute);
    }
  }
  return result;
}

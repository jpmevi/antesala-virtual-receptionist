import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import { fitsHours, freeSlots, isOpenAt, suggest } from '../src/scheduling/availability.ts';

const base = { timeZone: 'America/Guatemala', hours: [{ day: 1, open: 8 * 60, close: 12 * 60 }], staffIds: ['a'], minutes: 60, busy: [], days: ['2027-01-04'], now: new Date('2027-01-01T00:00:00Z') };
const local = (iso: string, zone = base.timeZone) => DateTime.fromISO(iso, { zone }).toFormat('HH:mm');

describe('free times', () => {
  it('fill the opening hours and stop early enough to finish', () => {
    expect(freeSlots(base).map((s) => local(s.start))).toEqual(['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00']);
  });
  it('allow back-to-back appointments but not a one-minute overlap', () => {
    const at = (time: string) => new Date(`2027-01-04T${time}:00-06:00`);
    expect(freeSlots({ ...base, busy: [{ staffId: 'a', start: at('09:00'), end: at('10:00') }] }).map((s) => local(s.start))).toEqual(['08:00', '10:00', '10:30', '11:00']);
    expect(freeSlots({ ...base, busy: [{ staffId: 'a', start: at('09:00'), end: at('10:01') }] }).map((s) => local(s.start))).toEqual(['08:00', '10:30', '11:00']);
  });
  it('are never in the past', () => {
    expect(freeSlots({ ...base, now: new Date('2027-01-04T10:10:00-06:00') }).map((s) => local(s.start))).toEqual(['11:00']);
  });
  it('keep the local hour when the clocks change', () => {
    const slots = freeSlots({ ...base, timeZone: 'America/New_York', hours: [7, 1].map((day) => ({ day, open: 9 * 60, close: 10 * 60 })), days: ['2027-03-14', '2027-03-15'], step: 60 });
    expect(slots.map((s) => local(s.start, 'America/New_York'))).toEqual(['09:00', '09:00']);
    const before = freeSlots({ ...base, timeZone: 'America/New_York', hours: [{ day: 6, open: 9 * 60, close: 10 * 60 }], days: ['2027-03-13'], step: 60 });
    expect(before[0]!.start).toContain('T14:00');
    expect(slots[0]!.start).toContain('T13:00');
  });
  it('know when the business is open', () => {
    expect(isOpenAt(base.hours, base.timeZone, new Date('2027-01-04T08:00:00-06:00'))).toBe(true);
    expect(isOpenAt(base.hours, base.timeZone, new Date('2027-01-04T12:00:00-06:00'))).toBe(false);
    expect(fitsHours(base.hours, base.timeZone, new Date('2027-01-04T11:30:00-06:00'), 60)).toBe(false);
  });
  it('suggest different hours, close to the one requested', () => {
    const slots = freeSlots({ ...base, staffIds: ['a', 'b'] });
    expect(new Set(suggest(slots).map((s) => s.start)).size).toBe(3);
    expect(suggest(slots, { near: slots.at(-1)!.start }).map((s) => local(s.start))).toEqual(['10:00', '10:30', '11:00']);
    expect(suggest([])).toEqual([]);
  });
});

import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import { findDay, findName, findTime, plain, understand } from '../src/brain/understand.ts';

const tuesday = DateTime.fromISO('2026-12-22', { zone: 'America/Guatemala' });

describe('days', () => {
  it.each([
    ['es', 'mañana por la mañana', '2026-12-23'], ['es', 'por la mañana', null], ['es', 'pasado mañana', '2026-12-24'], ['es', 'el viernes en la tarde', '2026-12-25'],
    ['es', 'el martes', '2026-12-29'], ['es', 'el 5 de enero', '2027-01-05'], ['es', 'el 28', '2026-12-28'], ['es', 'el 3', '2027-01-03'], ['es', 'hoy', '2026-12-22'],
    ['en', 'tomorrow morning', '2026-12-23'], ['en', 'the day after tomorrow', '2026-12-24'], ['en', 'on January 5', '2027-01-05'], ['en', 'the 28th', '2026-12-28'], ['en', 'in the morning', null], ['en', 'may I ask something', null],
  ] as const)('%s: %s', (locale, text, day) => expect(findDay(plain(text), locale, tuesday)).toBe(day));
});

describe('times', () => {
  it.each([
    ['es', 'a las 4', 960], ['es', 'a las 10', 600], ['es', 'a las 4 y media', 990], ['es', '16:30', 990], ['es', '9 de la mañana', 540], ['es', 'tipo 3 de la tarde', 900], ['es', 'al mediodía', 720], ['es', 'quiero 2 citas', null],
    ['en', 'at 4', 960], ['en', '4pm', 960], ['en', '10:15 am', 615], ['en', 'around 3', 900], ['en', 'at noon', 720], ['en', 'for 2 people', null],
  ] as const)('%s: %s', (locale, text, minutes) => expect(findTime(plain(text), locale, 8)).toBe(minutes));
});

describe('names', () => {
  it.each([
    ['me llamo ana lópez', 'Ana López'], ['Soy José de la Cruz', 'José de la Cruz'], ['My name is Dana', 'Dana'], ['Ana López, 5555 1234', 'Ana López'], ['Ana y mi teléfono es 5555 1234', 'Ana'],
    ['王秀英', '王秀英'], ["Seán O'Brien-Ó Súilleabháin", "Seán O'Brien-Ó Súilleabháin"], ['5555 1234', null], ['¿cuánto cuesta?', null], ['x', null],
  ])('%s', (text, name) => expect(findName(text)).toBe(name));
});

it('does not read a phone number as an hour', () => {
  const heard = understand('mi número es 5555 1015', { locale: 'es', services: [], now: tuesday });
  expect(heard).toMatchObject({ phone: '5555 1015', time: null, day: null });
});

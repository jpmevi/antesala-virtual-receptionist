import type { Hours, Locale } from '@antesala/contracts';

/** Small time-zone helpers on top of Intl, so the browser does not download a date library. */
const parts = new Map<string, Intl.DateTimeFormat>();
type Fields = Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
const known = new Map<string, Fields>();
function fields(date: Date, timeZone: string): Fields {
  // Splitting a date is slow, and the calendar asks for the same ones on every change.
  const key = `${date.getTime()} ${timeZone}`;
  const before = known.get(key);
  if (before) return before;
  let format = parts.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    parts.set(timeZone, format);
  }
  const found = Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value])) as Fields;
  if (known.size > 5000) known.clear();
  known.set(key, found);
  return found;
}

/** Local date in the business, as yyyy-MM-dd. */
export function dayOf(iso: string | Date, timeZone: string) {
  const f = fields(new Date(iso), timeZone);
  return `${f.year}-${f.month}-${f.day}`;
}
/** Minutes after local midnight. */
export function minuteOf(iso: string | Date, timeZone: string) {
  const f = fields(new Date(iso), timeZone);
  return Number(f.hour) * 60 + Number(f.minute);
}
/** The instant of a local day and minute. The second pass settles days when the clocks change. */
export function instant(day: string, minute: number, timeZone: string) {
  const wanted = Date.parse(`${day}T00:00:00Z`) + minute * 60_000;
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const date = new Date(guess);
    const seen = Date.parse(`${dayOf(date, timeZone)}T00:00:00Z`) + minuteOf(date, timeZone) * 60_000;
    guess += wanted - seen;
  }
  return new Date(guess).toISOString();
}
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7;
export const hoursOn = (hours: Hours, day: string) => hours.filter((h) => h.day === weekdayOf(day)).sort((a, b) => a.open - b.open);

const tag = (locale: Locale) => (locale === 'es' ? 'es-GT' : 'en-US');
export function sayDay(day: string, locale: Locale, style: 'long' | 'short' = 'long') {
  const text = new Intl.DateTimeFormat(tag(locale), { weekday: style, day: 'numeric', month: style === 'long' ? 'long' : 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}
export function sayMinute(minute: number, locale: Locale) {
  const [h, m] = [Math.floor(minute / 60) % 24, String(minute % 60).padStart(2, '0')];
  if (locale === 'es') return `${h}:${m}`;
  return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}
export const sayTime = (iso: string, timeZone: string, locale: Locale) => sayMinute(minuteOf(iso, timeZone), locale);
export const money = (cents: number, locale: Locale) => `${locale === 'es' ? 'US$' : '$'}${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
/** "Dra. Paula Rivas" becomes "Paula Rivas" where space is short. */
export const shortName = (name: string) => name.replace(/^(Dra?\.)\s+/, '');

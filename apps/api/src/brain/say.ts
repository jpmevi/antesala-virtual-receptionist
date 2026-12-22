import { DateTime } from 'luxon';
import type { Business, Hours, Locale, Service, Slot } from '@antesala/contracts';

const zone = (b: Business, iso: string) => DateTime.fromISO(iso, { zone: b.timeZone }).setLocale(b.locale === 'es' ? 'es-GT' : 'en-US');

export const money = (cents: number, locale: Locale) => `${locale === 'es' ? 'US$' : '$'}${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
export const sayTime = (b: Business, iso: string) => (b.locale === 'es' ? zone(b, iso).toFormat('H:mm') : zone(b, iso).toFormat('h:mm a').toLowerCase());

export function sayDay(b: Business, iso: string, now: Date) {
  const day = zone(b, iso).startOf('day');
  const ahead = Math.round(day.diff(DateTime.fromJSDate(now, { zone: b.timeZone }).startOf('day'), 'days').days);
  const date = b.locale === 'es' ? day.toFormat("cccc d 'de' LLLL") : day.toFormat('cccc, LLLL d');
  if (ahead === 0) return b.locale === 'es' ? `hoy, ${date}` : `today, ${date}`;
  if (ahead === 1) return b.locale === 'es' ? `mañana, ${date}` : `tomorrow, ${date}`;
  return b.locale === 'es' ? `el ${date}` : date;
}

const list = (items: string[], locale: Locale) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${locale === 'es' ? (/^h?o/i.test(items.at(-1)!) ? 'u' : 'o') : 'or'} ${items.at(-1)}`;

export function sayHours(hours: Hours, locale: Locale) {
  const names = locale === 'es' ? ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const clock = (m: number) => DateTime.fromObject({ hour: Math.floor(m / 60) % 24, minute: m % 60 }).setLocale('en-US').toFormat(locale === 'es' ? 'H:mm' : 'h:mm a').toLowerCase();
  const groups: { from: number; to: number; text: string }[] = [];
  for (let day = 1; day <= 7; day++) {
    const text = hours.filter((h) => h.day === day).sort((a, b) => a.open - b.open).map((h) => `${clock(h.open)} ${locale === 'es' ? 'a' : 'to'} ${clock(h.close)}`).join(locale === 'es' ? ' y ' : ' and ');
    if (!text) continue;
    const last = groups.at(-1);
    if (last && last.text === text && last.to === day - 1) last.to = day;
    else groups.push({ from: day, to: day, text });
  }
  return groups.map((g) => `${g.from === g.to ? names[g.from - 1] : `${names[g.from - 1]} ${locale === 'es' ? 'a' : 'to'} ${names[g.to - 1]}`}: ${g.text}`).join('; ');
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const staffName = (b: Business, id: string) => b.staff.find((s) => s.id === id)?.name ?? '';

/** Everything the built-in rules can say. */
export const say = {
  greeting: (b: Business) =>
    b.locale === 'es'
      ? `Hola, soy la recepcionista virtual de ${b.name}. Puedo reservarte una cita o responder dudas sobre precios, horarios y ubicación. ¿Qué necesitas?`
      : `Hello, I'm the virtual receptionist at ${b.name}. I can book you an appointment or answer questions about prices, hours and location. What do you need?`,
  askService: (b: Business) => {
    const names = list(b.services.map((s) => lower(s.name)), b.locale);
    return b.locale === 'es' ? `¿Para qué servicio? Tenemos ${names}.` : `Which service would you like? We offer ${names}.`;
  },
  askDay: (b: Business, s: Service) =>
    b.locale === 'es' ? `${s.name}: dura ${s.minutes} minutos y cuesta ${money(s.priceCents, 'es')}. ¿Qué día te queda bien?` : `${s.name} takes ${s.minutes} minutes and costs ${money(s.priceCents, 'en')}. Which day suits you?`,
  offer: (b: Business, s: Service, slots: Slot[], now: Date, { exact, wanted }: { exact: boolean; wanted: boolean }) => {
    const days = [...new Set(slots.map((x) => sayDay(b, x.start, now)))];
    const times = days.map((day) => {
      const own = slots.filter((x) => sayDay(b, x.start, now) === day).map((x) => (b.locale === 'es' ? `a las ${sayTime(b, x.start)}` : `at ${sayTime(b, x.start)}`));
      return `${day} ${list(own, b.locale)}`;
    });
    const text = times.join('; ');
    if (b.locale === 'es') return `${wanted && !exact ? 'Ese momento no está libre. Lo más cercano' : `Para ${lower(s.name)} tengo`}${wanted && !exact ? ' es' : ''} ${text}. ¿Cuál prefieres?`;
    return `${wanted && !exact ? 'That time is not free. The closest I have is' : `For ${lower(s.name)} I have`} ${text}. Which one do you prefer?`;
  },
  nothing: (b: Business) =>
    b.locale === 'es' ? 'No encuentro espacios libres en las próximas dos semanas. ¿Quieres que te atienda una persona del equipo?' : 'I cannot find a free time in the next two weeks. Would you like someone from the team to help?',
  askName: (b: Business, slot: Slot, now: Date) =>
    b.locale === 'es' ? `Bien, ${sayDay(b, slot.start, now)} a las ${sayTime(b, slot.start)} con ${staffName(b, slot.staffId)}. ¿A nombre de quién?` : `Good, ${sayDay(b, slot.start, now)} at ${sayTime(b, slot.start)} with ${staffName(b, slot.staffId)}. What name should I put it under?`,
  askPhone: (b: Business, name: string) =>
    b.locale === 'es' ? `Gracias, ${name.split(' ')[0]}. ¿A qué número te enviamos el recordatorio?` : `Thank you, ${name.split(' ')[0]}. Which number should we send the reminder to?`,
  badPhone: (b: Business) => (b.locale === 'es' ? 'Ese número parece incompleto. Escríbelo con todos sus dígitos, por ejemplo 5555 0123.' : 'That number looks incomplete. Please write all the digits, for example 5555 0123.'),
  badName: (b: Business) => (b.locale === 'es' ? '¿Me escribes el nombre de la persona que viene a la cita?' : 'Could you write the name of the person coming to the appointment?'),
  booked: (b: Business, s: Service, slot: Slot, code: string, now: Date) =>
    b.locale === 'es'
      ? `Listo. ${s.name}, ${sayDay(b, slot.start, now)} a las ${sayTime(b, slot.start)} con ${staffName(b, slot.staffId)}. Tu código es ${code}. Te esperamos en ${b.address}.`
      : `Done. ${s.name}, ${sayDay(b, slot.start, now)} at ${sayTime(b, slot.start)} with ${staffName(b, slot.staffId)}. Your code is ${code}. We are at ${b.address}.`,
  taken: (b: Business) => (b.locale === 'es' ? 'Alguien acaba de tomar ese horario.' : 'Someone has just taken that time.'),
  askCancel: (b: Business) => (b.locale === 'es' ? 'Para cancelar necesito el código de la cita y el teléfono con el que se reservó.' : 'To cancel I need the appointment code and the phone number it was booked with.'),
  cancelled: (b: Business, service: string, start: string, now: Date) =>
    b.locale === 'es' ? `Cancelé tu cita: ${lower(service)}, ${sayDay(b, start, now)} a las ${sayTime(b, start)}. ¿Quieres otro día?` : `I cancelled your appointment: ${lower(service)}, ${sayDay(b, start, now)} at ${sayTime(b, start)}. Would you like another day?`,
  notFound: (b: Business) => (b.locale === 'es' ? 'No encuentro una cita con ese código y teléfono. Revísalos, o pídeme hablar con una persona.' : 'I cannot find an appointment with that code and phone number. Please check them, or ask me for a person.'),
  person: (b: Business) => (b.locale === 'es' ? 'Ya avisé al equipo. Una persona continuará esta conversación aquí mismo.' : 'I have told the team. Someone will continue this conversation right here.'),
  emergency: (b: Business) =>
    b.locale === 'es' ? 'Esto puede ser una emergencia. Llama ahora al número de emergencias de tu país o ve al hospital más cercano. También avisé al equipo.' : 'This may be an emergency. Call your local emergency number now or go to the nearest hospital. I have also told the team.',
  price: (b: Business, s: Service) =>
    b.locale === 'es' ? `${s.name} cuesta ${money(s.priceCents, 'es')} y dura ${s.minutes} minutos.` : `${s.name} costs ${money(s.priceCents, 'en')} and takes ${s.minutes} minutes.`,
  prices: (b: Business) => `${b.services.map((s) => `${s.name}, ${money(s.priceCents, b.locale)}`).join('; ')}.`,
  hours: (b: Business) => (b.locale === 'es' ? `Atendemos ${sayHours(b.hours, 'es')}.` : `We are open ${sayHours(b.hours, 'en')}.`),
  address: (b: Business) => (b.locale === 'es' ? `Estamos en ${b.address}. El teléfono es ${b.phone}.` : `We are at ${b.address}. The phone number is ${b.phone}.`),
  welcome: (b: Business) => (b.locale === 'es' ? 'Con gusto. Aquí estoy si necesitas algo más.' : "You're welcome. I'm here if you need anything else."),
  offerBooking: (b: Business) => (b.locale === 'es' ? '¿Quieres reservar una cita?' : 'Would you like to book an appointment?'),
  unknown: (b: Business) =>
    b.locale === 'es' ? 'No tengo esa información. Puedo reservarte una cita, darte precios, horarios y dirección, o llamar a una persona del equipo.' : 'I do not have that information. I can book an appointment, give you prices, hours and the address, or call someone from the team.',
};

import { DateTime } from 'luxon';
import type { Locale } from '@antesala/contracts';
import type { KnownService } from './state.ts';

export const plain = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

const WEEKDAYS: Record<Locale, string[]> = {
  en: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  es: ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'],
};
const MONTHS: Record<Locale, string[]> = {
  en: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
};

const word = (text: string, ...options: string[]) =>
  options.some((o) => new RegExp(`(^|[^a-z0-9])${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text));

const PHONE = /(?:\+?\d[\s()-]*){7,15}/;

export interface Understood {
  text: string;
  service: KnownService | null;
  day: string | null;
  part: 'morning' | 'afternoon' | null;
  /** Minutes after midnight. */
  time: number | null;
  phone: string | null;
  code: string | null;
  /** Which option of a short list: 0 for the first, -1 for the last. */
  choice: number | null;
  wants: Set<'book' | 'cancel' | 'person' | 'price' | 'hours' | 'address' | 'services' | 'greeting' | 'thanks' | 'emergency' | 'any'>;
}

export function findDay(text: string, locale: Locale, today: DateTime): string | null {
  const iso = (date: DateTime) => date.toISODate();
  if (locale === 'es') {
    if (word(text, 'pasado manana')) return iso(today.plus({ days: 2 }));
    // "por la mañana" is a part of the day. "mañana" alone is tomorrow.
    if (word(text.replace(/(por|en|de|a) la manana/g, ' '), 'manana')) return iso(today.plus({ days: 1 }));
    if (word(text, 'hoy')) return iso(today);
  } else {
    if (word(text, 'day after tomorrow')) return iso(today.plus({ days: 2 }));
    if (word(text, 'tomorrow')) return iso(today.plus({ days: 1 }));
    if (word(text, 'today', 'tonight')) return iso(today);
  }
  const weekday = WEEKDAYS[locale].findIndex((name) => word(text, name));
  if (weekday >= 0) {
    const ahead = (weekday + 1 - today.weekday + 7) % 7 || 7;
    return iso(today.plus({ days: ahead }));
  }
  const months = MONTHS[locale].map((m) => (locale === 'en' ? `${m}|${m.slice(0, 3)}` : m)).join('|');
  const named = locale === 'es' ? text.match(new RegExp(`(\\d{1,2}) de (${months})`)) : text.match(new RegExp(`(?:(${months}) (\\d{1,2}))|(?:(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${months}))`));
  if (named) {
    const [number, month] = locale === 'es' ? [named[1], named[2]] : [named[2] ?? named[3], named[1] ?? named[4]];
    const index = MONTHS[locale].findIndex((m) => m.startsWith(month!.slice(0, 3)));
    let date = today.set({ month: index + 1, day: Number(number) });
    if (date.isValid && date.month === index + 1) {
      if (date < today) date = date.plus({ years: 1 });
      return iso(date);
    }
  }
  const only = locale === 'es' ? text.match(/(?:el|dia) (\d{1,2})(?![\d:]| ?(?:am|pm|y))/) : text.match(/(?:the )?(\d{1,2})(?:st|nd|rd|th)(?![a-z])/);
  if (only) {
    const number = Number(only[1]);
    for (let i = 0; i < 2; i++) {
      const date = today.startOf('month').plus({ months: i });
      if (number < 1 || number > date.daysInMonth!) continue;
      const found = date.set({ day: number });
      if (found >= today.startOf('day')) return iso(found);
    }
  }
  return null;
}

/** `opens` settles a bare hour: "at 4" in a shop that opens at 10 means 16:00. */
export function findTime(text: string, locale: Locale, opens = 7): number | null {
  if (word(text, 'noon', 'mediodia', 'medio dia')) return 720;
  const suffix = String.raw`\s*(a\.?m\.?|p\.?m\.?|de la manana|de la tarde|de la noche|in the morning|in the afternoon|in the evening)?`;
  const lead = locale === 'es' ? '(?:a las|a la|las|la|tipo|como a las)' : "(?:at|around|about|by)";
  const patterns = [
    new RegExp(String.raw`(?:^|[^\d])(\d{1,2})[:.](\d{2})${suffix}(?![\d])`),
    new RegExp(String.raw`(?:^|[^\d])(\d{1,2})()\s*(a\.?m\.?|p\.?m\.?|de la manana|de la tarde|de la noche)(?![a-z])`),
    new RegExp(String.raw`${lead} (\d{1,2})( y media| y cuarto| thirty)?${suffix}(?![\d])`),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    let hour = Number(match[1]);
    const extra = match[2]?.trim() ?? '';
    const minute = /^\d+$/.test(extra) ? Number(extra) : /media|thirty/.test(extra) ? 30 : /cuarto/.test(extra) ? 15 : 0;
    if (hour > 23 || minute > 59) continue;
    const half = match[3] ?? '';
    if (/^p|tarde|noche|afternoon|evening/.test(half) && hour < 12) hour += 12;
    else if (/^a|manana|morning/.test(half) && hour === 12) hour = 0;
    else if (!half && hour < opens && hour + 12 < 22) hour += 12;
    return hour * 60 + minute;
  }
  return null;
}

const PHRASES: Record<Locale, Record<Exclude<Understood['wants'] extends Set<infer T> ? T : never, never>, string[]>> = {
  en: {
    book: ['book', 'booking', 'appointment', 'schedule', 'reserve', 'slot', 'come in', 'available', 'availability', 'opening', 'openings'],
    cancel: ['cancel', 'cancel it'],
    person: ['person', 'human', 'someone', 'agent', 'speak to', 'talk to', 'receptionist', 'manager', 'complaint'],
    price: ['price', 'prices', 'cost', 'costs', 'how much', 'charge', 'rate'],
    hours: ['hours', 'open', 'close', 'closing', 'what time do you'],
    address: ['address', 'where', 'location', 'located', 'directions', 'get there'],
    services: ['services', 'what do you do', 'what do you offer', 'offer'],
    greeting: ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening'],
    thanks: ['thanks', 'thank you', 'perfect', 'great', 'bye'],
    emergency: ["can't breathe", 'cannot breathe', 'trouble breathing', 'unconscious', 'heavy bleeding', "won't stop bleeding", "bleeding won't stop", 'swollen throat'],
    any: ['any', 'anytime', 'whenever', 'whichever', 'either', 'earliest', 'soonest', 'as soon as possible', 'asap'],
  },
  es: {
    book: ['cita', 'citas', 'agendar', 'reservar', 'reserva', 'turno', 'espacio', 'disponible', 'disponibilidad', 'apartar', 'hueco'],
    cancel: ['cancelar', 'cancela', 'cancelarla', 'anular'],
    person: ['persona', 'humano', 'alguien', 'encargado', 'encargada', 'recepcionista', 'hablar con', 'asesor', 'queja', 'reclamo'],
    price: ['precio', 'precios', 'cuesta', 'cuestan', 'cuanto', 'vale', 'costo', 'cobran', 'tarifa'],
    hours: ['horario', 'horarios', 'abren', 'cierran', 'abierto', 'abiertos', 'atienden', 'a que hora'],
    address: ['direccion', 'donde', 'ubicacion', 'ubicados', 'como llego', 'llegar'],
    services: ['servicios', 'que hacen', 'que ofrecen', 'ofrecen'],
    greeting: ['hola', 'buenos dias', 'buenas tardes', 'buenas noches', 'buenas', 'que tal'],
    thanks: ['gracias', 'perfecto', 'excelente', 'adios', 'genial'],
    emergency: ['no puedo respirar', 'no puede respirar', 'inconsciente', 'mucha sangre', 'no para de sangrar', 'no deja de sangrar', 'garganta hinchada'],
    any: ['cualquiera', 'cualquier', 'la que sea', 'el que sea', 'lo antes posible', 'cuanto antes', 'la mas pronta', 'lo mas pronto'],
  },
};

const ORDINALS: Record<Locale, string[][]> = {
  en: [['first', 'first one', '1', 'option 1'], ['second', 'second one', '2', 'option 2'], ['third', 'third one', '3', 'option 3']],
  es: [['primera', 'primero', 'la 1', '1', 'opcion 1'], ['segunda', 'segundo', 'la 2', '2', 'opcion 2'], ['tercera', 'tercero', 'la 3', '3', 'opcion 3']],
};

export function understand(raw: string, { locale, services, now, opens }: { locale: Locale; services: KnownService[]; now: DateTime; opens?: number }): Understood {
  const phoneMatch = raw.match(PHONE)?.[0].trim() ?? null;
  const text = plain(phoneMatch ? raw.replace(phoneMatch, ' ') : raw);
  const wants: Understood['wants'] = new Set();
  for (const [want, phrases] of Object.entries(PHRASES[locale])) {
    if (word(text, ...phrases)) wants.add(want as never);
  }
  // The longest keyword wins, so "brake pads" does not lose to "pads".
  let service: KnownService | null = null;
  let longest = 0;
  for (const candidate of services) {
    for (const keyword of [...candidate.keywords.map(plain), plain(candidate.name)]) {
      if (keyword.length > longest && word(text, keyword)) {
        service = candidate;
        longest = keyword.length;
      }
    }
  }
  const last = locale === 'es' ? ['ultima', 'ultimo'] : ['last', 'last one', 'latest'];
  const ordinal = ORDINALS[locale].findIndex((names) => names.some((n) => (/^\d$/.test(n) ? text === n : word(text, n))));
  const part = word(text, 'por la manana', 'en la manana', 'temprano', 'morning', 'early') ? 'morning'
    : word(text, 'por la tarde', 'en la tarde', 'tarde', 'tardecita', 'afternoon', 'evening') && !word(text, 'buenas tardes', 'good afternoon') ? 'afternoon' : null;
  return {
    text,
    service,
    day: findDay(text, locale, now),
    part,
    time: findTime(text, locale, opens),
    phone: phoneMatch && phoneMatch.replace(/\D/g, '').length >= 7 ? phoneMatch : null,
    code: raw.toUpperCase().match(/\b[A-Z]{2}\d{4}\b/)?.[0] ?? null,
    choice: ordinal >= 0 ? ordinal : word(text, ...last) ? -1 : null,
    wants,
  };
}

/** Reads a name from an answer to "What is your name?". Returns null when it does not look like one. */
export function findName(raw: string): string | null {
  const name = raw
    .replace(PHONE, ' ')
    .replace(/^\s*(hola|hi|hello)[,!. ]+/i, '')
    .replace(/^\s*(me llamo|mi nombre es|soy|es para|a nombre de|my name is|my name's|i am|i'm|it's|this is|for)\s+/i, '')
    .replace(/\b(y mi (tel[eé]fono|n[uú]mero|celular)( es)?|and my (phone|number)( is)?|mi (tel[eé]fono|n[uú]mero) es|my number is|tel[eé]fono|phone)\b.*$/i, ' ')
    .replace(/[,;.:!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (name.length < 2 || name.length > 60 || /[\d?¿@]/.test(name) || !/\p{L}{2}/u.test(name) || name.split(' ').length > 6) return null;
  return name.split(' ').map((w) => (w === w.toLowerCase() && !/^(de|del|la|las|los|y|van|von|da)$/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

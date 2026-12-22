import { LOCALES, type Locale } from '@antesala/contracts/kinds';
import { en } from './en';
import { es } from './es';

export type Dictionary = typeof en;
export type { Locale };
export { LOCALES };
export const isLocale = (value: string): value is Locale => (LOCALES as readonly string[]).includes(value);
export const dictionary = (locale: Locale): Dictionary => (locale === 'es' ? es : en);
export { fill } from './fill';

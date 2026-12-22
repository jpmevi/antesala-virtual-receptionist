export const LOCALES = ['en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];
export const BUSINESS_KINDS = ['clinic', 'salon', 'garage'] as const;
export type BusinessKind = (typeof BUSINESS_KINDS)[number];

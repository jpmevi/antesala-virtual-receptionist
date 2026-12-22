'use client';

import { useParams } from 'next/navigation';
import { dictionary, isLocale } from '@/i18n';

export default function NotFound() {
  const wanted = useParams<{ locale: string }>()?.locale ?? 'en';
  const locale = isLocale(wanted) ? wanted : 'en';
  const t = dictionary(locale).notFound;
  return (
    <main style={{ minBlockSize: '100svh', display: 'grid', alignContent: 'center', justifyItems: 'start', gap: '1.5rem', padding: 'var(--edge)' }}>
      <h1 style={{ fontSize: 'clamp(2.25rem, 6vw, 4.5rem)' }}>{t.title}</h1>
      <a className="button" href={`/${locale}`}>{t.action}</a>
    </main>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FullDesk } from '@/components/full-desk';
import { dictionary, isLocale } from '@/i18n';

export async function generateMetadata({ params }: PageProps<'/[locale]/desk'>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: dictionary(locale).meta.desk, alternates: { canonical: `/${locale}/desk`, languages: { en: '/en/desk', es: '/es/desk' } } };
}

export default async function DeskPage({ params }: PageProps<'/[locale]/desk'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const { chat, calendar, appointment, errors, kinds, tabs, report, business } = dictionary(locale);
  return <FullDesk t={{ chat, calendar, appointment, errors, kinds, tabs, report, business }} locale={locale} />;
}

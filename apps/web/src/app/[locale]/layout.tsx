import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';
import { LOCALES, dictionary, isLocale } from '@/i18n';
import '@/styles/globals.css';

const text = localFont({ src: '../../fonts/instrument-sans.woff2', variable: '--font', weight: '400 700' });

export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = dictionary(locale);
  return {
    metadataBase: new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000'),
    title: { default: t.meta.title, template: '%s | Antesala' },
    description: t.meta.description,
    openGraph: { siteName: 'Antesala', type: 'website', locale: locale === 'es' ? 'es_GT' : 'en_US', images: [{ url: `/share-${locale}.jpg`, width: 1200, height: 630, alt: t.hero.title }] },
    twitter: { card: 'summary_large_image' },
  };
}
export const viewport: Viewport = { themeColor: '#ffffff' };

export default async function RootLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <html lang={locale} className={text.variable}><body>{children}</body></html>;
}

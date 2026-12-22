import { notFound } from 'next/navigation';
import { AnswersDemo, ClashDemo, Hero, Landing, NightDemo } from '@/components/landing';
import { Bubbles } from '@/desk/chat';
import chat from '@/desk/chat.module.css';
import { dictionary, isLocale } from '@/i18n';
import styles from './page.module.css';

export async function generateMetadata({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  return { alternates: { canonical: `/${locale}`, languages: { en: '/en', es: '/es' } } };
}

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const all = dictionary(locale);
  const { hero, nav, clash, answers, night, chat: chatWords, calendar, appointment, errors, kinds, tabs, report, business } = all;
  const t = { hero, nav, clash, answers, night, chat: chatWords, calendar, appointment, errors, kinds, tabs, report, business };
  const desk = `/${locale}/desk`;
  return (
    <>
      <a className="button skip" href="#demo">{hero.play}</a>
      <Landing locale={locale}>
        <main>
          <Hero t={t} locale={locale} />

          <section id="clash" className={styles.clash}>
            <div className={styles.lead}><h2>{clash.title}</h2><p>{clash.text}</p></div>
            <ClashDemo t={t} locale={locale} />
          </section>

          <section id="answers" className={styles.answers}>
            <div className={styles.lead}><h2>{answers.title}</h2><p>{answers.text}</p></div>
            <AnswersDemo t={t} />
          </section>

          <section className={styles.person}>
            <figure>
              <ol className={`${chat.chat} ${styles.sample}`}>
                <Bubbles t={chatWords} messages={all.person.sample.map(([author, text]) => ({ author: author as 'customer' | 'assistant' | 'person', text: text! }))} />
              </ol>
              <figcaption>{all.person.note}</figcaption>
            </figure>
            <div className={styles.lead}><h2>{all.person.title}</h2><p>{all.person.text}</p></div>
          </section>

          <section id="night" className={styles.night}>
            <div className={styles.lead}><h2>{night.title}</h2><p>{night.text}</p></div>
            <div><NightDemo t={t} locale={locale} /></div>
          </section>

          <section className={styles.after}>
            <h2>{all.after.title}</h2>
            <ul>{all.after.items.map((item) => <li key={item.title}><h3>{item.title}</h3><p>{item.text}</p></li>)}</ul>
          </section>

          <section className={styles.faq}>
            <h2>{all.faq.title}</h2>
            <div>{all.faq.items.map((item) => <details key={item.q} name="faq"><summary>{item.q}</summary><p>{item.a}</p></details>)}</div>
          </section>

          <section className={styles.closing}>
            <h2>{all.closing.title}</h2>
            <p>{all.closing.text}</p>
            <a className="button" href={desk}>{all.closing.action}</a>
          </section>
        </main>
      </Landing>
      <footer className={styles.footer}>
        <p>{all.footer.note}</p>
        <a href="https://github.com/jpmevi/antesala-virtual-receptionist">{all.footer.source}</a>
      </footer>
    </>
  );
}

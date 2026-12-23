'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Locale } from '@antesala/contracts';
import { BUSINESS_KINDS } from '@antesala/contracts/kinds';
import { ApiFailure, api } from '@/desk/api';
import type { DeskWords } from '@/desk/chat';
import { DeskProvider, useDesk } from '@/desk/desk-context';
import { freeTimes } from '@/desk/free-times';
import { HoursChart, leadText, useReport } from '@/desk/report-panel';
import { Split } from '@/desk/split';
import { addDays, dayOf, hoursOn, instant, sayDay, sayMinute, shortName } from '@/desk/time';
import type { Dictionary } from '@/i18n';
import { fill } from '@/i18n/fill';
import styles from './landing.module.css';

export type LandingWords = DeskWords & Pick<Dictionary, 'hero' | 'nav' | 'clash' | 'answers' | 'night'>;

/** Shares one private business between the live parts of the page. */
export function Landing({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <DeskProvider locale={locale}>{children}</DeskProvider>;
}

export function Hero({ t, locale }: { t: LandingWords; locale: Locale }) {
  const desk = useDesk();
  const [playing, setPlaying] = useState(false);
  const other = locale === 'en' ? 'es' : 'en';
  return (
    <section className={styles.hero}>
      <header className={styles.header}>
        <a className={styles.name} href={`/${locale}`}>Antesala</a>
        <nav aria-label={t.nav.menu}>
          <a className={styles.wide} href="#clash">{t.nav.clash}</a>
          <a className={styles.wide} href="#answers">{t.nav.answers}</a>
          <a className={styles.wide} href="#night">{t.nav.night}</a>
          <a href={`/${other}`} hrefLang={other} lang={other}>{t.nav.language}</a>
        </nav>
      </header>
      <div className={styles.words}>
        <h1>{t.hero.title}</h1>
        <div>
          <p>{t.hero.text}</p>
          <button type="button" className="button" data-tone="coral" disabled={!desk.business} onClick={() => {
            if (!playing && window.matchMedia('(max-width: 799px)').matches) document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' });
            setPlaying(!playing);
          }}>{playing ? t.hero.stop : t.hero.play}</button>
        </div>
      </div>
      <fieldset className={styles.kinds} disabled={playing || (!desk.business && !desk.failure)}>
        <legend className="visually-hidden">{t.kinds.label}</legend>
        {BUSINESS_KINDS.map((kind) => (
          <label key={kind}>
            <input type="radio" name="kind" checked={(desk.business?.kind ?? 'clinic') === kind} onChange={() => void desk.open(kind)} />
            <span>{t.kinds[kind]}</span>
          </label>
        ))}
      </fieldset>
      <div className={styles.window} id="demo">
        <Split key={desk.visit} t={t} locale={locale} playing={playing} onPlayed={() => setPlaying(false)} />
      </div>
    </section>
  );
}

type Outcome = 'idle' | 'sending' | 'won' | 'lost' | 'failed';

/** Not an animation: both requests really go to the server at the same moment. */
export function ClashDemo({ t, locale }: { t: LandingWords; locale: Locale }) {
  const desk = useDesk();
  const [slot, setSlot] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<[Outcome, Outcome]>(['idle', 'idle']);
  const { business } = desk;
  const running = outcome[0] === 'sending';

  const run = async () => {
    if (!business) return;
    const zone = business.timeZone;
    const service = business.services.find((s) => s.minutes <= 60)!;
    const staff = business.staff.find((s) => service.staffIds.includes(s.id))!;
    const today = dayOf(new Date(), zone);
    for (let i = 1; i < 30; i++) {
      const day = addDays(today, i);
      if (!hoursOn(business.hours, day).length) continue;
      const minute = freeTimes({ business, appointments: desk.appointments, staffId: staff.id, minutes: service.minutes, day }).find((m) => m % 30 === 0);
      if (minute === undefined) continue;
      setSlot(fill(t.clash.slot, { when: `${sayDay(day, locale)}, ${sayMinute(minute, locale)}`, name: shortName(staff.name) }));
      setOutcome(['sending', 'sending']);
      const body = { serviceId: service.id, staffId: staff.id, start: instant(day, minute, zone), customerPhone: '5555 0100' };
      const send = async (customerName: string): Promise<Outcome> => {
        try {
          desk.keep(await api.book({ ...body, customerName }));
          return 'won';
        } catch (error) {
          return error instanceof ApiFailure && error.code === 'slot_taken' ? 'lost' : 'failed';
        }
      };
      setOutcome(await Promise.all([send(t.clash.first), send(t.clash.second)]));
      return;
    }
  };

  const words: Record<Outcome, string> = { idle: t.clash.idle, sending: t.clash.running, won: t.clash.won, lost: t.clash.lost, failed: t.clash.failed };
  return (
    <div className={styles.clash}>
      <p className={styles.slot}>{slot ?? '\u00a0'}</p>
      <ul aria-live="polite">
        {[t.clash.first, t.clash.second].map((name, i) => (
          <li key={name} data-outcome={outcome[i]}><strong>{name}</strong><span>{words[outcome[i]!]}</span></li>
        ))}
      </ul>
      <button type="button" className="button" disabled={!business || running} onClick={() => void run()}>{running ? t.clash.running : slot ? t.clash.again : t.clash.run}</button>
    </div>
  );
}

export function AnswersDemo({ t }: { t: LandingWords }) {
  const desk = useDesk();
  const { business } = desk;
  if (!business) return <div className={styles.answers} aria-busy="true" />;
  return <AnswerEditor key={business.id} t={t} />;
}

function AnswerEditor({ t }: { t: LandingWords }) {
  const desk = useDesk();
  const business = desk.business!;
  const fact = business.facts[0]!;
  const [text, setText] = useState(fact.answer);
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const question = t.answers.questions[business.kind];

  const ask = async () => {
    setBusy(true);
    setProblem(null);
    setReply(null);
    try {
      if (text.trim() !== fact.answer) desk.setBusiness(await api.update({ facts: business.facts.map((f, i) => (i === 0 ? { ...f, answer: text.trim() } : f)) }));
      const conversation = await api.talk();
      const answered = await api.send(conversation.id, question);
      setReply(answered.messages.at(-1)!.text);
    } catch (error) {
      setProblem(t.errors[error instanceof ApiFailure ? error.code : 'server']);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.answers}>
      <div className={styles.edit}>
        <label htmlFor="fact">{fill(t.answers.label, { topic: fact.topic.toLowerCase() })}</label>
        <textarea id="fact" rows={4} maxLength={400} value={text} onChange={(event) => setText(event.target.value)} />
        <button type="button" className="button" disabled={busy || text.trim().length < 2} onClick={() => void ask()}>{t.answers.ask}</button>
        {problem && <p role="alert">{problem}</p>}
      </div>
      <dl className={styles.exchange} aria-live="polite" aria-busy={busy}>
        <dt>{t.answers.question}</dt>
        <dd>{question}</dd>
        <dt>{t.answers.reply}</dt>
        <dd data-empty={reply ? undefined : true}>{reply ?? (busy ? t.chat.typing : '\u00a0')}</dd>
      </dl>
    </div>
  );
}

export function NightDemo({ t, locale }: { t: LandingWords; locale: Locale }) {
  const place = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const { report } = useReport(near);
  // The report is far down the page, so it only loads, and only refreshes, while it is close to the screen.
  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { rootMargin: '600px' });
    watcher.observe(place.current!);
    return () => watcher.disconnect();
  }, []);
  return (
    <div ref={place} className={report ? undefined : styles.nightEmpty} aria-busy={!report}>
      {report && <p className={styles.nightLead}>{leadText(report, t.report)}</p>}
      {report && <HoursChart report={report} t={t.report} locale={locale} />}
    </div>
  );
}

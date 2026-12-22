'use client';

import { useState } from 'react';
import type { Locale } from '@antesala/contracts';
import { BUSINESS_KINDS } from '@antesala/contracts/kinds';
import { BusinessPanel } from '@/desk/business-panel';
import type { DeskWords } from '@/desk/chat';
import { DeskProvider, useDesk } from '@/desk/desk-context';
import { ReportPanel } from '@/desk/report-panel';
import { Split } from '@/desk/split';
import { sayTime } from '@/desk/time';
import styles from './full-desk.module.css';

const TABS = ['live', 'report', 'business'] as const;
type Tab = (typeof TABS)[number];

export function FullDesk(props: { t: DeskWords; locale: Locale }) {
  return <DeskProvider locale={props.locale}><Desk {...props} /></DeskProvider>;
}

function Desk({ t, locale }: { t: DeskWords; locale: Locale }) {
  const desk = useDesk();
  const { business, conversations, current } = desk;
  const [tab, setTab] = useState<Tab>('live');
  const talked = conversations.filter((c) => c.messages.length > 1 || c.id === current?.id);
  return (
    <main className={styles.desk}>
      <header>
        <a className={styles.name} href={`/${locale}`}>Antesala</a>
        <h1>{business?.name ?? '\u00a0'}</h1>
        <nav aria-label={t.chat.title}>
          {TABS.map((id) => <button key={id} type="button" aria-current={tab === id || undefined} onClick={() => setTab(id)}>{t.tabs[id]}</button>)}
        </nav>
        <label className={styles.kind}><span className="visually-hidden">{t.kinds.label}</span>
          <select value={business?.kind ?? 'clinic'} disabled={!business} onChange={(event) => void desk.open(event.target.value as (typeof BUSINESS_KINDS)[number])}>
            {BUSINESS_KINDS.map((kind) => <option key={kind} value={kind}>{t.kinds[kind]}</option>)}
          </select>
        </label>
      </header>
      {/* The live view stays mounted, so a half-written message survives a look at the report. */}
      <div className={styles.live} hidden={tab !== 'live'}>
        <aside aria-label={t.chat.title}>
          <button type="button" className="button" data-tone="quiet" disabled={!business} onClick={() => void desk.talk().catch(() => {})}>{t.chat.fresh}</button>
          <ul>
            {talked.map((c) => (
              <li key={c.id}>
                <button type="button" aria-current={c.id === current?.id || undefined} onClick={() => desk.select(c.id)}>
                  <strong>{c.customerName ?? t.chat.you}</strong><time dateTime={c.updatedAt}>{business && sayTime(c.updatedAt, business.timeZone, locale)}</time>
                  <span data-waiting={c.status === 'waiting' || undefined}>{c.status === 'waiting' ? t.chat.status.waiting : c.lastMessage}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <Split key={desk.visit} t={t} locale={locale} editable />
      </div>
      {tab === 'report' && <div className={styles.scroll}><ReportPanel t={t} locale={locale} /></div>}
      {tab === 'business' && <div className={styles.scroll}><BusinessPanel t={t} /></div>}
    </main>
  );
}

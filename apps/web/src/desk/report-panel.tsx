'use client';

import { useEffect, useState } from 'react';
import type { Locale, Report } from '@antesala/contracts';
import { fill } from '@/i18n/fill';
import { ApiFailure, api, type Failure } from './api';
import type { DeskWords } from './chat';
import { useDesk } from './desk-context';
import styles from './report-panel.module.css';
import { money, sayMinute } from './time';

/** Loads the report again whenever a conversation or an appointment changes. */
export function useReport(wanted = true) {
  const desk = useDesk();
  const [report, setReport] = useState<Report | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const signal = `${desk.visit}:${desk.appointments.length}:${desk.conversations.map((c) => c.updatedAt).join()}`;
  const ready = wanted && desk.business !== null;
  useEffect(() => {
    if (!ready) return;
    let gone = false;
    api.report().then((r) => { if (!gone) { setReport(r); setFailure(null); } }, (e) => { if (!gone) setFailure(e instanceof ApiFailure ? e.code : 'server'); });
    return () => { gone = true; };
  }, [ready, signal]);
  return { report, failure };
}

/** Conversations by hour. Coral marks the ones that arrived while nobody was there. */
export function HoursChart({ report, t, locale }: { report: Report; t: DeskWords['report']; locale: Locale }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...report.byHour.map((h) => h.open + h.closed));
  const shown = active === null ? null : report.byHour[active]!;
  const describe = (h: Report['byHour'][number]) => `${sayMinute(h.hour * 60, locale)}: ${t.open} ${h.open}, ${t.closed} ${h.closed}`;
  return (
    <figure className={styles.chart}>
      <figcaption>
        <span>{t.chart}</span>
        <ul>
          <li data-kind="open">{t.open}</li>
          <li data-kind="closed">{t.closed}</li>
        </ul>
      </figcaption>
      <div
        className={styles.bars}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setActive(Math.min(23, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * 24))));
        }}
        onPointerLeave={() => setActive(null)}
      >
        {report.byHour.map((h) => (
          <div key={h.hour} data-active={active === h.hour || undefined}>
            {h.closed > 0 && <i data-kind="closed" style={{ blockSize: `${(h.closed / max) * 100}%` }} />}
            {h.open > 0 && <i data-kind="open" style={{ blockSize: `${(h.open / max) * 100}%` }} />}
          </div>
        ))}
        {/* One control for the whole chart: 24 separate bars would be too thin to touch. */}
        <input
          type="range" min={0} max={23} value={active ?? 12} aria-label={t.chart} aria-valuetext={describe(report.byHour[active ?? 12]!)}
          onFocus={() => setActive((hour) => hour ?? 12)} onBlur={() => setActive(null)} onChange={(event) => setActive(Number(event.target.value))}
        />
        {shown && (
          <p className={styles.tip} style={{ insetInlineStart: `${((shown.hour + 0.5) / 24) * 100}%` }} data-edge={shown.hour > 17 ? 'end' : shown.hour < 6 ? 'start' : undefined}>
            <strong>{sayMinute(shown.hour * 60, locale)}</strong>
            <span data-kind="open">{t.open}: {shown.open}</span>
            <span data-kind="closed">{t.closed}: {shown.closed}</span>
          </p>
        )}
      </div>
      <div className={styles.axis} aria-hidden="true">{[0, 6, 12, 18].map((h) => <span key={h}>{sayMinute(h * 60, locale)}</span>)}</div>
      <details className={styles.table}>
        <summary>{t.table}</summary>
        <table>
          <thead><tr><th scope="col">{t.hour}</th><th scope="col">{t.open}</th><th scope="col">{t.closed}</th></tr></thead>
          <tbody>{report.byHour.filter((h) => h.open + h.closed).map((h) => <tr key={h.hour}><th scope="row">{sayMinute(h.hour * 60, locale)}</th><td>{h.open}</td><td>{h.closed}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

export const leadText = (report: Report, t: DeskWords['report']) =>
  report.outsideHours ? fill(t.lead, { n: report.outsideHours, total: report.conversations, booked: report.outsideHoursBooked }) : t.leadNone;

export function ReportPanel({ t, locale }: { t: DeskWords; locale: Locale }) {
  const { business } = useDesk();
  const { report, failure } = useReport();
  const r = t.report;
  if (failure && !report) return <p className={styles.panel} role="alert">{t.errors[failure]}</p>;
  if (!report || !business) return <div className={styles.panel} aria-busy="true" />;
  const most = Math.max(1, ...report.services.map((s) => s.appointments));
  return (
    <div className={styles.panel}>
      <h2>{r.title}</h2>
      <p className={styles.lead}>{leadText(report, r)}</p>
      <dl className={styles.figures}>
        <div><dt>{r.conversations}</dt><dd>{report.conversations}</dd></div>
        <div><dt>{r.booked}</dt><dd>{report.booked}</dd></div>
        <div><dt>{r.handed}</dt><dd>{report.handedOver}</dd></div>
        <div><dt>{r.value}</dt><dd>{money(report.bookedCents, locale)}</dd></div>
      </dl>
      <div className={styles.pair}>
        <HoursChart report={report} t={r} locale={locale} />
        <section className={styles.services}>
          <h3>{r.services}</h3>
          <ul>
            {report.services.map((s) => (
              <li key={s.serviceId}>
                <span>{business.services.find((x) => x.id === s.serviceId)?.name}</span><strong>{s.appointments}</strong>
                <i style={{ inlineSize: `${(s.appointments / most) * 100}%` }} />
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className={styles.sample}>{r.sample}</p>
    </div>
  );
}

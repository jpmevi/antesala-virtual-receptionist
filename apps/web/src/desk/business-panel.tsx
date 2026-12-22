'use client';

import { useState, type FormEvent } from 'react';
import type { Business } from '@antesala/contracts';
import { fill } from '@/i18n/fill';
import { ApiFailure, api, type Failure } from './api';
import styles from './business-panel.module.css';
import type { DeskWords } from './chat';
import { useDesk } from './desk-context';
import { hoursOn } from './time';

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
let nextKey = 0;

function draftOf(b: Business) {
  return {
    facts: b.facts.map((f) => ({ ...f, key: nextKey++ })),
    services: b.services.map((s) => ({ id: s.id, name: s.name, minutes: String(s.minutes), price: String(s.priceCents / 100) })),
    // 2024-01-01 was a Monday, so these are Monday to Sunday.
    hours: Array.from({ length: 7 }, (_, i) => {
      const own = hoursOn(b.hours, `2024-01-0${i + 1}`)[0];
      return { open: Boolean(own), from: clock(own?.open ?? 540), to: clock(own?.close ?? 1020) };
    }),
  };
}

/** The information the receptionist answers with. A save applies from the next message on. */
export function BusinessPanel({ t }: { t: DeskWords }) {
  const { business, visit } = useDesk();
  if (!business) return <div className={styles.panel} aria-busy="true" />;
  return <Editor key={`${business.id}:${visit}`} t={t} business={business} />;
}

function Editor({ t, business }: { t: DeskWords; business: Business }) {
  const { setBusiness } = useDesk();
  const w = t.business;
  const [draft, setDraft] = useState(() => draftOf(business));
  const [status, setStatus] = useState<'clean' | 'dirty' | 'saving' | 'saved'>('clean');
  const [problem, setProblem] = useState<string | null>(null);
  const change = (next: Partial<typeof draft>) => {
    setDraft({ ...draft, ...next });
    setStatus('dirty');
    setProblem(null);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (draft.hours.some((h) => h.open && minutes(h.from) >= minutes(h.to))) return setProblem(w.hoursError);
    setStatus('saving');
    setProblem(null);
    try {
      setBusiness(await api.update({
        facts: draft.facts.map(({ topic, answer }) => ({ topic, answer })),
        services: draft.services.map((s) => ({ id: s.id, minutes: Math.round(Number(s.minutes)), priceCents: Math.round(Number(s.price) * 100) })),
        hours: draft.hours.flatMap((h, i) => (h.open ? [{ day: i + 1, open: minutes(h.from), close: minutes(h.to) }] : [])),
      }));
      setStatus('saved');
    } catch (error) {
      const code: Failure = error instanceof ApiFailure ? error.code : 'server';
      setProblem(t.errors[code]);
      setStatus('dirty');
    }
  };

  return (
    <form className={styles.panel} onSubmit={save}>
      <header>
        <h2>{w.title}</h2>
        <p>{w.text}</p>
      </header>
      <section>
        <h3>{w.facts}</h3>
        <ul className={styles.facts}>
          {draft.facts.map((fact, i) => {
            const set = (part: Partial<typeof fact>) => change({ facts: draft.facts.map((f) => (f.key === fact.key ? { ...f, ...part } : f)) });
            return (
              <li key={fact.key}>
                <input aria-label={`${w.topic} ${i + 1}`} value={fact.topic} required minLength={2} maxLength={60} placeholder={w.topic} onChange={(e) => set({ topic: e.target.value })} />
                <textarea aria-label={`${w.answer} ${i + 1}`} value={fact.answer} required minLength={2} maxLength={400} rows={2} placeholder={w.answer} onChange={(e) => set({ answer: e.target.value })} />
                <button type="button" onClick={() => change({ facts: draft.facts.filter((f) => f.key !== fact.key) })}>{fill(w.remove, { topic: fact.topic.toLowerCase() || i + 1 })}</button>
              </li>
            );
          })}
        </ul>
        {draft.facts.length < 20 && <button type="button" className="button" data-tone="quiet" onClick={() => change({ facts: [...draft.facts, { key: nextKey++, topic: '', answer: '' }] })}>{w.addFact}</button>}
      </section>
      <div className={styles.side}>
        <section>
          <h3>{w.services}</h3>
          <table>
            <thead><tr><th scope="col"><span className="visually-hidden">{w.services}</span></th><th scope="col">{w.minutes}</th><th scope="col">{w.price}</th></tr></thead>
            <tbody>
              {draft.services.map((s) => {
                const set = (part: Partial<typeof s>) => change({ services: draft.services.map((x) => (x.id === s.id ? { ...x, ...part } : x)) });
                return (
                  <tr key={s.id}>
                    <th scope="row">{s.name}</th>
                    <td><input type="number" inputMode="numeric" min={10} max={240} step={5} required aria-label={`${s.name}, ${w.minutes}`} value={s.minutes} onChange={(e) => set({ minutes: e.target.value })} /></td>
                    <td><input type="number" inputMode="decimal" min={0} max={10000} step="0.01" required aria-label={`${s.name}, ${w.price}`} value={s.price} onChange={(e) => set({ price: e.target.value })} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section>
          <h3>{w.hours}</h3>
          <ul className={styles.hours}>
            {draft.hours.map((h, i) => {
              const day = w.days[i]!;
              const set = (part: Partial<typeof h>) => change({ hours: draft.hours.map((x, k) => (k === i ? { ...x, ...part } : x)) });
              return (
                <li key={day}>
                  <label><input type="checkbox" checked={h.open} onChange={(e) => set({ open: e.target.checked })} />{day}</label>
                  {h.open ? (
                    <span>
                      <input type="time" step={900} required aria-label={`${day}, ${w.opens}`} value={h.from} onChange={(e) => set({ from: e.target.value })} />
                      <input type="time" step={900} required aria-label={`${day}, ${w.closes}`} value={h.to} onChange={(e) => set({ to: e.target.value })} />
                    </span>
                  ) : <span className={styles.closed}>{t.calendar.closed}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <footer>
        <p role="status" data-alert={problem ? true : undefined}>{problem ?? (status === 'saved' ? w.saved : status === 'dirty' ? w.unsaved : '')}</p>
        <button className="button" disabled={status !== 'dirty'}>{w.save}</button>
      </footer>
    </form>
  );
}

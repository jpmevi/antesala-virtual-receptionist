'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Locale, Message } from '@antesala/contracts';
import type { Dictionary } from '@/i18n';
import { ApiFailure, type Failure } from './api';
import styles from './chat.module.css';
import { useDesk } from './desk-context';
import { Icons } from './icons';
import { dayOf, sayDay, sayTime } from './time';
import { speak, useVoice } from './use-voice';

export type DeskWords = Pick<Dictionary, 'chat' | 'calendar' | 'appointment' | 'errors' | 'kinds' | 'tabs' | 'report' | 'business'>;
type Bubble = Pick<Message, 'author' | 'text'>;

export function Bubbles({ messages, t }: { messages: (Bubble & { id?: number })[]; t: Dictionary['chat'] }) {
  const names = { customer: t.you, assistant: t.assistant, person: t.team };
  return messages.map((m, i) => (
    <li key={m.id ?? `new-${i}`} className={styles.bubble} data-author={m.author} data-follows={messages[i - 1]?.author === m.author || undefined}>
      <span className={m.author === 'person' ? styles.author : 'visually-hidden'}>{names[m.author]}</span>
      <p dir="auto">{m.text}</p>
    </li>
  ));
}

/** What the page shows until the visitor's own business arrives: the same first screen, so nothing jumps. */
function Opening({ c }: { c: DeskWords['chat'] }) {
  return (
    <section className={styles.chat} aria-label={c.title} aria-busy="true">
      <header className={styles.head}>
        <div><h2>{c.title}</h2><p>{c.status.assistant}</p></div>
        <span className={styles.icon}>{Icons.mute}</span>
      </header>
      <ol className={styles.log}><Bubbles messages={[{ author: 'assistant', text: c.opening }]} t={c} /></ol>
      <div className={styles.foot}>
        <ul className={styles.suggestions}>{c.suggestions.clinic.map((s) => <li key={s}><button type="button" disabled>{s}</button></li>)}</ul>
        <form><input placeholder={c.placeholder} aria-label={c.placeholder} disabled /><button type="button" className={styles.send} aria-label={c.send} disabled>{Icons.send}</button></form>
        <p className={styles.engine}>{c.engine.rules}</p>
      </div>
    </section>
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function Chat({ t, locale, playing, onPlayed }: { t: DeskWords; locale: Locale; playing?: boolean; onPlayed?: () => void }) {
  const desk = useDesk();
  const { current, business } = desk;
  const [text, setText] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [as, setAs] = useState<'customer' | 'team'>('customer');
  const [problem, setProblem] = useState<Failure | 'blocked' | 'missing' | null>(null);
  const [aloud, setAloud] = useState(false);
  const log = useRef<HTMLOListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const spoken = useRef(0);
  const c = t.chat;
  const team = as === 'team' && current?.status === 'person';

  const send = useCallback(async (raw: string) => {
    const message = raw.trim();
    if (!message) return false;
    setProblem(null);
    setText('');
    setPending(message);
    try {
      if (team) await desk.answer(message);
      else await desk.send(message);
      return true;
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.code : 'server');
      setText(message);
      return false;
    } finally {
      setPending(null);
    }
  }, [desk, team]);

  const voice = useVoice(locale, { onText: setText, onDone: (heard) => void send(heard), onProblem: setProblem });

  // Keep the newest message in view, unless the reader scrolled up.
  const count = current?.messages.length ?? 0;
  useEffect(() => {
    const element = log.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
  }, [count, pending, current?.id]);

  useEffect(() => {
    const last = current?.messages.at(-1);
    if (!last) return;
    if (aloud && spoken.current && last.id > spoken.current && last.author !== 'customer') speak(last.text, locale);
    spoken.current = last.id;
  }, [aloud, current, locale]);

  // The example types and sends like a visitor would, against the real service.
  const latest = useRef({ desk, onPlayed });
  useEffect(() => {
    latest.current = { desk, onPlayed };
  });
  useEffect(() => {
    if (!playing || !business) return;
    let stopped = false;
    void (async () => {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      try {
        const { id } = await latest.current.desk.talk();
        for (const line of c.script[business.kind]) {
          await pause(still ? 300 : 700);
          for (let i = 1; !still && i <= line.length; i++) {
            if (stopped) return;
            setText(line.slice(0, i));
            await pause(26);
          }
          await pause(260);
          if (stopped) return;
          setText('');
          setPending(line);
          await latest.current.desk.send(line, id);
          setPending(null);
          await pause(still ? 500 : 1300);
        }
      } catch (error) {
        setProblem(error instanceof ApiFailure ? error.code : 'server');
      } finally {
        setPending(null);
        if (!stopped) latest.current.onPlayed?.();
      }
    })();
    return () => {
      stopped = true;
      setText('');
    };
    // The script belongs to one press of the button; later changes to the desk must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  if (!business || !current) return <Opening c={c} />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(text);
  };
  const act = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.code : 'server');
    }
  };
  const slots = current.status === 'assistant' && current.offer && current.offer.slots.length > 1 ? current.offer.slots : [];
  const sameDay = new Set(slots.map((s) => dayOf(s.start, business.timeZone))).size === 1;
  const suggestions = pending || playing || text ? []
    : slots.length ? slots.map((s) => `${sameDay ? '' : `${sayDay(dayOf(s.start, business.timeZone), locale).replace(',', '')} `}${locale === 'es' ? 'a las' : 'at'} ${sayTime(s.start, business.timeZone, locale)}`)
      : current.status === 'assistant' && count <= 1 ? c.suggestions[business.kind] : [];
  const errorText = problem && (problem === 'blocked' ? c.micBlocked : problem === 'missing' ? c.noVoice : t.errors[problem]);

  return (
    <section className={styles.chat} aria-label={c.title}>
      <header className={styles.head}>
        <div>
          <h2>{current.customerName ?? c.title}</h2>
          <p data-status={current.status}>{c.status[current.status]}</p>
        </div>
        <button type="button" className={styles.icon} aria-pressed={aloud} aria-label={c.readAloud} title={c.readAloud} onClick={() => setAloud(!aloud)}>{aloud ? Icons.sound : Icons.mute}</button>
      </header>
      {current.status === 'waiting' && (
        <div className={styles.waiting}>
          {current.reason && <p dir="auto">“{current.reason}”</p>}
          <button type="button" onClick={() => act(() => desk.handOver('person').then(() => setAs('team')))}>{c.take}</button>
        </div>
      )}
      {current.status === 'person' && (
        <div className={styles.modes}>
          <fieldset>
            <legend className="visually-hidden">{c.writeAs}</legend>
            {(['customer', 'team'] as const).map((who) => (
              <label key={who}><input type="radio" name="write-as" checked={as === who} onChange={() => setAs(who)} /><span>{who === 'team' ? c.team : c.you}</span></label>
            ))}
          </fieldset>
          <button type="button" onClick={() => act(() => desk.handOver('assistant').then(() => setAs('customer')))}>{c.giveBack}</button>
        </div>
      )}
      <ol ref={log} className={styles.log} aria-live="polite" tabIndex={0} aria-label={c.title}>
        <Bubbles messages={pending ? [...current.messages.filter((m, i, all) => !(i === all.length - 1 && m.author !== 'assistant' && m.text === pending)), { author: team ? 'person' : 'customer', text: pending }] : current.messages} t={c} />
        {pending && current.status === 'assistant' && <li className={styles.typing}><span className="visually-hidden">{c.typing}</span><i /><i /><i /></li>}
      </ol>
      <div className={styles.foot}>
        {suggestions.length > 0 && (
          <ul className={styles.suggestions}>
            {suggestions.map((s) => <li key={s}><button type="button" onClick={() => void send(s)}>{s}</button></li>)}
          </ul>
        )}
        {errorText && <p className={styles.problem} role="alert">{errorText}</p>}
        <form onSubmit={submit}>
          <input
            ref={field}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={500}
            placeholder={voice.listening ? c.listening : team ? c.placeholderTeam : c.placeholder}
            aria-label={team ? c.placeholderTeam : c.placeholder}
            readOnly={playing}
            autoComplete="off"
            enterKeyHint="send"
          />
          {voice.supported && !text && !team && (
            <button type="button" className={styles.icon} data-on={voice.listening || undefined} aria-pressed={voice.listening} aria-label={c.speak} title={c.speak} onClick={voice.listening ? voice.stop : voice.start}>{Icons.mic}</button>
          )}
          <button className={styles.send} aria-label={c.send} disabled={!text.trim() || pending !== null || playing}>{Icons.send}</button>
        </form>
        <p className={styles.engine}>{c.engine[business.engine]}</p>
      </div>
    </section>
  );
}

'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { Appointment, Locale } from '@antesala/contracts';
import { fill } from '@/i18n/fill';
import { ApiFailure, api, type Failure } from './api';
import { AppointmentDialog, type Draft } from './appointment-dialog';
import styles from './calendar.module.css';
import type { DeskWords } from './chat';
import { useDesk } from './desk-context';
import { Icons } from './icons';
import { addDays, dayOf, hoursOn, instant, minuteOf, sayDay, sayMinute, sayTime, shortName } from './time';

interface Drag {
  appointment: Appointment;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  moved: boolean;
  staffId: string;
  minute: number;
}

const SNAP = 15;
const place = (from: number, minutes: number, open: number): CSSProperties => ({ '--from': (from - open) / 60, '--long': minutes / 60 }) as CSSProperties;

/** One day, one column per person. Times on offer in the conversation appear here as outlines. */
export function Calendar({ t, locale, editable = false }: { t: DeskWords; locale: Locale; editable?: boolean }) {
  const desk = useDesk();
  const { business, appointments, current, fresh } = desk;
  const c = t.calendar;
  const zone = business?.timeZone ?? 'UTC';
  const [now, setNow] = useState<Date | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [problem, setProblem] = useState<Failure | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);

  const today = now ? dayOf(now, zone) : null;
  const offer = useMemo(() => (current?.status === 'assistant' ? (current.offer?.slots ?? []) : []), [current]);

  // The day follows the conversation: first to the times on offer, then to the new appointment.
  const newest = appointments.find((a) => fresh.has(a.id));
  const signal = offer.length ? `offer ${offer.map((s) => s.start + s.staffId).join()}` : newest ? `new ${newest.id} ${newest.start}` : `visit ${desk.visit}`;
  const [seen, setSeen] = useState('');
  if (business && today && signal !== seen) {
    setSeen(signal);
    const target = offer[0]?.start ?? newest?.start;
    const firstOpen = Array.from({ length: 8 }, (_, i) => addDays(today, i)).find((d) => {
      const last = hoursOn(business.hours, d).at(-1);
      return last && (d !== today || minuteOf(now!, zone) < last.close);
    });
    if (target) setDay(dayOf(target, zone));
    else if (!day || signal.startsWith('visit')) setDay(firstOpen ?? today);
  }

  const hours = business && day ? hoursOn(business.hours, day) : [];
  const all = business?.hours ?? [];
  const open = Math.floor(Math.min(...(hours.length ? hours : all).map((h) => h.open), 1440) / 60) * 60;
  const close = Math.ceil(Math.max(...(hours.length ? hours : all).map((h) => h.close), 0) / 60) * 60;
  const list = business && day ? appointments.filter((a) => dayOf(a.start, zone) === day) : [];
  const offered = offer.filter((s) => dayOf(s.start, zone) === day);
  const focusMinute = offered[0] ? minuteOf(offered[0].start, zone) : newest && dayOf(newest.start, zone) === day ? minuteOf(newest.start, zone) : null;

  useEffect(() => {
    const box = scroller.current;
    if (!box || focusMinute === null) return;
    const hour = parseFloat(getComputedStyle(box).getPropertyValue('--hour')) * parseFloat(getComputedStyle(document.documentElement).fontSize);
    box.scrollTo({ top: Math.max(0, ((focusMinute - open) / 60) * hour - hour), behavior: 'smooth' });
  }, [focusMinute, open, day]);

  if (!business || !day) return <section className={styles.calendar} aria-label={c.title} aria-busy="true"><div className={styles.blank} /></section>;

  const pick = (start: string) => {
    const sameDay = new Set(offer.map((s) => dayOf(s.start, zone))).size === 1;
    const date = new Date(`${dayOf(start, zone)}T12:00:00Z`);
    const dayWords = locale === 'es' ? `el ${date.getUTCDate()} de ${new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(date)} ` : `${new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date)} `;
    void desk.send(`${sameDay ? '' : dayWords}${locale === 'es' ? 'a las' : 'at'} ${sayTime(start, zone, locale)}`).catch((error) => setProblem(error instanceof ApiFailure ? error.code : 'server'));
  };

  // Dragging: the block follows the pointer exactly, and an outline shows where it will land.
  const canDrag = (a: Appointment, event: ReactPointerEvent) => editable && event.pointerType !== 'touch' && event.button === 0 && now !== null && Date.parse(a.start) > now.getTime();
  const onDown = (a: Appointment) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    dragged.current = false;
    if (!canDrag(a, event) || drag) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ appointment: a, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, moved: false, staffId: a.staffId, minute: minuteOf(a.start, zone) });
  };
  const onMove = (event: ReactPointerEvent) => {
    if (!drag || !columns.current) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    dragged.current = true;
    const box = columns.current.getBoundingClientRect();
    const index = Math.min(business.staff.length - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * business.staff.length)));
    const perMinute = box.height / (close - open);
    const length = (Date.parse(drag.appointment.end) - Date.parse(drag.appointment.start)) / 60_000;
    const raw = minuteOf(drag.appointment.start, zone) + dy / perMinute;
    const minute = Math.min(close - length, Math.max(open, Math.round(raw / SNAP) * SNAP));
    setDrag({ ...drag, dx, dy, moved: true, staffId: business.staff[index]!.id, minute });
  };
  const onUp = async () => {
    if (!drag) return;
    const { appointment: a, moved, staffId, minute } = drag;
    const start = instant(day, minute, zone);
    if (!moved || (staffId === a.staffId && start === new Date(a.start).toISOString())) return setDrag(null);
    setProblem(null);
    const length = Date.parse(a.end) - Date.parse(a.start);
    desk.keep({ ...a, staffId, start, end: new Date(Date.parse(start) + length).toISOString() });
    setDrag(null);
    try {
      desk.keep(await api.move(a.id, staffId, start));
    } catch (error) {
      desk.keep(a);
      setProblem(error instanceof ApiFailure ? error.code : 'server');
    }
  };

  const count = list.length === 1 ? c.one : fill(c.count, { n: list.length });
  const marks = Array.from({ length: (close - open) / 60 + 1 }, (_, i) => open + i * 60);
  const nowMinute = now && today === day ? minuteOf(now, zone) : null;

  return (
    <section className={styles.calendar} aria-label={c.title}>
      <header className={styles.head}>
        <div className={styles.day}>
          <h2>{sayDay(day, locale)}</h2>
          <p>{hours.length ? count : c.closed}</p>
        </div>
        <div className={styles.controls}>
          {day !== today && today && <button type="button" className={styles.today} onClick={() => setDay(today)}>{c.today}</button>}
          <button type="button" className={styles.arrow} aria-label={c.previous} onClick={() => setDay(addDays(day, -1))}>{Icons.left}</button>
          <button type="button" className={styles.arrow} aria-label={c.next} onClick={() => setDay(addDays(day, 1))}>{Icons.right}</button>
          {editable && <button type="button" className={`button ${styles.add}`} onClick={() => setDraft({ day, staffId: business.staff[0]!.id })}>{c.add}</button>}
        </div>
      </header>
      {(problem || !desk.online) && <p className={styles.problem} role="alert">{problem ? t.errors[problem] : t.errors.offline}</p>}
      <div className={styles.names} style={{ '--people': business.staff.length } as CSSProperties}>
        {business.staff.map((s) => <p key={s.id}><strong>{s.name}</strong><span>{s.role}</span></p>)}
      </div>
      <div ref={scroller} className={styles.scroller} tabIndex={-1}>
        <div className={styles.grid} style={{ '--hours': (close - open) / 60, '--people': business.staff.length } as CSSProperties}>
          <div className={styles.marks} aria-hidden="true">
            {marks.map((m) => <span key={m} style={place(m, 0, open)}>{sayMinute(m, locale).replace(':00', locale === 'es' ? ':00' : '')}</span>)}
          </div>
          <div ref={columns} className={styles.columns}>
            {marks.map((m) => <i key={m} className={styles.line} style={place(m, 0, open)} />)}
            {nowMinute !== null && nowMinute > open && nowMinute < close && <i className={styles.now} style={place(nowMinute, 0, open)}><span className="visually-hidden">{c.now}</span></i>}
            {business.staff.map((person, column) => (
              <ul key={person.id} aria-label={person.name} data-tint={column % 3}>
                {list.filter((a) => a.staffId === person.id).map((a) => {
                  const minutes = (Date.parse(a.end) - Date.parse(a.start)) / 60_000;
                  const held = drag?.moved && drag.appointment.id === a.id;
                  const service = business.services.find((s) => s.id === a.serviceId);
                  return (
                    <li key={a.id} style={{ ...place(minuteOf(a.start, zone), minutes, open), ...(held ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : {}) }} data-held={held || undefined}>
                      <button
                        type="button"
                        className={styles.block}
                        data-fresh={(fresh.has(a.id) && a.source === 'assistant') || undefined}
                        data-short={minutes < 45 || undefined}
                        data-movable={(editable && now !== null && Date.parse(a.start) > now.getTime()) || undefined}
                        disabled={!editable}
                        onPointerDown={onDown(a)}
                        onPointerMove={onMove}
                        onPointerUp={() => void onUp()}
                        onPointerCancel={() => setDrag(null)}
                        onKeyDown={(event) => event.key === 'Escape' && setDrag(null)}
                        onClick={() => {
                          if (dragged.current) dragged.current = false;
                          else setDraft({ appointment: a });
                        }}
                      >
                        <strong>{a.customerName}</strong>
                        <span>{sayTime(a.start, zone, locale)}{minutes >= 45 && service ? `, ${service.name.toLowerCase()}` : ''}</span>
                        {fresh.has(a.id) && a.source === 'assistant' && <em>{c.fresh}</em>}
                      </button>
                    </li>
                  );
                })}
                {offered.filter((s) => s.staffId === person.id).map((s) => (
                  <li key={s.start} className={styles.offer} style={place(minuteOf(s.start, zone), (Date.parse(s.end) - Date.parse(s.start)) / 60_000, open)}>
                    <button type="button" onClick={() => pick(s.start)} aria-label={fill(c.free, { time: sayTime(s.start, zone, locale), name: shortName(person.name) })}>
                      <strong>{sayTime(s.start, zone, locale)}</strong><span>{c.offered}</span>
                    </button>
                  </li>
                ))}
                {drag?.moved && drag.staffId === person.id && (
                  <li className={styles.landing} style={place(drag.minute, (Date.parse(drag.appointment.end) - Date.parse(drag.appointment.start)) / 60_000, open)}><span>{sayMinute(drag.minute, locale)}</span></li>
                )}
              </ul>
            ))}
          </div>
        </div>
      </div>
      {editable && <AppointmentDialog t={t} locale={locale} draft={draft} business={business} onClose={() => setDraft(null)} />}
    </section>
  );
}

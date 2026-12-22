'use client';

import { useState, type FormEvent } from 'react';
import type { Appointment, Business, Locale } from '@antesala/contracts';
import { Dialog } from '@/components/dialog';
import { fill } from '@/i18n/fill';
import { ApiFailure, api, type Failure } from './api';
import type { DeskWords } from './chat';
import { useDesk } from './desk-context';
import styles from './appointment-dialog.module.css';
import { freeTimes } from './free-times';
import { addDays, dayOf, hoursOn, instant, minuteOf, money, sayDay, sayMinute, sayTime } from './time';

export type Draft = { appointment: Appointment } | { day: string; staffId: string };

/** Shows, moves, cancels or creates an appointment. `key` it by draft so the form starts fresh. */
export function AppointmentDialog({ t, locale, draft, business, onClose }: { t: DeskWords; locale: Locale; draft: Draft | null; business: Business; onClose(): void }) {
  const existing = draft && 'appointment' in draft ? draft.appointment : null;
  const title = existing ? existing.customerName : t.calendar.add;
  return (
    <Dialog open={draft !== null} onClose={onClose} title={title} close={t.appointment.close}>
      {draft && <Form key={existing?.id ?? 'new'} t={t} locale={locale} draft={draft} business={business} onClose={onClose} />}
    </Dialog>
  );
}

function Form({ t, locale, draft, business, onClose }: { t: DeskWords; locale: Locale; draft: Draft; business: Business; onClose(): void }) {
  const desk = useDesk();
  const w = t.appointment;
  const zone = business.timeZone;
  const existing = 'appointment' in draft ? draft.appointment : null;
  const [openedAt] = useState(() => Date.now());
  const today = dayOf(new Date(openedAt), zone);
  const [staffId, setStaffId] = useState(existing?.staffId ?? ('staffId' in draft ? draft.staffId : ''));
  const offered = business.services.filter((s) => existing ? s.id === existing.serviceId : s.staffIds.includes(staffId));
  const [serviceId, setServiceId] = useState(existing?.serviceId ?? offered[0]?.id ?? '');
  const service = business.services.find((s) => s.id === serviceId) ?? offered[0]!;
  const minutes = existing ? (Date.parse(existing.end) - Date.parse(existing.start)) / 60_000 : service.minutes;
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i)).filter((d) => hoursOn(business.hours, d).length);
  // A new appointment starts on the first day with room, from the day on screen onwards.
  const [day, setDay] = useState(() => {
    if (existing) return dayOf(existing.start, zone);
    const from = 'day' in draft ? draft.day : today;
    return days.find((d) => d >= from && freeTimes({ business, appointments: desk.appointments, staffId, minutes, day: d }).length) ?? days[0] ?? today;
  });
  const times = freeTimes({ business, appointments: desk.appointments, staffId, minutes, day, except: existing?.id });
  const [minute, setMinute] = useState<number | null>(existing ? minuteOf(existing.start, zone) : null);
  const chosen = minute !== null && times.includes(minute) ? minute : (times[0] ?? null);
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [problem, setProblem] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  const past = existing ? Date.parse(existing.start) < openedAt : false;
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onClose();
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.code : 'server');
      setBusy(false);
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (chosen === null) return;
    const start = instant(day, chosen, zone);
    if (existing) return void run(async () => desk.keep(await api.move(existing.id, staffId, start)));
    const data = new FormData(event.currentTarget);
    const customerName = String(data.get('name')).trim();
    const customerPhone = String(data.get('phone')).trim();
    const found = {
      name: customerName.length < 2 ? w.nameError : undefined,
      phone: /^\+?[\d\s()-]{7,20}$/.test(customerPhone) && customerPhone.replace(/\D/g, '').length >= 7 ? undefined : w.phoneError,
    };
    setErrors(found);
    if (found.name || found.phone) {
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${found.name ? 'name' : 'phone'}"]`)?.focus();
      return;
    }
    void run(async () => desk.keep(await api.book({ serviceId: service.id, staffId, start, customerName, customerPhone })));
  };

  const staffChoices = business.staff.filter((s) => !existing || service.staffIds.includes(s.id));
  const reminder = existing?.reminder;
  const unchanged = existing && staffId === existing.staffId && instant(day, chosen ?? 0, zone) === new Date(existing.start).toISOString();

  return (
    <>
      {existing && (
        <dl className={styles.facts}>
          <div><dt>{w.service}</dt><dd>{service.name}, {money(service.priceCents, locale)}</dd></div>
          <div><dt>{w.when}</dt><dd>{sayDay(dayOf(existing.start, zone), locale)}, {sayTime(existing.start, zone, locale)}</dd></div>
          <div><dt>{w.person}</dt><dd>{business.staff.find((s) => s.id === existing.staffId)?.name}</dd></div>
          <div><dt>{w.phone}</dt><dd>{existing.customerPhone}</dd></div>
          <div><dt>{w.code}</dt><dd>{existing.code}</dd></div>
          <div className={styles.note}>
            <dt className="visually-hidden">{w.details}</dt>
            <dd>{w.source[existing.source]}. {reminder ? fill(w.reminder[reminder.status], { when: `${sayDay(dayOf(reminder.dueAt, zone), locale, 'short')}, ${sayTime(reminder.dueAt, zone, locale)}` }) : w.reminder.none}.</dd>
          </div>
        </dl>
      )}
      {!past && (
        <form className={styles.form} onSubmit={submit} noValidate>
          {existing && <p className={styles.move}>{w.move}<span>{w.moveHint}</span></p>}
          {!existing && (
            <>
              <label>{w.name}<input name="name" autoComplete="off" maxLength={80} aria-invalid={Boolean(errors.name)} aria-describedby="name-error" /></label>
              <p id="name-error" className={styles.error}>{errors.name}</p>
              <label>{w.phone}<input name="phone" type="tel" autoComplete="off" maxLength={20} aria-invalid={Boolean(errors.phone)} aria-describedby="phone-error" /></label>
              <p id="phone-error" className={styles.error}>{errors.phone}</p>
            </>
          )}
          <label>{w.person}
            <select value={staffId} onChange={(event) => {
              const id = event.target.value;
              setStaffId(id);
              if (!existing && !service.staffIds.includes(id)) setServiceId(business.services.find((s) => s.staffIds.includes(id))!.id);
            }}>
              {staffChoices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {!existing && (
            <label>{w.service}
              <select value={service.id} onChange={(event) => setServiceId(event.target.value)}>
                {offered.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.minutes} min</option>)}
              </select>
            </label>
          )}
          <div className={styles.pair}>
            <label>{w.day}
              <select value={day} onChange={(event) => setDay(event.target.value)}>{days.map((d) => <option key={d} value={d}>{sayDay(d, locale, 'short')}</option>)}</select>
            </label>
            <label>{w.time}
              <select value={chosen ?? ''} onChange={(event) => setMinute(Number(event.target.value))} disabled={!times.length}>
                {times.length ? times.map((m) => <option key={m} value={m}>{sayMinute(m, locale)}</option>) : <option value="">{w.noTimes}</option>}
              </select>
            </label>
          </div>
          {problem && <p className={styles.error} role="alert">{t.errors[problem]}</p>}
          <button className="button" disabled={busy || chosen === null || Boolean(unchanged)}>{existing ? w.save : w.book}</button>
        </form>
      )}
      {existing && !past && (asking ? (
        <div className={styles.ask}>
          <button type="button" className="button" data-tone="alert" disabled={busy} onClick={() => void run(() => desk.cancel(existing.id))}>{w.confirmCancel}</button>
          <button type="button" className="button" data-tone="quiet" onClick={() => setAsking(false)}>{w.keep}</button>
        </div>
      ) : <button type="button" className={styles.cancel} onClick={() => setAsking(true)}>{w.cancel}</button>)}
    </>
  );
}

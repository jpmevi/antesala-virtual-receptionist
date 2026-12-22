'use client';

import { useState } from 'react';
import type { Locale } from '@antesala/contracts';
import { useDesk } from './desk-context';
import { Calendar } from './calendar';
import { Chat, type DeskWords } from './chat';
import styles from './split.module.css';

/** The conversation next to the calendar it fills. On a phone they take turns, and the calendar comes forward when a booking lands. */
export function Split({ t, locale, editable, playing, onPlayed }: { t: DeskWords; locale: Locale; editable?: boolean; playing?: boolean; onPlayed?: () => void }) {
  const desk = useDesk();
  const [side, setSide] = useState<'chat' | 'calendar'>('chat');
  const [seen, setSeen] = useState(0);
  const booked = [...desk.fresh].length;
  if (side === 'calendar' && seen !== booked) setSeen(booked);
  else if (playing && booked > seen) setSide('calendar');

  if (desk.failure) {
    return (
      <div className={styles.failure} role="alert">
        <p>{t.errors[desk.failure]}</p>
        <button type="button" className="button" onClick={() => void desk.open(desk.business?.kind ?? 'clinic')}>{t.errors.retry}</button>
      </div>
    );
  }
  return (
    <div className={styles.split} data-side={side}>
      <div className={styles.switch} role="group" aria-label={`${t.chat.title}, ${t.calendar.title}`}>
        <button type="button" aria-pressed={side === 'chat'} onClick={() => setSide('chat')}>{t.chat.title}</button>
        <button type="button" aria-pressed={side === 'calendar'} onClick={() => setSide('calendar')}>
          {t.calendar.title}{side === 'chat' && booked > seen && <span>{t.calendar.fresh}</span>}
        </button>
      </div>
      <Chat t={t} locale={locale} playing={playing} onPlayed={onPlayed} />
      <Calendar t={t} locale={locale} editable={editable} />
      {!desk.business && <p className="visually-hidden" role="status">{t.errors.loading}</p>}
    </div>
  );
}

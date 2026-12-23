'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Appointment, Business, BusinessKind, Conversation, LiveEvent, Locale } from '@antesala/contracts';
import { ApiFailure, api, type Failure } from './api';

interface DeskState {
  business: Business | null;
  conversations: Conversation[];
  current: Conversation | null;
  appointments: Appointment[];
  /** Appointments created while this screen is open. */
  fresh: ReadonlySet<string>;
  failure: Failure | null;
  online: boolean;
  /** Changes each time another example business is opened. */
  visit: number;
  open(kind: BusinessKind): Promise<void>;
  select(id: string): void;
  talk(): Promise<Conversation>;
  send(text: string, id?: string): Promise<Conversation>;
  answer(text: string): Promise<void>;
  handOver(to: 'assistant' | 'person'): Promise<void>;
  keep(appointment: Appointment): void;
  cancel(id: string): Promise<void>;
  setBusiness(business: Business): void;
}

const HIDDEN_REST = 30_000;
const IDLE_REST = 10 * 60_000;
const Context = createContext<DeskState | null>(null);
export function useDesk() {
  const value = useContext(Context);
  if (!value) throw new Error('useDesk needs a DeskProvider');
  return value;
}

const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list]);
const RANGE = { before: 7, after: 37 };

export function DeskProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [business, setBusiness] = useState<Business | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<Failure | null>(null);
  const [online, setOnline] = useState(true);
  const [visit, setVisit] = useState(0);
  const known = useRef(new Set<string>());

  const loadAppointments = useCallback(async () => {
    const now = Date.now();
    const list = await api.appointments(new Date(now - RANGE.before * 86_400_000).toISOString(), new Date(now + RANGE.after * 86_400_000).toISOString());
    known.current = new Set(list.map((a) => a.id));
    setAppointments(list);
  }, []);

  const keep = useCallback((appointment: Appointment) => {
    if (appointment.status === 'cancelled') {
      setAppointments((list) => list.filter((a) => a.id !== appointment.id));
      return;
    }
    if (!known.current.has(appointment.id)) {
      known.current.add(appointment.id);
      setFresh((set) => new Set(set).add(appointment.id));
    }
    setAppointments((list) => upsert(list, appointment));
  }, []);
  /** Late answers never replace a newer version of the same conversation. */
  const keepConversation = useCallback((next: Conversation) => {
    setConversations((list) => {
      const old = list.find((c) => c.id === next.id);
      if (old && (old.messages.length > next.messages.length || (old.messages.length === next.messages.length && old.updatedAt > next.updatedAt))) return list;
      return upsert(list, next);
    });
  }, []);

  const start = useCallback(async (kind: BusinessKind, resume: boolean, gone: () => boolean = () => false) => {
    setFailure(null);
    try {
      const opened = await api.open(kind, locale, resume);
      if (gone()) return;
      await loadAppointments();
      if (gone()) return;
      setFresh(new Set());
      setBusiness(opened.business);
      setConversations(opened.conversations);
      setCurrentId(opened.conversations[0]!.id);
      setVisit((n) => n + 1);
    } catch (error) {
      if (!gone()) setFailure(error instanceof ApiFailure ? error.code : 'server');
    }
  }, [locale, loadAppointments]);
  const open = useCallback((kind: BusinessKind) => start(kind, false), [start]);

  // Coming back within a day finds the same copy, as long as the language matches.
  useEffect(() => {
    let gone = false;
    // The timer keeps a page that opens and closes at once from asking for two copies.
    const timer = setTimeout(() => void start('clinic', true, () => gone));
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [start]);

  useEffect(() => {
    if (!visit) return;
    let source: EventSource | null = null;
    let dropped = false;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
      if (source) return;
      source = new EventSource('/api/desk/live');
      source.onopen = () => {
        setOnline(true);
        // Something may have changed while the connection was down.
        if (dropped) {
          void loadAppointments().catch(() => {});
          void api.desk().then((desk) => desk.conversations.forEach(keepConversation)).catch(() => {});
        }
        dropped = false;
      };
      source.onerror = () => {
        dropped = true;
        setOnline(false);
      };
      source.onmessage = ({ data }) => {
        if (!data) return;
        const event = JSON.parse(data as string) as LiveEvent;
        if (event.type === 'appointment') keep(event.appointment);
        else if (event.type === 'conversation') keepConversation(event.conversation);
        else setBusiness(event.business);
      };
    };
    const stop = () => {
      dropped = true;
      source?.close();
      source = null;
    };
    // A forgotten tab should not keep the server and the database awake all night.
    const active = () => {
      clearTimeout(rest);
      rest = setTimeout(stop, document.hidden ? HIDDEN_REST : IDLE_REST);
      if (!document.hidden) watch();
    };
    active();
    const signs = ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const;
    signs.forEach((sign) => window.addEventListener(sign, active, { passive: true }));
    document.addEventListener('visibilitychange', active);
    return () => {
      clearTimeout(rest);
      signs.forEach((sign) => window.removeEventListener(sign, active));
      document.removeEventListener('visibilitychange', active);
      source?.close();
    };
  }, [visit, keep, keepConversation, loadAppointments]);

  const value = useMemo<DeskState>(() => {
    const id = currentId ?? '';
    return {
      business, conversations, appointments, fresh, failure, online, visit, open, keep, setBusiness,
      current: conversations.find((c) => c.id === currentId) ?? null,
      select: setCurrentId,
      async talk() {
        const next = await api.talk();
        keepConversation(next);
        setCurrentId(next.id);
        return next;
      },
      async send(text, to = id) {
        const next = await api.send(to, text);
        keepConversation(next);
        return next;
      },
      async answer(text) {
        keepConversation(await api.answer(id, text));
      },
      async handOver(to) {
        keepConversation(await api.handOver(id, to));
      },
      async cancel(appointment) {
        await api.cancel(appointment);
        setAppointments((list) => list.filter((a) => a.id !== appointment));
      },
    };
  }, [business, conversations, currentId, appointments, fresh, failure, online, visit, open, keep, keepConversation]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

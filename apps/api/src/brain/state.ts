import type { Business, Service, Slot } from '@antesala/contracts';

export type Awaiting = 'service' | 'day' | 'slot' | 'name' | 'phone' | 'cancel' | null;

/** What a conversation remembers between messages. Stored as JSON with the conversation. */
export interface BrainState {
  awaiting: Awaiting;
  serviceId: string | null;
  /** Local date, yyyy-MM-dd. */
  day: string | null;
  part: 'morning' | 'afternoon' | null;
  /** Minutes after midnight. */
  time: number | null;
  offer: Slot[];
  chosen: Slot | null;
  name: string | null;
  phone: string | null;
  misses: number;
}

export const emptyState = (): BrainState => ({
  awaiting: null, serviceId: null, day: null, part: null, time: null, offer: [], chosen: null, name: null, phone: null, misses: 0,
});

export interface KnownService extends Service {
  keywords: string[];
}

export interface TimeSearch {
  serviceId: string;
  day?: string | null;
  part?: 'morning' | 'afternoon' | null;
  time?: number | null;
}

export type BookingResult = { ok: true; code: string; slot: Slot } | { ok: false; reason: 'taken' | 'closed' };
export type CancelResult = { ok: true; serviceName: string; start: string } | { ok: false };

/** The only things an engine can do. Each one is tied to a single business and conversation. */
export interface DeskTools {
  /** Free times to offer. `exact` is false when nothing was free on the day that was asked for. */
  searchTimes(search: TimeSearch): Promise<{ slots: Slot[]; exact: boolean }>;
  book(slot: Slot, serviceId: string, name: string, phone: string): Promise<BookingResult>;
  cancel(code: string, phone: string): Promise<CancelResult>;
  callPerson(reason: string): Promise<void>;
}

export interface BrainInput {
  business: Business;
  services: KnownService[];
  text: string;
  state: BrainState;
  history: { author: 'customer' | 'assistant' | 'person'; text: string }[];
  now: Date;
  tools: DeskTools;
}

export interface Brain {
  reply(input: BrainInput): Promise<{ text: string; state: BrainState }>;
}

import { z } from 'zod';
import { BUSINESS_KINDS, LOCALES, type BusinessKind, type Locale } from './kinds.ts';

export * from './kinds.ts';

const id = z.uuid();
const instant = z.iso.datetime({ offset: true });

/** Minutes after midnight, in the time zone of the business. `day` is 1 for Monday and 7 for Sunday. */
export const hoursSchema = z
  .array(z.strictObject({ day: z.number().int().min(1).max(7), open: z.number().int().min(0).max(1440), close: z.number().int().min(0).max(1440) }))
  .max(14)
  .refine((list) => list.every((h) => h.open < h.close), 'Closing time must be after opening time.');
export type Hours = z.infer<typeof hoursSchema>;

export interface Service {
  id: string;
  key: string;
  name: string;
  minutes: number;
  priceCents: number;
  staffIds: string[];
}
export interface StaffMember {
  id: string;
  name: string;
  role: string;
}
export interface Fact {
  topic: string;
  answer: string;
}
export interface Business {
  id: string;
  kind: BusinessKind;
  locale: Locale;
  name: string;
  timeZone: string;
  phone: string;
  address: string;
  hours: Hours;
  facts: Fact[];
  staff: StaffMember[];
  services: Service[];
  /** "model" when a language model answers, "rules" when the built-in rules do. */
  engine: 'model' | 'rules';
  expiresAt: string;
}

export type AppointmentSource = 'assistant' | 'person' | 'sample';
export interface Appointment {
  id: string;
  code: string;
  staffId: string;
  serviceId: string;
  conversationId: string | null;
  customerName: string;
  customerPhone: string;
  start: string;
  end: string;
  source: AppointmentSource;
  status: 'booked' | 'cancelled';
  reminder: { dueAt: string; status: 'pending' | 'sent' | 'failed' | 'cancelled' } | null;
}

export interface Slot {
  start: string;
  end: string;
  staffId: string;
}

export type ConversationStatus = 'assistant' | 'waiting' | 'person' | 'closed';
export interface Message {
  id: number;
  author: 'customer' | 'assistant' | 'person';
  text: string;
  at: string;
}
export interface Conversation {
  id: string;
  status: ConversationStatus;
  customerName: string | null;
  customerPhone: string | null;
  reason: string | null;
  updatedAt: string;
  lastMessage: string | null;
  messages: Message[];
  /** Times on offer right now. The calendar draws them as outlines. */
  offer: { serviceId: string; slots: Slot[] } | null;
}

export type LiveEvent =
  | { type: 'appointment'; appointment: Appointment }
  | { type: 'conversation'; conversation: Conversation }
  | { type: 'business'; business: Business };

export interface Report {
  days: number;
  conversations: number;
  booked: number;
  handedOver: number;
  outsideHours: number;
  outsideHoursBooked: number;
  bookedCents: number;
  /** One entry per hour of the day, 0 to 23. */
  byHour: { hour: number; open: number; closed: number }[];
  services: { serviceId: string; appointments: number }[];
}

/** With `resume`, a visitor who already has a copy in that language gets it back. */
export const openSandbox = z.strictObject({ kind: z.enum(BUSINESS_KINDS), locale: z.enum(LOCALES), resume: z.boolean().default(false) });
export const sendMessage = z.strictObject({ text: z.string().trim().min(1).max(500) });
export const handOver = z.strictObject({ to: z.enum(['assistant', 'person']) });
export const range = z.strictObject({ from: instant, to: instant });
export const createAppointment = z.strictObject({
  serviceId: id,
  staffId: id,
  start: instant,
  customerName: z.string().trim().min(2).max(80),
  customerPhone: z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/),
});
export const moveAppointment = z.strictObject({ staffId: id, start: instant });
export const updateBusiness = z
  .strictObject({
    hours: hoursSchema,
    facts: z.array(z.strictObject({ topic: z.string().trim().min(2).max(60), answer: z.string().trim().min(2).max(400) })).max(20),
    services: z.array(z.strictObject({ id, minutes: z.number().int().min(10).max(240), priceCents: z.number().int().min(0).max(1_000_000) })).max(20),
  })
  .partial();

export type ApiErrorCode = 'invalid' | 'forbidden' | 'not_found' | 'slot_taken' | 'closed' | 'too_many' | 'expired' | 'server';
export interface ApiError {
  error: ApiErrorCode;
}

import { sql } from 'drizzle-orm';
import { bigserial, boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { BusinessKind, ConversationStatus, Fact, Hours, Locale } from '@antesala/contracts';
import type { BrainState } from './brain/state.ts';

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at('created_at').notNull().defaultNow();

/** Each visitor gets a private copy of a business. It is deleted when it expires. */
export const businesses = pgTable('businesses', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').$type<BusinessKind>().notNull(),
  locale: text('locale').$type<Locale>().notNull(),
  name: text('name').notNull(),
  timeZone: text('time_zone').notNull(),
  phone: text('phone').notNull(),
  address: text('address').notNull(),
  hours: jsonb('hours').$type<Hours>().notNull(),
  facts: jsonb('facts').$type<Fact[]>().notNull(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
}, (t) => [index('businesses_expires').on(t.expiresAt)]);

const business = () => uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' });

export const staff = pgTable('staff', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: business(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  position: integer('position').notNull(),
}, (t) => [index('staff_business').on(t.businessId)]);

export const services = pgTable('services', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: business(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  minutes: integer('minutes').notNull(),
  priceCents: integer('price_cents').notNull(),
  keywords: text('keywords').array().notNull(),
  position: integer('position').notNull(),
}, (t) => [uniqueIndex('services_business_key').on(t.businessId, t.key)]);

export const staffServices = pgTable('staff_services', {
  staffId: uuid('staff_id').notNull().references(() => staff.id, { onDelete: 'cascade' }),
  serviceId: uuid('service_id').notNull().references(() => services.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.staffId, t.serviceId] }), index('staff_services_service').on(t.serviceId)]);

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: business(),
  status: text('status').$type<ConversationStatus>().notNull().default('assistant'),
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'),
  reason: text('reason'),
  state: jsonb('state').$type<BrainState>().notNull(),
  outsideHours: boolean('outside_hours').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [index('conversations_business').on(t.businessId, t.updatedAt)]);

export const messages = pgTable('messages', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  author: text('author').$type<'customer' | 'assistant' | 'person'>().notNull(),
  text: text('text').notNull(),
  createdAt: createdAt(),
}, (t) => [index('messages_conversation').on(t.conversationId, t.id)]);

/** drizzle/0001_no_overlaps.sql adds the rule that stops two appointments from sharing a person and a time. */
export const appointments = pgTable('appointments', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull(),
  businessId: business(),
  staffId: uuid('staff_id').notNull().references(() => staff.id, { onDelete: 'cascade' }),
  serviceId: uuid('service_id').notNull().references(() => services.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull(),
  startsAt: at('starts_at').notNull(),
  endsAt: at('ends_at').notNull(),
  status: text('status').$type<'booked' | 'cancelled'>().notNull().default('booked'),
  source: text('source').$type<'assistant' | 'person' | 'sample'>().notNull(),
  createdAt: createdAt(),
}, (t) => [
  index('appointments_business_time').on(t.businessId, t.startsAt),
  uniqueIndex('appointments_business_code').on(t.businessId, t.code),
  check('appointments_order', sql`${t.endsAt} > ${t.startsAt}`),
]);

export const reminders = pgTable('reminders', {
  id: uuid('id').primaryKey().defaultRandom(),
  appointmentId: uuid('appointment_id').notNull().unique().references(() => appointments.id, { onDelete: 'cascade' }),
  dueAt: at('due_at').notNull(),
  status: text('status').$type<'pending' | 'sent' | 'failed' | 'cancelled'>().notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  sentAt: at('sent_at'),
}, (t) => [index('reminders_due').on(t.dueAt).where(sql`status = 'pending'`)]);

export const rateLimits = pgTable('rate_limits', {
  key: text('key').notNull(),
  windowStart: at('window_start').notNull(),
  hits: integer('hits').notNull().default(1),
}, (t) => [primaryKey({ columns: [t.key, t.windowStart] })]);

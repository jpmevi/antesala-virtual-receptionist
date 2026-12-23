import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, sql } from 'drizzle-orm';
import type { INestApplication } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Appointment, Business, Conversation, Report } from '@antesala/contracts';
import { createApp } from '../src/app.ts';
import { ModelBrain } from '../src/brain/model-brain.ts';
import { emptyState, type BrainInput } from '../src/brain/state.ts';
import { readConfig } from '../src/config.ts';
import { DB, type Database } from '../src/database.ts';
import { Live } from '../src/live.ts';
import { sendDueReminders } from '../src/reminders.ts';
import { appointments, reminders } from '../src/schema.ts';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://antesala:antesala@localhost:5432/antesala_test';
const origin = 'http://localhost:3000';
let app: INestApplication;
let db: Database;

beforeAll(async () => {
  const pool = new Pool({ connectionString: url });
  await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  await pool.query('truncate businesses, rate_limits cascade');
  await pool.end();
  app = await createApp(readConfig({ DATABASE_URL: url, SESSION_SECRET: 'test-secret-with-at-least-32-characters', WEB_ORIGIN: origin }));
  await app.init();
  db = app.get<Database>(DB);
});
afterAll(() => app.close());

async function visit(kind = 'clinic', locale = 'es') {
  const opened = await request(app.getHttpServer()).post('/api/sandbox').set('Origin', origin).send({ kind, locale }).expect(201);
  const cookie = opened.headers['set-cookie']![0]!.split(';')[0]!;
  const { business, conversations: [conversation] } = opened.body as { business: Business; conversations: [Conversation] };
  const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: object) => request(app.getHttpServer())[method](`/api/desk${path}`).set('Origin', origin).set('Cookie', cookie).send(body);
  const say = async (text: string) => (await call('post', `/conversations/${conversation.id}/messages`, { text }).expect(201)).body as Conversation;
  /** A free weekday far from the sample appointments. */
  const day = DateTime.now().setZone(business.timeZone).plus({ weeks: 5 }).startOf('week');
  return { business, conversation, cookie, call, say, day };
}

describe('a conversation', () => {
  it('books an appointment in Spanish, from the first message to the calendar', async () => {
    const { say, call, business } = await visit();
    expect((await say('Hola, quiero una limpieza dental')).messages.at(-1)!.text).toContain('Qué día');
    const offered = await say('el jueves por la mañana');
    expect(offered.offer!.slots.length).toBeGreaterThan(0);
    expect((await say('¿tienen parqueo?')).messages.at(-1)!.text).toContain('parqueo gratis');
    expect((await say('la primera')).messages.at(-1)!.text).toContain('nombre');
    expect((await say('Ana López')).messages.at(-1)!.text).toContain('número');
    const done = await say('5555 1234');
    const code = done.messages.at(-1)!.text.match(/[A-Z]{2}\d{4}/)![0];
    expect(done.offer).toBeNull();
    const from = new Date().toISOString();
    const to = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const list = (await call('get', `/appointments?from=${from}&to=${to}`).expect(200)).body as Appointment[];
    const mine = list.find((a) => a.code === code)!;
    expect(mine).toMatchObject({ customerName: 'Ana López', source: 'assistant', start: offered.offer!.slots[0]!.start });
    expect(business.services.find((s) => s.id === mine.serviceId)!.key).toBe('cleaning');

    expect((await say(`quiero cancelar ${code}, mi teléfono es 5555 9999`)).messages.at(-1)!.text).toContain('No encuentro');
    expect((await say(`${code} 5555 1234`)).messages.at(-1)!.text).toContain('Cancelé tu cita');
  });

  it('works in English and reaches an exact hour', async () => {
    const { say, business } = await visit('garage', 'en');
    const text = (await say("Hi, my battery is dead, can I come tomorrow at 10?")).messages.at(-1)!.text;
    expect(text).toMatch(/battery change/i);
    expect(business.engine).toBe('rules');
    expect((await say('How much is it?')).messages.at(-1)!.text).toContain('$90');
  });

  it('calls a person, stays quiet while they talk, and comes back', async () => {
    const { say, call, conversation } = await visit();
    expect(await say('quiero hablar con una persona')).toMatchObject({ status: 'waiting' });
    await call('post', `/conversations/${conversation.id}/answers`, { text: 'Hola, soy Paula.' }).expect(201);
    const quiet = await say('gracias, tengo una duda');
    expect(quiet.status).toBe('person');
    expect(quiet.messages.at(-1)!.author).toBe('customer');
    expect((await call('post', `/conversations/${conversation.id}/handover`, { to: 'assistant' })).body.status).toBe('assistant');
    expect((await say('hola')).messages.at(-1)!.author).toBe('assistant');
  });

  it('treats an emergency at the clinic as one', async () => {
    const { say } = await visit();
    const answer = await say('mi hijo no para de sangrar');
    expect(answer.status).toBe('waiting');
    expect(answer.messages.at(-1)!.text).toContain('emergencias');
  });
});

describe('the calendar', () => {
  const at = (day: DateTime, hour: number, minute = 0) => day.set({ hour, minute }).toUTC().toISO()!;

  it('lets one of twenty simultaneous bookings through', async () => {
    const { business, call, day } = await visit();
    const service = business.services.find((s) => s.key === 'cleaning')!;
    const body = { serviceId: service.id, staffId: service.staffIds[0], start: at(day, 10), customerName: 'Ana López', customerPhone: '5555 1234' };
    const answers = await Promise.all(Array.from({ length: 20 }, () => call('post', '/appointments', body)));
    expect(answers.filter((r) => r.status === 201)).toHaveLength(1);
    expect(answers.filter((r) => r.status === 409 && r.body.error === 'slot_taken')).toHaveLength(19);
  });

  it('refuses overlaps when moving, and closed hours', async () => {
    const { business, call, day } = await visit();
    const service = business.services.find((s) => s.key === 'cleaning')!;
    const make = (hour: number) => call('post', '/appointments', { serviceId: service.id, staffId: service.staffIds[0], start: at(day, hour), customerName: 'Ana López', customerPhone: '5555 1234' }).expect(201);
    await make(9);
    const { body: second } = await make(10);
    await call('patch', `/appointments/${second.id}`, { staffId: service.staffIds[0], start: at(day, 9, 30) }).expect(409, { error: 'slot_taken' });
    await call('patch', `/appointments/${second.id}`, { staffId: service.staffIds[0], start: at(day, 17, 30) }).expect(409, { error: 'closed' });
    await call('patch', `/appointments/${second.id}`, { staffId: service.staffIds[0], start: at(day, 14) }).expect(200);
    await call('delete', `/appointments/${second.id}`).expect(204);
    await call('delete', `/appointments/${second.id}`).expect(404);
  });
});

describe('access', () => {
  it('keeps every visitor in their own business', async () => {
    const [one, two] = [await visit(), await visit('salon')];
    await two.call('get', '').expect(200).expect((r) => expect(r.body.business.kind).toBe('salon'));
    await two.call('post', `/conversations/${one.conversation.id}/messages`, { text: 'hola' }).expect(404);
    await request(app.getHttpServer()).get('/api/desk').expect(401);
    await request(app.getHttpServer()).get('/api/desk').set('Cookie', 'antesala=forged').expect(401);
  });

  it('gives a returning visitor the same business, in one request', async () => {
    const { business, cookie, say } = await visit('salon');
    await say('hola');
    const back = (locale: string, session = cookie) => request(app.getHttpServer()).post('/api/sandbox').set('Origin', origin).set('Cookie', session).send({ kind: 'clinic', locale, resume: true }).expect(201);
    const same = await back('es');
    expect(same.body.business.id).toBe(business.id);
    expect(same.body.conversations[0].messages.length).toBeGreaterThan(2);
    expect(same.headers['set-cookie']).toBeUndefined();
    const translated = await back('en');
    expect(translated.body.business).toMatchObject({ kind: 'salon', locale: 'en' });
    expect((await back('es', 'antesala=forged')).body.business.id).not.toBe(business.id);
  });

  it('refuses other origins and unknown fields', async () => {
    const { cookie, call, conversation } = await visit();
    await request(app.getHttpServer()).post('/api/desk/conversations').set('Origin', 'https://evil.example').set('Cookie', cookie).expect(403);
    await call('post', `/conversations/${conversation.id}/messages`, { text: 'hola', author: 'person' }).expect(400);
    await call('post', `/conversations/${conversation.id}/messages`, { text: 'x'.repeat(501) }).expect(400);
    await call('patch', '', { hours: [{ day: 1, open: 600, close: 500 }] }).expect(400);
  });
});

it('uses new business information in the next answer', async () => {
  const { call, say, business } = await visit();
  await call('patch', '', { facts: [{ topic: 'Mascotas', answer: 'Se permiten perros guía.' }], services: [{ id: business.services[0]!.id, minutes: 60, priceCents: 9900 }] }).expect(200);
  expect((await say('¿aceptan mascotas?')).messages.at(-1)!.text).toContain('perros guía');
  expect((await say('¿cuánto cuesta la limpieza?')).messages.at(-1)!.text).toContain('US$99');
});

it('counts the week in the report', async () => {
  const { call, say } = await visit();
  const before = (await call('get', '/report').expect(200)).body as Report;
  expect(before.conversations).toBeGreaterThan(0);
  expect(before.byHour.reduce((n, h) => n + h.open + h.closed, 0)).toBe(before.conversations);
  await say('hola');
  expect(((await call('get', '/report')).body as Report).conversations).toBe(before.conversations + 1);
});

describe('reminders', () => {
  it('go out once, even with two runs at the same time, and retry after a failure', async () => {
    await db.execute(sql`update reminders set status = 'cancelled'`);
    const { business, call, day } = await visit();
    const service = business.services.find((s) => s.key === 'cleaning')!;
    const { body } = await call('post', '/appointments', { serviceId: service.id, staffId: service.staffIds[0], start: day.set({ hour: 11 }).toUTC().toISO(), customerName: 'Ana López', customerPhone: '5555 1234' }).expect(201);
    const later = new Date(Date.parse(body.start) - 3_600_000);
    const failing = vi.fn().mockRejectedValue(new Error('down'));
    expect(await sendDueReminders(db, failing, later)).toEqual({ sent: 0, failed: 1 });
    const send = vi.fn().mockResolvedValue(undefined);
    const retry = new Date(later.getTime() + 10 * 60_000);
    const runs = await Promise.all([sendDueReminders(db, send, retry), sendDueReminders(db, send, retry)]);
    expect(runs[0]!.sent + runs[1]!.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].text).toContain(body.code);
    const [row] = await db.select().from(reminders).innerJoin(appointments, eq(appointments.id, reminders.appointmentId)).where(and(eq(appointments.id, body.id)));
    expect(row!.reminders.status).toBe('sent');
  });
});

describe('the language model', () => {
  const chat = (message: object) => new Response(JSON.stringify({ choices: [{ message }] }));
  const tool = (name: string, args: object) => ({ content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
  const input = async (): Promise<BrainInput> => {
    const { business } = await visit();
    return {
      business, services: business.services.map((s) => ({ ...s, keywords: [] })), text: 'hola', state: emptyState(), history: [], now: new Date(),
      tools: { searchTimes: vi.fn().mockResolvedValue({ slots: [{ start: '2027-02-01T15:00:00.000Z', end: '2027-02-01T16:00:00.000Z', staffId: business.staff[0]!.id }], exact: true }), book: vi.fn().mockResolvedValue({ ok: true, code: 'AN1234' }), cancel: vi.fn(), callPerson: vi.fn() },
    };
  };

  it('cannot book a time that the calendar did not offer', async () => {
    const given = await input();
    const fetch = vi.fn()
      .mockResolvedValueOnce(chat(tool('book_appointment', { option: 1, name: 'Ana', phone: '55551234' })))
      .mockResolvedValueOnce(chat(tool('search_times', { service: 'cleaning', day: '2027-02-01' })))
      .mockResolvedValueOnce(chat(tool('book_appointment', { option: 4, name: 'Ana', phone: '55551234' })))
      .mockResolvedValueOnce(chat(tool('book_appointment', { option: 1, name: 'Ana', phone: '55551234' })))
      .mockResolvedValueOnce(chat({ content: 'Listo.' }));
    const answer = await new ModelBrain({ baseUrl: 'https://model.test/v1', apiKey: 'k', model: 'm', fetch }).reply(given);
    expect(answer.text).toBe('Listo.');
    expect(given.tools.book).toHaveBeenCalledTimes(1);
    expect(given.tools.book).toHaveBeenCalledWith(expect.objectContaining({ start: '2027-02-01T15:00:00.000Z' }), expect.any(String), 'Ana', '55551234');
  });

  it('gives up on an endless loop, so the rules can answer', async () => {
    const fetch = vi.fn().mockImplementation(async () => chat(tool('nothing', {})));
    await expect(new ModelBrain({ baseUrl: 'https://model.test/v1', apiKey: 'k', model: 'm', fetch }).reply(await input())).rejects.toThrow('did not finish');
    expect(fetch).toHaveBeenCalledTimes(6);
  });
});

it('tells open screens about a change, and lets go of the database when the last one closes', async () => {
  const { business, say } = await visit();
  const live = app.get(Live);
  await live.connect();
  const seen: string[] = [];
  const watching = live.of(business.id).subscribe(({ type }) => seen.push(type));
  await say('hola');
  await vi.waitFor(() => expect(seen).toContain('conversation'));
  const open = async () => Number((await db.execute(sql`select count(*) as n from pg_stat_activity where datname = current_database() and query like 'listen %'`)).rows[0]!.n);
  const before = await open();
  watching.unsubscribe();
  await vi.waitFor(async () => expect(await open()).toBeLessThan(before), { timeout: 7000, interval: 200 });
}, 12_000);

import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Ip, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import type { Request, Response } from 'express';
import { concatMap, interval, map, merge, type Observable } from 'rxjs';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { createAppointment, handOver, moveAppointment, openSandbox, range, sendMessage, updateBusiness, type LiveEvent } from '@antesala/contracts';
import { DB, type Database } from '../database.ts';
import { Businesses, type LoadedBusiness } from '../desk/businesses.ts';
import { Calendar } from '../desk/calendar.ts';
import { Conversations } from '../desk/conversations.ts';
import { Reports } from '../desk/reports.ts';
import { Live } from '../live.ts';
import { Problem, Valid } from './errors.ts';
import { Limits } from './limits.ts';
import { Desk, DeskGuard, Sessions } from './session.ts';

const Id = (name = 'id') => Param(name, new ParseUUIDPipe({ exceptionFactory: () => new Problem('not_found') }));

@Controller('api')
export class PublicController {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(Businesses) private readonly businesses: Businesses,
    @Inject(Conversations) private readonly conversations: Conversations,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Limits) private readonly limits: Limits,
  ) {}

  @Get('health')
  async health() {
    await this.db.execute(sql`select 1`);
    return { ok: true };
  }

  /** Gives the visitor a private copy of an example business, or the one from an earlier visit. */
  @Post('sandbox')
  async open(@Body(new Valid(openSandbox)) { kind, locale, resume }: z.infer<typeof openSandbox>, @Ip() ip: string, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const earlier = resume ? await this.sessions.find(request) : null;
    if (earlier?.business.locale === locale) {
      const conversations = await this.conversations.list(earlier.business.id);
      if (conversations.length) return { business: earlier.business, conversations };
    }
    kind = earlier?.business.kind ?? kind;
    await this.limits.use('sandbox', ip, 20, 3600);
    if (Math.random() < 0.05) await Promise.all([this.businesses.clean(), this.limits.clean()]);
    const id = await this.businesses.open(kind, locale);
    const desk = await this.businesses.load(id);
    const conversation = await this.conversations.start(desk);
    await this.sessions.give(response, id);
    return { business: desk.business, conversations: [conversation] };
  }
}

@Controller('api/desk')
@UseGuards(DeskGuard)
export class DeskController {
  constructor(
    @Inject(Businesses) private readonly businesses: Businesses,
    @Inject(Calendar) private readonly calendar: Calendar,
    @Inject(Conversations) private readonly conversations: Conversations,
    @Inject(Reports) private readonly reports: Reports,
    @Inject(Limits) private readonly limits: Limits,
    @Inject(Live) private readonly live: Live,
  ) {}

  @Get()
  async overview(@Desk() desk: LoadedBusiness) {
    return { business: desk.business, conversations: await this.conversations.list(desk.business.id) };
  }

  @Patch()
  update(@Desk() { business }: LoadedBusiness, @Body(new Valid(updateBusiness)) change: z.infer<typeof updateBusiness>) {
    return this.businesses.update(business.id, change);
  }

  @Get('report')
  report(@Desk() { business }: LoadedBusiness) {
    return this.reports.week(business.id, business.timeZone);
  }

  @Get('appointments')
  appointments(@Desk() { business }: LoadedBusiness, @Query(new Valid(range)) { from, to }: z.infer<typeof range>) {
    const [start, end] = [new Date(from), new Date(to)];
    if (end <= start || end.getTime() - start.getTime() > 45 * 86_400_000) throw new Problem('invalid');
    return this.calendar.between(business.id, start, end);
  }

  @Post('appointments')
  async book(@Desk() desk: LoadedBusiness, @Body(new Valid(createAppointment)) body: z.infer<typeof createAppointment>) {
    await this.limits.use('book', desk.business.id, 60, 600);
    const { serviceId, staffId, start, customerName: name, customerPhone: phone } = body;
    const result = await this.calendar.book(desk, { slot: { start, end: start, staffId }, serviceId, name, phone, source: 'person' });
    if (!result.ok) throw new Problem(result.reason === 'taken' ? 'slot_taken' : 'closed');
    return this.calendar.one(desk.business.id, result.id);
  }

  @Patch('appointments/:id')
  move(@Desk() desk: LoadedBusiness, @Id() id: string, @Body(new Valid(moveAppointment)) { staffId, start }: z.infer<typeof moveAppointment>) {
    return this.calendar.move(desk, id, staffId, new Date(start));
  }

  @Delete('appointments/:id')
  @HttpCode(204)
  cancel(@Desk() { business }: LoadedBusiness, @Id() id: string) {
    return this.calendar.cancel(business.id, id);
  }

  @Post('conversations')
  async start(@Desk() desk: LoadedBusiness) {
    await this.limits.use('conversation', desk.business.id, 30, 3600);
    return this.conversations.start(desk);
  }

  @Post('conversations/:id/messages')
  async receive(@Desk() desk: LoadedBusiness, @Id() id: string, @Body(new Valid(sendMessage)) { text }: z.infer<typeof sendMessage>) {
    await this.limits.use('message', desk.business.id, 40, 60);
    return this.conversations.receive(desk, id, text);
  }

  @Post('conversations/:id/answers')
  async answer(@Desk() { business }: LoadedBusiness, @Id() id: string, @Body(new Valid(sendMessage)) { text }: z.infer<typeof sendMessage>) {
    await this.limits.use('message', business.id, 40, 60);
    return this.conversations.answer(business.id, id, text);
  }

  @Post('conversations/:id/handover')
  handOver(@Desk() desk: LoadedBusiness, @Id() id: string, @Body(new Valid(handOver)) { to }: z.infer<typeof handOver>) {
    return this.conversations.handOver(desk, id, to);
  }

  /** Changes as they happen. Only ids travel through the database; what the screen gets is read again here. */
  @Sse('live')
  @Header('Cache-Control', 'no-cache, no-transform')
  @Header('X-Accel-Buffering', 'no')
  async stream(@Desk() { business }: LoadedBusiness): Promise<Observable<MessageEvent>> {
    // The answer starts once the database is listening, so nothing is missed in between.
    await this.live.connect();
    const load = async (type: LiveEvent['type'], id: string): Promise<LiveEvent> => {
      if (type === 'appointment') return { type, appointment: await this.calendar.one(business.id, id) };
      if (type === 'conversation') return { type, conversation: await this.conversations.one(business.id, id) };
      return { type, business: (await this.businesses.load(business.id)).business };
    };
    return merge(
      this.live.of(business.id).pipe(concatMap(({ type, id }) => load(type, id)), map((data) => ({ data }))),
      interval(25_000).pipe(map(() => ({ type: 'ping', data: '' }))),
    );
  }
}

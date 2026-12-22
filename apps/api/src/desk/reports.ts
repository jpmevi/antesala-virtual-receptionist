import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Report } from '@antesala/contracts';
import { DB, type Database } from '../database.ts';

export const REPORT_DAYS = 7;

@Injectable()
export class Reports {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Counts whole conversations of the last seven days. Greetings nobody answered are left out. */
  async week(businessId: string, timeZone: string): Promise<Report> {
    const scope = sql`
      select c.id, c.outside_hours, c.reason, extract(hour from c.created_at at time zone ${timeZone})::int as hour, booked.id is not null as booked, coalesce(booked.price_cents, 0) as price_cents
      from conversations c
      left join lateral (
        select a.id, s.price_cents from appointments a join services s on s.id = a.service_id
        where a.conversation_id = c.id and a.status = 'booked' order by a.created_at limit 1
      ) booked on true
      where c.business_id = ${businessId} and c.created_at > now() - make_interval(days => ${REPORT_DAYS})
        and (c.status = 'closed' or exists (select 1 from messages m where m.conversation_id = c.id and m.author = 'customer'))`;
    const [totals, hours, used] = await Promise.all([
      this.db.execute<Record<string, number>>(sql`
        with scope as (${scope})
        select count(*)::int as conversations, count(*) filter (where booked)::int as booked, count(*) filter (where reason is not null)::int as handed_over,
          count(*) filter (where outside_hours)::int as outside_hours, count(*) filter (where outside_hours and booked)::int as outside_hours_booked, coalesce(sum(price_cents), 0)::int as booked_cents
        from scope`),
      this.db.execute<{ hour: number; open: number; closed: number }>(sql`
        with scope as (${scope})
        select hour, count(*) filter (where not outside_hours)::int as open, count(*) filter (where outside_hours)::int as closed from scope group by hour`),
      this.db.execute<{ service_id: string; appointments: number }>(sql`
        select service_id, count(*)::int as appointments from appointments
        where business_id = ${businessId} and status = 'booked' and starts_at >= date_trunc('day', now()) and starts_at < now() + make_interval(days => ${REPORT_DAYS})
        group by service_id order by 2 desc`),
    ]);
    const t = totals.rows[0]!;
    return {
      days: REPORT_DAYS, conversations: t.conversations!, booked: t.booked!, handedOver: t.handed_over!, outsideHours: t.outside_hours!, outsideHoursBooked: t.outside_hours_booked!, bookedCents: t.booked_cents!,
      byHour: Array.from({ length: 24 }, (_, hour) => hours.rows.find((r) => r.hour === hour) ?? { hour, open: 0, closed: 0 }),
      services: used.rows.map((r) => ({ serviceId: r.service_id, appointments: r.appointments })),
    };
  }
}

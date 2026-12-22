import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, lt } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { z } from 'zod';
import type { Business, BusinessKind, Locale, updateBusiness } from '@antesala/contracts';
import { CONFIG, type Config } from '../config.ts';
import { announce } from '../changes.ts';
import { DB, type Database } from '../database.ts';
import { emptyState } from '../brain/state.ts';
import { say } from '../brain/say.ts';
import { Problem } from '../http/errors.ts';
import { appointments, businesses, conversations, messages, services, staff, staffServices } from '../schema.ts';
import { SAMPLE_PEOPLE, TEMPLATES, localFacts } from '../templates.ts';
import type { KnownService } from '../brain/state.ts';

export const SANDBOX_HOURS = 24;
export const newCode = (name: string) => {
  const letters = name.toUpperCase().normalize('NFD').replace(/[^A-Z]/g, '').padEnd(2, 'X').slice(0, 2);
  return `${letters}${randomInt(1000, 10_000)}`;
};

export interface LoadedBusiness {
  business: Business;
  services: KnownService[];
}

@Injectable()
export class Businesses {
  constructor(@Inject(DB) private readonly db: Database, @Inject(CONFIG) private readonly config: Config) {}

  /** Copies an example business, with a believable week of appointments, for one visitor. */
  async open(kind: BusinessKind, locale: Locale, now = new Date()): Promise<string> {
    const template = TEMPLATES[kind];
    return this.db.transaction(async (tx) => {
      const [business] = await tx.insert(businesses).values({
        kind, locale, name: template.name, timeZone: template.timeZone, phone: template.phone, address: template.address[locale],
        hours: template.hours, facts: localFacts(kind, locale), expiresAt: new Date(now.getTime() + SANDBOX_HOURS * 3_600_000),
      }).returning();
      const businessId = business!.id;
      const people = await tx.insert(staff).values(template.staff.map((s, position) => ({ businessId, name: s.name, role: s.role[locale], position }))).returning();
      const offered = await tx.insert(services).values(template.services.map((s, position) => ({
        businessId, key: s.key, name: s.name[locale], minutes: s.minutes, priceCents: s.priceCents, keywords: [...s.keywords.es, ...s.keywords.en], position,
      }))).returning();
      const serviceByKey = new Map(offered.map((s) => [s.key, s]));
      await tx.insert(staffServices).values(template.staff.flatMap((s, i) => s.services.map((key) => ({ staffId: people[i]!.id, serviceId: serviceByKey.get(key)!.id }))));

      // A repeatable pattern: busy in the morning, some gaps, quieter afternoons.
      const today = DateTime.fromJSDate(now, { zone: template.timeZone }).startOf('day');
      const rows: (typeof appointments.$inferInsert)[] = [];
      let person = 0;
      const used = new Set<string>();
      for (let d = -6; d <= 9; d++) {
        const day = today.plus({ days: d });
        for (const { open, close } of template.hours.filter((h) => h.day === day.weekday)) {
          template.staff.forEach((member, i) => {
            let minute = open + ((day.weekday + i * 2) % 3) * 30;
            for (let n = 0; minute < close; n++) {
              const service = serviceByKey.get(member.services[(n + day.weekday + i) % member.services.length]!)!;
              if (minute + service.minutes > close) break;
              if ((n * 5 + day.weekday * 3 + i * 7) % 7 < 4) {
                const name = SAMPLE_PEOPLE[person++ % SAMPLE_PEOPLE.length]!;
                const start = day.plus({ minutes: minute });
                let code = newCode(name);
                while (used.has(code)) code = newCode(name);
                used.add(code);
                rows.push({
                  code, businessId, staffId: people[i]!.id, serviceId: service.id, customerName: name,
                  customerPhone: `5555 0${100 + (person % 100)}`, startsAt: start.toJSDate(), endsAt: start.plus({ minutes: service.minutes }).toJSDate(), source: 'sample',
                });
              }
              minute += Math.ceil(service.minutes / 30) * 30 + ((n + i + day.weekday) % 3 === 0 ? 60 : 0);
            }
          });
        }
      }
      if (rows.length) await tx.insert(appointments).values(rows);
      await this.addPastConversations(tx, businessId, locale, today, rows, kind);
      return businessId;
    });
  }

  /** Earlier conversations, so the report has something to count on the first visit. They are labelled as examples there. */
  private async addPastConversations(tx: Parameters<Parameters<Database['transaction']>[0]>[0], businessId: string, locale: Locale, today: DateTime, rows: (typeof appointments.$inferInsert)[], kind: BusinessKind) {
    const past = [
      [1, 20, 'booked'], [1, 9, 'booked'], [1, 13, 'open'], [2, 21, 'booked'], [2, 11, 'booked'], [2, 7, 'booked'], [2, 16, 'person'], [3, 10, 'booked'], [3, 19, 'open'], [3, 22, 'booked'],
      [4, 9, 'booked'], [4, 15, 'open'], [4, 20, 'booked'], [5, 12, 'person'], [5, 10, 'booked'], [5, 6, 'booked'], [6, 21, 'open'], [6, 11, 'booked'],
    ] as const;
    const open = TEMPLATES[kind].hours;
    const values = past.map(([ago, hour, result]) => {
      const at = today.minus({ days: ago }).set({ hour, minute: (ago * 17 + hour * 7) % 60 });
      const minute = at.hour * 60 + at.minute;
      return {
        businessId, status: 'closed' as const, reason: result === 'person' ? (locale === 'es' ? 'Pidió hablar con una persona' : 'Asked for a person') : null, state: emptyState(),
        outsideHours: !open.some((h) => h.day === at.weekday && minute >= h.open && minute < h.close), createdAt: at.toJSDate(), updatedAt: at.toJSDate(),
      };
    });
    const created = await tx.insert(conversations).values(values).returning({ id: conversations.id });
    const future = rows.map((r) => r.code);
    let next = 0;
    for (const [i, [, , result]] of past.entries()) {
      if (result !== 'booked' || !future[next]) continue;
      await tx.update(appointments).set({ conversationId: created[i]!.id }).where(and(eq(appointments.businessId, businessId), eq(appointments.code, future[next]!)));
      next += 3;
    }
  }

  async load(id: string): Promise<LoadedBusiness> {
    const [row] = await this.db.select().from(businesses).where(and(eq(businesses.id, id), gt(businesses.expiresAt, new Date())));
    if (!row) throw new Problem('expired');
    const [people, offered] = await Promise.all([
      this.db.select().from(staff).where(eq(staff.businessId, id)).orderBy(asc(staff.position)),
      this.db.select().from(services).where(eq(services.businessId, id)).orderBy(asc(services.position)),
    ]);
    const links = people.length ? await this.db.select().from(staffServices).where(inArray(staffServices.staffId, people.map((p) => p.id))) : [];
    const known = offered.map(({ id: serviceId, key, name, minutes, priceCents, keywords }) => ({
      id: serviceId, key, name, minutes, priceCents, keywords, staffIds: people.filter((p) => links.some((l) => l.staffId === p.id && l.serviceId === serviceId)).map((p) => p.id),
    }));
    return {
      services: known,
      business: {
        id: row.id, kind: row.kind, locale: row.locale, name: row.name, timeZone: row.timeZone, phone: row.phone, address: row.address, hours: row.hours, facts: row.facts,
        staff: people.map(({ id: staffId, name, role }) => ({ id: staffId, name, role })),
        services: known.map(({ id: serviceId, key, name, minutes, priceCents, staffIds }) => ({ id: serviceId, key, name, minutes, priceCents, staffIds })),
        engine: this.config.MODEL_API_KEY ? 'model' : 'rules',
        expiresAt: row.expiresAt.toISOString(),
      },
    };
  }

  async update(id: string, change: z.infer<typeof updateBusiness>) {
    await this.db.transaction(async (tx) => {
      if (change.hours || change.facts) await tx.update(businesses).set({ hours: change.hours, facts: change.facts }).where(eq(businesses.id, id));
      for (const { id: serviceId, minutes, priceCents } of change.services ?? []) {
        await tx.update(services).set({ minutes, priceCents }).where(and(eq(services.id, serviceId), eq(services.businessId, id)));
      }
      await announce(tx, { businessId: id, type: 'business', id });
    });
    return (await this.load(id)).business;
  }

  /** Opens a conversation that starts with the greeting. */
  async greet(tx: Pick<Database, 'insert'>, business: Business, outsideHours: boolean) {
    const [conversation] = await tx.insert(conversations).values({ businessId: business.id, state: emptyState(), outsideHours }).returning();
    await tx.insert(messages).values({ conversationId: conversation!.id, author: 'assistant', text: say.greeting(business) });
    return conversation!.id;
  }

  /** Removes expired copies and everything in them. */
  async clean() {
    const gone = await this.db.delete(businesses).where(lt(businesses.expiresAt, new Date())).returning({ id: businesses.id });
    return gone.length;
  }
}

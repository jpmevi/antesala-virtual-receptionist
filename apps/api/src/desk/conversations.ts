import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Conversation } from '@antesala/contracts';
import { ModelBrain } from '../brain/model-brain.ts';
import { RulesBrain } from '../brain/rules-brain.ts';
import { say } from '../brain/say.ts';
import type { Brain, BrainInput, DeskTools } from '../brain/state.ts';
import { CONFIG, type Config } from '../config.ts';
import { announce } from '../changes.ts';
import { DB, type Database } from '../database.ts';
import { Problem } from '../http/errors.ts';
import { isOpenAt } from '../scheduling/availability.ts';
import { conversations, messages } from '../schema.ts';
import { Businesses, type LoadedBusiness } from './businesses.ts';
import { Calendar } from './calendar.ts';

export const MAX_MESSAGES = 80;

@Injectable()
export class Conversations {
  private readonly logger = new Logger('Conversations');
  private readonly rules: Brain = new RulesBrain();
  private readonly model: Brain | null;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(Calendar) private readonly calendar: Calendar,
    @Inject(Businesses) private readonly businesses: Businesses,
    @Inject(CONFIG) config: Config,
  ) {
    this.model = config.MODEL_API_KEY ? new ModelBrain({ baseUrl: config.MODEL_BASE_URL!, apiKey: config.MODEL_API_KEY, model: config.MODEL_NAME! }) : null;
  }

  async start({ business }: LoadedBusiness, now = new Date()): Promise<Conversation> {
    const id = await this.db.transaction(async (tx) => {
      const created = await this.businesses.greet(tx, business, !isOpenAt(business.hours, business.timeZone, now));
      await announce(tx, { businessId: business.id, type: 'conversation', id: created });
      return created;
    });
    return this.one(business.id, id);
  }

  async list(businessId: string): Promise<Conversation[]> {
    const rows = await this.db.select().from(conversations).where(and(eq(conversations.businessId, businessId), ne(conversations.status, 'closed'))).orderBy(desc(conversations.updatedAt)).limit(30);
    if (!rows.length) return [];
    const all = await this.db.select().from(messages).where(inArray(messages.conversationId, rows.map((r) => r.id))).orderBy(asc(messages.id));
    return rows.map((row) => toConversation(row, all.filter((m) => m.conversationId === row.id)));
  }

  async one(businessId: string, id: string): Promise<Conversation> {
    const [row] = await this.db.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.businessId, businessId)));
    if (!row) throw new Problem('not_found');
    return toConversation(row, await this.db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(asc(messages.id)));
  }

  /** A message from the customer, and the answer when no person has taken over. */
  async receive(loaded: LoadedBusiness, id: string, text: string, now = new Date()): Promise<Conversation> {
    const { business } = loaded;
    const saved = await this.db.transaction(async (tx) => {
      // The lock makes two quick messages wait for each other instead of answering from the same state.
      const [row] = await tx.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.businessId, business.id))).for('update');
      if (!row) throw new Problem('not_found');
      const history = await tx.select({ author: messages.author, text: messages.text }).from(messages).where(eq(messages.conversationId, id)).orderBy(asc(messages.id));
      if (history.length >= MAX_MESSAGES || row.status === 'closed') throw new Problem('closed');
      await tx.insert(messages).values({ conversationId: id, author: 'customer', text });
      await tx.update(conversations).set({ updatedAt: now }).where(eq(conversations.id, id));
      await announce(tx, { businessId: business.id, type: 'conversation', id });
      return { row, history };
    });
    if (saved.row.status !== 'assistant') return this.one(business.id, id);

    let reason: string | null = null;
    const tools: DeskTools = {
      searchTimes: (search) => this.calendar.search(loaded, search, now),
      book: (slot, serviceId, name, phone) => this.calendar.book(loaded, { slot, serviceId, name, phone, source: 'assistant', conversationId: id }, now),
      cancel: (code, phone) => this.calendar.cancelByCode(business.id, code, phone),
      callPerson: async (why) => { reason = why.slice(0, 300); },
    };
    const input: BrainInput = { business, services: loaded.services, text, state: saved.row.state, history: saved.history, now, tools };
    const { text: answer, state } = await this.think(input);

    await this.db.transaction(async (tx) => {
      const [fresh] = await tx.select({ status: conversations.status }).from(conversations).where(eq(conversations.id, id)).for('update');
      // A person may have taken over while the answer was being written. Theirs is the one that counts.
      if (fresh?.status === 'assistant') {
        await tx.insert(messages).values({ conversationId: id, author: 'assistant', text: answer });
        await tx.update(conversations).set({ state, customerName: state.name, customerPhone: state.phone, updatedAt: new Date(), ...(reason ? { status: 'waiting', reason } : {}) }).where(eq(conversations.id, id));
      }
      await announce(tx, { businessId: business.id, type: 'conversation', id });
    });
    return this.one(business.id, id);
  }

  private async think(input: BrainInput) {
    if (this.model) {
      try {
        return await this.model.reply(input);
      } catch (error) {
        this.logger.warn(`The language model failed, so the built-in rules answered: ${(error as Error).message}`);
      }
    }
    return this.rules.reply(input);
  }

  /** A message from the owner. Writing one takes over the conversation. */
  async answer(businessId: string, id: string, text: string) {
    await this.change(businessId, id, async (tx) => {
      await tx.insert(messages).values({ conversationId: id, author: 'person', text });
      await tx.update(conversations).set({ status: 'person', updatedAt: new Date() }).where(eq(conversations.id, id));
    });
    return this.one(businessId, id);
  }

  async handOver({ business }: LoadedBusiness, id: string, to: 'assistant' | 'person') {
    await this.change(business.id, id, async (tx) => {
      await tx.update(conversations).set({ status: to, updatedAt: new Date(), ...(to === 'assistant' ? { reason: null } : {}) }).where(eq(conversations.id, id));
      if (to === 'assistant') await tx.insert(messages).values({ conversationId: id, author: 'assistant', text: say.welcome(business) });
    });
    return this.one(business.id, id);
  }

  private change(businessId: string, id: string, work: (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => Promise<void>) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select({ status: conversations.status, total: sql<number>`(select count(*)::int from messages where conversation_id = ${id})` }).from(conversations).where(and(eq(conversations.id, id), eq(conversations.businessId, businessId))).for('update');
      if (!row) throw new Problem('not_found');
      if (row.status === 'closed' || row.total >= MAX_MESSAGES) throw new Problem('closed');
      await work(tx);
      await announce(tx, { businessId, type: 'conversation', id });
    });
  }
}

function toConversation(row: typeof conversations.$inferSelect, list: (typeof messages.$inferSelect)[]): Conversation {
  const { offer, chosen, serviceId } = row.state;
  const slots = chosen ? [chosen] : offer;
  return {
    id: row.id, status: row.status, customerName: row.customerName, customerPhone: row.customerPhone, reason: row.reason, updatedAt: row.updatedAt.toISOString(),
    lastMessage: list.at(-1)?.text ?? null,
    messages: list.map((m) => ({ id: m.id, author: m.author, text: m.text, at: m.createdAt.toISOString() })),
    offer: serviceId && slots.length ? { serviceId, slots } : null,
  };
}

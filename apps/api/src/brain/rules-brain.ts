import { DateTime } from 'luxon';
import { say } from './say.ts';
import { emptyState, type Brain, type BrainInput, type BrainState, type KnownService } from './state.ts';
import { findName, plain, understand, type Understood } from './understand.ts';

/**
 * Answers without a language model, so the project runs anywhere at no cost.
 * It also takes over when the model fails in the middle of a conversation.
 */
export class RulesBrain implements Brain {
  async reply(input: BrainInput): Promise<{ text: string; state: BrainState }> {
    const state = structuredClone(input.state);
    const text = await this.answer(input, state);
    return { text, state };
  }

  private async answer({ business: b, services, text: raw, now, tools }: BrainInput, state: BrainState): Promise<string> {
    const local = DateTime.fromJSDate(now, { zone: b.timeZone }).startOf('day');
    const opens = Math.floor(Math.min(...b.hours.map((h) => h.open), 1440) / 60) || 7;
    const heard = understand(raw, { locale: b.locale, services, now: local, opens });
    const { wants } = heard;

    if (b.kind === 'clinic' && wants.has('emergency')) {
      await tools.callPerson(raw);
      return say.emergency(b);
    }
    if (wants.has('person')) {
      await tools.callPerson(raw);
      return say.person(b);
    }
    if (state.awaiting === 'cancel' || wants.has('cancel')) {
      const finishing = state.awaiting === 'cancel' && !heard.code && !heard.phone && (wants.has('book') || wants.has('thanks'));
      if (!finishing) return this.cancel(heard, state, b, tools, now);
      Object.assign(state, emptyState());
    }

    // Questions can arrive in the middle of a booking. Answer, then pick up where we were.
    const fact = this.fact(heard, b);
    const answer = fact
      ?? (wants.has('address') ? say.address(b) : null)
      ?? (wants.has('price') ? (heard.service ?? this.service(state, services) ? say.price(b, heard.service ?? this.service(state, services)!) : say.prices(b)) : null)
      ?? (wants.has('hours') && !heard.service && heard.time === null ? say.hours(b) : null)
      ?? (wants.has('services') ? say.prices(b) : null);
    const booking = wants.has('book') || heard.service !== null || heard.day !== null || heard.time !== null || state.awaiting !== null;

    if (answer && !(wants.has('book') && heard.day)) {
      if (heard.service && !state.serviceId) state.serviceId = heard.service.id;
      if (state.awaiting) return `${answer} ${await this.again(state, b, services, now)}`;
      return `${answer} ${say.offerBooking(b)}`;
    }
    if (booking) return this.book(raw, heard, state, b, services, tools, now);
    if (wants.has('greeting')) return say.greeting(b);
    if (wants.has('thanks')) return say.welcome(b);
    if (/^(si|yes|yeah|sure|claro|ok|okay|dale|por favor|please)\b/.test(heard.text)) {
      state.awaiting = 'service';
      return this.book('', heard, state, b, services, tools, now);
    }
    state.misses += 1;
    if (state.misses >= 3) {
      state.misses = 0;
      await tools.callPerson(raw);
      return say.person(b);
    }
    return say.unknown(b);
  }

  private service = (state: BrainState, services: KnownService[]) => services.find((s) => s.id === state.serviceId) ?? null;

  /** Finds the business fact whose topic or wording matches the question. */
  private fact(heard: Understood, b: BrainInput['business']): string | null {
    const words = new Set(heard.text.split(/[^a-z0-9]+/).filter((w) => w.length > 3));
    let best: { score: number; answer: string } | null = null;
    for (const { topic, answer } of b.facts) {
      const topicWords = plain(topic).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
      const answerWords = new Set(plain(answer).split(/[^a-z0-9]+/).filter((w) => w.length > 4));
      const near = (a: string, c: string) => a === c || (a.length > 4 && c.length > 4 && a.slice(0, 5) === c.slice(0, 5));
      let score = 0;
      for (const w of words) {
        if (topicWords.some((t) => near(t, w))) score += 3;
        else if ([...answerWords].some((t) => near(t, w))) score += 1;
      }
      if (score >= 2 && score > (best?.score ?? 0)) best = { score, answer };
    }
    return best?.answer ?? null;
  }

  private async cancel(heard: Understood, state: BrainState, b: BrainInput['business'], tools: BrainInput['tools'], now: Date) {
    const phone = heard.phone ?? state.phone;
    state.awaiting = 'cancel';
    state.offer = [];
    if (heard.phone) state.phone = heard.phone;
    if (heard.code && phone) {
      const result = await tools.cancel(heard.code, phone);
      if (!result.ok) return say.notFound(b);
      Object.assign(state, { ...emptyState(), name: state.name, phone: state.phone });
      return say.cancelled(b, result.serviceName, result.start, now);
    }
    return say.askCancel(b);
  }

  /** Repeats the question that was open. */
  private async again(state: BrainState, b: BrainInput['business'], services: KnownService[], now: Date) {
    const service = this.service(state, services);
    if (state.awaiting === 'slot' && service && state.offer.length) return say.offer(b, service, state.offer, now, { exact: true, wanted: false });
    if (state.awaiting === 'name' && state.chosen) return say.askName(b, state.chosen, now);
    if (state.awaiting === 'phone' && state.name) return say.askPhone(b, state.name);
    if (state.awaiting === 'day' && service) return b.locale === 'es' ? '¿Qué día te queda bien?' : 'Which day suits you?';
    return say.askService(b);
  }

  private async book(raw: string, heard: Understood, state: BrainState, b: BrainInput['business'], services: KnownService[], tools: BrainInput['tools'], now: Date): Promise<string> {
    if (heard.service && heard.service.id !== state.serviceId) {
      Object.assign(state, { serviceId: heard.service.id, chosen: null, offer: [] });
    }
    const service = this.service(state, services);
    if (heard.phone) state.phone = heard.phone;
    const waitingFor = state.awaiting;

    // Picking one of the times on offer.
    if (waitingFor === 'slot' && service && !heard.service) {
      const picked = this.pick(heard, state, b);
      if (picked) {
        state.chosen = picked;
        return this.finish(state, b, service, tools, now);
      }
    }
    if (waitingFor === 'name' && state.chosen && service && heard.day === null && heard.time === null) {
      const name = findName(raw);
      if (!name) return say.badName(b);
      state.name = name;
      return this.finish(state, b, service, tools, now);
    }
    if (waitingFor === 'phone' && state.chosen && service && heard.day === null && !heard.service) {
      if (!heard.phone) return say.badPhone(b);
      return this.finish(state, b, service, tools, now);
    }

    if (heard.day) Object.assign(state, { day: heard.day, time: null, part: null });
    if (heard.part) state.part = heard.part;
    if (heard.time !== null) state.time = heard.time;
    if (!service) {
      state.awaiting = 'service';
      return say.askService(b);
    }
    if (!state.day && state.time === null && !state.part && !heard.wants.has('any')) {
      state.awaiting = 'day';
      return say.askDay(b, service);
    }
    return this.offer(state, b, service, tools, now);
  }

  private pick(heard: Understood, state: BrainState, b: BrainInput['business']) {
    const { offer } = state;
    const minuteOf = (iso: string) => {
      const local = DateTime.fromISO(iso, { zone: b.timeZone });
      return local.hour * 60 + local.minute;
    };
    if (heard.time !== null) {
      return offer.find((s) => minuteOf(s.start) === heard.time && (!heard.day || DateTime.fromISO(s.start, { zone: b.timeZone }).toISODate() === heard.day)) ?? null;
    }
    if (heard.day || heard.part) return null;
    if (heard.choice !== null) return offer.at(heard.choice) ?? null;
    if (heard.wants.has('any')) return offer[0] ?? null;
    // A bare hour, like "10" or "las 10 y media".
    const bare = heard.text.match(/^(?:las |la )?(\d{1,2})(?: y media)?[.!]?$/);
    if (bare) return offer.find((s) => Math.floor(minuteOf(s.start) / 60) % 12 === Number(bare[1]) % 12) ?? null;
    if (offer.length === 1 && /^(si|yes|yeah|sure|claro|ok|okay|dale|esa|ese|that|perfecto|perfect)/.test(heard.text)) return offer[0] ?? null;
    return null;
  }

  private async offer(state: BrainState, b: BrainInput['business'], service: KnownService, tools: BrainInput['tools'], now: Date, lead = '') {
    const wanted = state.day !== null || state.time !== null || state.part !== null;
    const { slots, exact } = await tools.searchTimes({ serviceId: service.id, day: state.day, part: state.part, time: state.time });
    state.offer = slots;
    state.chosen = null;
    if (!slots.length) {
      state.awaiting = 'day';
      return say.nothing(b);
    }
    state.awaiting = 'slot';
    return `${lead}${say.offer(b, service, slots, now, { exact, wanted })}`;
  }

  private async finish(state: BrainState, b: BrainInput['business'], service: KnownService, tools: BrainInput['tools'], now: Date): Promise<string> {
    const slot = state.chosen!;
    if (!state.name) {
      state.awaiting = 'name';
      return say.askName(b, slot, now);
    }
    if (!state.phone) {
      state.awaiting = 'phone';
      return say.askPhone(b, state.name);
    }
    const result = await tools.book(slot, service.id, state.name, state.phone);
    if (!result.ok) return this.offer(state, b, service, tools, now, `${say.taken(b)} `);
    const { name, phone } = state;
    Object.assign(state, { ...emptyState(), name, phone });
    return say.booked(b, service, slot, result.code, now);
  }
}

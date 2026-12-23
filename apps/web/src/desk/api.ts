import type { ApiErrorCode, Appointment, Business, Conversation, Report } from '@antesala/contracts';

export type Failure = ApiErrorCode | 'network';
export class ApiFailure extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiFailure('network');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new ApiFailure((data?.error as ApiErrorCode | undefined) ?? 'server');
  return data as T;
}

export const api = {
  open: (kind: string, locale: string, resume = false) => call<{ business: Business; conversations: Conversation[] }>('POST', '/sandbox', { kind, locale, resume }),
  desk: () => call<{ business: Business; conversations: Conversation[] }>('GET', '/desk'),
  update: (change: object) => call<Business>('PATCH', '/desk', change),
  report: () => call<Report>('GET', '/desk/report'),
  appointments: (from: string, to: string) => call<Appointment[]>('GET', `/desk/appointments?${new URLSearchParams({ from, to })}`),
  book: (body: object) => call<Appointment>('POST', '/desk/appointments', body),
  move: (id: string, staffId: string, start: string) => call<Appointment>('PATCH', `/desk/appointments/${id}`, { staffId, start }),
  cancel: (id: string) => call<void>('DELETE', `/desk/appointments/${id}`),
  talk: () => call<Conversation>('POST', '/desk/conversations'),
  send: (id: string, text: string) => call<Conversation>('POST', `/desk/conversations/${id}/messages`, { text }),
  answer: (id: string, text: string) => call<Conversation>('POST', `/desk/conversations/${id}/answers`, { text }),
  handOver: (id: string, to: 'assistant' | 'person') => call<Conversation>('POST', `/desk/conversations/${id}/handover`, { to }),
};

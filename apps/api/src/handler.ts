import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';

type Listener = (request: IncomingMessage, response: ServerResponse) => void;
let ready: Promise<Listener> | undefined;

/** The whole API as one function, for hosts that call a handler instead of keeping a server open. */
export default async function handler(request: IncomingMessage, response: ServerResponse) {
  ready ??= createApp(readConfig()).then(async (app) => {
    await app.init();
    return app.getHttpAdapter().getInstance() as Listener;
  });
  // A failed start must not stay cached, or every later request would fail too.
  const listener = await ready.catch((error) => {
    ready = undefined;
    throw error;
  });
  listener(request, response);
}

import handler from '@antesala/api/handler';
import type { NextApiRequest, NextApiResponse } from 'next';

export const config = { api: { bodyParser: false, externalResolver: true, responseLimit: false }, maxDuration: 300 };

/** Hands the untouched request to NestJS. Only used when API_URL is not set; see next.config.ts. */
export default function api(request: NextApiRequest, response: NextApiResponse) {
  // Next.js adds its own copies of these. NestJS reads them from the request again.
  Reflect.deleteProperty(request, 'query');
  Reflect.deleteProperty(request, 'cookies');
  return handler(request, response);
}

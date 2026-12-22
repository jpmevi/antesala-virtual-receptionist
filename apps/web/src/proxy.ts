import { NextResponse, type NextRequest } from 'next/server';

/** Sends the first visit to the language of the browser. */
export function proxy(request: NextRequest) {
  const spanish = request.headers.get('accept-language')?.trim().toLowerCase().startsWith('es');
  const response = NextResponse.redirect(new URL(spanish ? '/es' : '/en', request.url));
  response.headers.set('Vary', 'Accept-Language');
  return response;
}

export const config = { matcher: '/' };

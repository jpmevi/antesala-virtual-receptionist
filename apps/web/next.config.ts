import type { NextConfig } from 'next';

const development = process.env.NODE_ENV === 'development';
/**
 * With its own server, the API runs apart and this app forwards /api to it.
 * On Vercel it runs inside this app instead, in src/pages/api, so everything shares one address.
 */
const api = process.env.API_URL || (process.env.VERCEL ? null : 'http://localhost:4000');
const policy = [
  "default-src 'self'",
  // Pages are static files, so they cannot carry a nonce per request. React escapes everything a visitor writes.
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self'${development ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false, inlineCss: true },
  transpilePackages: ['@antesala/contracts'],
  serverExternalPackages: ['@antesala/api'],
  // Either way the browser only talks to this origin. The session cookie stays first-party and no CORS is needed.
  rewrites: async () => (api ? [{ source: '/api/:path*', destination: `${api}/api/:path*` }] : []),
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'Content-Security-Policy', value: policy },
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // The microphone is only used when the visitor presses the voice button.
      { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), microphone=(self)' },
    ],
  }],
};

export default nextConfig;

import coreWebVitals from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

const config = [
  ...coreWebVitals,
  ...typescript,
  { settings: { next: { rootDir: 'apps/web' } }, rules: { '@next/next/no-html-link-for-pages': 'off', '@typescript-eslint/no-unused-vars': ['warn', { varsIgnorePattern: '^_' }] } },
  { ignores: ['**/.next/', '**/dist/', '**/next-env.d.ts', '**/drizzle/'] },
];
export default config;

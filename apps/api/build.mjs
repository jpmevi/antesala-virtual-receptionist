import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
const common = { bundle: true, platform: 'node', target: 'node22', format: 'esm', logLevel: 'info' };

// The server keeps its packages in node_modules. Our own contracts are TypeScript, so they go inside.
await build({ ...common, entryPoints: ['src/main.ts', 'src/handler.ts'], outdir: 'dist', external: Object.keys(dependencies).filter((name) => !name.startsWith('@antesala/')).flatMap((name) => [name, `${name}/*`]) });

// The Lambda is a single file with everything it needs.
await build({
  ...common, entryPoints: ['src/lambda.ts'], outfile: 'dist/lambda/index.mjs', minify: true, external: ['pg-native'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});

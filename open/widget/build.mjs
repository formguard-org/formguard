// Build: IIFE snippet + lazy chunks, and the ESM package build.
//   dist/formguard.min.js              core (IIFE, auto-starts from the <script> tag)
//   dist/formguard.phone.min.js        lazy: libphonenumber-js (min metadata)
//   dist/formguard.email.min.js        lazy: email lists (free, role, typo, top) + disposable GCS
//   dist/formguard.lang-<code>.min.js  lazy: visitor messages for nl, de, fr, es (open/spec/messages.json)
//   dist/esm/index.js (+ chunks)       ESM for bundlers (npm "formguard"), dynamic import() for chunks
//   dist/sizes.json                    raw + gzip sizes (checked by test/size.test.ts)
// Regenerate list data first with `npm run lists` when open/lists changes.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const LANGUAGES = [...readFileSync(join(root, 'src/generated/messages.ts'), 'utf8').match(/export const LANGUAGES = \[(.*)\];/)[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
const dist = join(root, 'dist');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const banner = `/*! FormGuard ${pkg.version} | MIT | https://formguard.org */`;

const loaderPlugin = (file) => ({
  name: 'loader',
  setup(b) {
    b.onResolve({ filter: /^#loader$/ }, () => ({ path: join(root, 'src', file) }));
  },
});

const common = {
  bundle: true,
  minify: true,
  target: ['es2020', 'chrome90', 'firefox90', 'safari15'],
  legalComments: 'none',
  logLevel: 'warning',
};

rmSync(dist, { recursive: true, force: true });

// IIFE core + chunks (one file each, no splitting).
await build({ ...common, entryPoints: [join(root, 'src/iife.ts')], format: 'iife', outfile: join(dist, 'formguard.min.js'), banner: { js: banner }, plugins: [loaderPlugin('loader-iife.ts')] });
for (const name of ['phone', 'email']) {
  await build({ ...common, entryPoints: [join(root, `src/lazy/${name}.entry.ts`)], format: 'iife', outfile: join(dist, `formguard.${name}.min.js`), banner: { js: banner } });
}
// Language chunks: visitor messages generated from open/spec/messages.json (English is in the core).
for (const lang of LANGUAGES.filter((l) => l !== 'en')) {
  const contents = `import { messages } from './generated/messages.${lang}';\n(window.__formguardChunks ||= {})['lang-${lang}'] = { messages };\n`;
  await build({ ...common, stdin: { contents, resolveDir: join(root, 'src'), loader: 'ts', sourcefile: `lang-${lang}.entry.ts` }, format: 'iife', outfile: join(dist, `formguard.lang-${lang}.min.js`), banner: { js: banner } });
}

// ESM with code splitting: chunks are loaded through import().
await build({ ...common, entryPoints: [join(root, 'src/index.ts')], format: 'esm', splitting: true, outdir: join(dist, 'esm'), chunkNames: 'chunks/[name]-[hash]', banner: { js: banner }, plugins: [loaderPlugin('loader-esm.ts')] });

const sizes = {};
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.js')) {
      const buf = readFileSync(p);
      sizes[p.slice(dist.length + 1)] = { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length };
    }
  }
};
walk(dist);
writeFileSync(join(dist, 'sizes.json'), JSON.stringify(sizes, null, 2) + '\n');
for (const [f, s] of Object.entries(sizes)) console.log(`${f.padEnd(48)} ${String(s.raw).padStart(7)} B  ${String(s.gzip).padStart(6)} B gzip`);

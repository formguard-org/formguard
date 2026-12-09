// Build: IIFE snippet + lazy chunks, and the ESM package build.
//   dist/formguard.min.js              core (IIFE, auto-starts from the <script> tag)
//   dist/formguard.debug.min.js        lazy: debug view (?formguard-debug / data-debug)
//   dist/formguard.sha256.min.js       lazy: SHA-256 for pages without Web Crypto (plain HTTP)
//   dist/formguard.site.min.js         lazy: requests to the site's own URLs (allow.url, report)
//   dist/formguard.hints.min.js        lazy: the site's own phone markup hints (tel: link, JSON-LD), with the first phone request
//   dist/formguard.labels.min.js       lazy: field-label words in 47 languages (src/lazy/labels.ts)
//   dist/formguard.lang-<code>.min.js  lazy: visitor messages for every non-English language (open/spec/messages.json)
//   dist/esm/index.js (+ chunks)       ESM for bundlers (npm "formguard"), dynamic import() for chunks
//   dist/sizes.json                    raw + gzip sizes (checked by test/size.test.ts)
// No local checks, no bundled lists (open/spec/README.md §7): every verdict comes from the API.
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

// Private member names of the widget's own classes and records, shortened in the output (they
// never meet page code or the API: public API, config keys and request/response members are not
// listed). Keeps the core under its size gate.
const PRIVATE = /^(formFields|apiOn|syncToken|formState|checkField|queued|observer|dbg|asked|tokenInput|seen|scanTimer|releasing|pointerDown|listeners|labelsAsked|guard|ensureToken|decide|chunks|asking|apiFields|tokenCurrent|settled|scheduleApi|reported|onLeave|onAttempt|guarded|fieldOf|stateByApi|staleBlocking|scheduleScan|prepare|onInput|onClick|keepValue|collectPartial|askAllowed|applyResponse|apiResultFor|acceptSuggestion|allowUnknown|failedSig|inflight|inflightSig|holding|pending|ctx|msgs|cache|paint|safe|release|chunk|loader|sig|exp|timer|onAccept|onKeep|keep|level)$/;

const common = {
  mangleProps: PRIVATE,
  bundle: true,
  minify: true,
  target: ['es2020', 'chrome90', 'firefox90', 'safari15'],
  // Kept: the CC BY-SA 4.0 attribution of the label table (src/lazy/labels.ts, a /*! comment)
  // stays in the labels chunk (IIFE and ESM); no other source has a legal comment.
  legalComments: 'inline',
  logLevel: 'warning',
};

rmSync(dist, { recursive: true, force: true });

// IIFE core + chunks (one file each, no splitting).
await build({ ...common, entryPoints: [join(root, 'src/iife.ts')], format: 'iife', outfile: join(dist, 'formguard.min.js'), banner: { js: banner }, plugins: [loaderPlugin('loader-iife.ts')] });
// The label chunk's banner also names its data licence (CC BY-SA 4.0 requires the attribution).
const labelsBanner = `/*! FormGuard ${pkg.version} | MIT; label table CC BY-SA 4.0, words from en.wiktionary.org | https://formguard.org */`;
for (const name of ['debug', 'hints', 'labels', 'sha256', 'site', 'syntax']) {
  await build({ ...common, entryPoints: [join(root, `src/lazy/${name}.entry.ts`)], format: 'iife', outfile: join(dist, `formguard.${name}.min.js`), banner: { js: name === 'labels' ? labelsBanner : banner } });
}
// Language chunks: visitor messages generated from open/spec/messages.json (English is in the core).
for (const lang of LANGUAGES.filter((l) => l !== 'en')) {
  const contents = `import { messages } from './generated/messages.${lang}';\n(window.__formguardChunks ||= {})['lang-${lang}'] = { messages };\n`;
  await build({ ...common, stdin: { contents, resolveDir: join(root, 'src'), loader: 'ts', sourcefile: `lang-${lang}.entry.ts` }, format: 'iife', outfile: join(dist, `formguard.lang-${lang}.min.js`), banner: { js: banner } });
}

// ESM with code splitting: chunks are loaded through import().
await build({ ...common, entryPoints: [join(root, 'src/index.ts')], format: 'esm', splitting: true, outdir: join(dist, 'esm'), chunkNames: 'chunks/[name]-[hash]', banner: { js: banner }, plugins: [loaderPlugin('loader-esm.ts')] });

// ASCII-only output: esbuild escapes non-ASCII in strings but not in regular-expression
// literals, and a self-hosted copy served without `charset=utf-8` on a windows-1252 page then
// fails to parse (real-world survey 2026-12). \uXXXX is valid in both; astral characters only
// occur in u-flag regexes and strings, where \u{...} is valid. Each file must still compile.
const asciiOnly = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) asciiOnly(p);
    else if (p.endsWith('.js')) {
      const src = readFileSync(p, 'utf8');
      const out = src.replace(/[^\x00-\x7f]/gu, (c) => {
        const n = c.codePointAt(0);
        return n > 0xffff ? '\\u{' + n.toString(16) + '}' : '\\u' + n.toString(16).padStart(4, '0');
      });
      if (out !== src) {
        if (!p.includes('/esm/')) new Function(out); // syntax check (IIFE: compiled, not run)
        writeFileSync(p, out);
      }
    }
  }
};
asciiOnly(dist);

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

#!/usr/bin/env node
// Regenerates the artefacts derived from the lists in this directory:
//   ../widget/src/generated/lists.ts       free providers, role prefixes, typo map, top domains
//   ../widget/src/generated/disposable.ts  Golomb-coded set (GCS) of the disposable domains
//   ./dist/disposable.gcs.json             the same GCS for other clients (not committed)
//
// It also validates the lists (format, overlaps) and measures the GCS false-positive rate.
// Usage: node build.mjs [--check]   (--check: validate + measure, write nothing)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const widgetGen = join(here, '..', 'widget', 'src', 'generated');
const checkOnly = process.argv.includes('--check');

// GCS parameters. P = Rice parameter: false-positive probability per lookup is 2^-P.
// The salt can be bumped if a well-known real domain ever collides (the build fails then).
const GCS_P = 14;
const GCS_SALT = 'fgd1:';

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

function readLines(name) {
  const lines = readFileSync(join(here, name), 'utf8').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function fail(msg) {
  console.error('build.mjs: ' + msg);
  process.exit(1);
}

function checkDomainList(name, lines, { sorted = true } = {}) {
  const seen = new Set();
  lines.forEach((d, i) => {
    if (d !== d.trim().toLowerCase() || !DOMAIN_RE.test(d)) fail(`${name}:${i + 1}: not a lowercase ASCII domain: ${JSON.stringify(d)}`);
    if (seen.has(d)) fail(`${name}:${i + 1}: duplicate ${d}`);
    seen.add(d);
  });
  if (sorted) {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i - 1] >= lines[i]) fail(`${name}:${i + 1}: not sorted (LC_ALL=C sort -u)`);
    }
  }
  return seen;
}

// cyrb53 — public-domain 53-bit string hash by bryc.
// Source: https://github.com/bryc/code/blob/master/jshash/experimental/cyrb53.js (function cyrb53).
// Must stay byte-identical to widget/src/lazy/disposable.ts.
export function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function buildGcs(domains) {
  const n = domains.length;
  const range = n * 2 ** GCS_P;
  const vals = domains.map((d) => cyrb53(GCS_SALT + d) % range).sort((a, b) => a - b);
  const bits = [];
  let prev = 0;
  for (const v of vals) {
    const delta = v - prev;
    prev = v;
    let q = Math.floor(delta / 2 ** GCS_P);
    const r = delta % 2 ** GCS_P;
    while (q-- > 0) bits.push(1);
    bits.push(0);
    for (let b = GCS_P - 1; b >= 0; b--) bits.push((r >> b) & 1);
  }
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((b, i) => { if (b) bytes[i >> 3] |= 0x80 >> (i & 7); });
  return { n, p: GCS_P, salt: GCS_SALT, bytes, vals };
}

function gcsHas(gcs, domain) {
  const range = gcs.n * 2 ** gcs.p;
  const h = cyrb53(gcs.salt + domain) % range;
  let lo = 0, hi = gcs.vals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (gcs.vals[mid] === h) return true;
    if (gcs.vals[mid] < h) lo = mid + 1; else hi = mid - 1;
  }
  return false;
}

// Deterministic PRNG for the false-positive measurement (mulberry32, public domain).
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function measureFp(gcs, members, extraNegatives) {
  const rnd = mulberry32(20261207);
  const tlds = ['com', 'net', 'org', 'de', 'nl', 'fr', 'co.uk', 'io', 'info', 'be', 'es', 'it', 'ru', 'pl', 'com.br'];
  const alpha = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const N = 1_000_000;
  let fp = 0, tested = 0;
  for (let i = 0; i < N; i++) {
    const len = 3 + Math.floor(rnd() * 12);
    let s = '';
    for (let j = 0; j < len; j++) s += alpha[Math.floor(rnd() * alpha.length)];
    const d = s + '.' + tlds[Math.floor(rnd() * tlds.length)];
    if (members.has(d)) continue;
    tested++;
    if (gcsHas(gcs, d)) fp++;
  }
  const knownFp = extraNegatives.filter((d) => !members.has(d) && gcsHas(gcs, d));
  return { tested, fp, rate: fp / tested, knownFp };
}

// ---------------------------------------------------------------------------

const disposable = readLines('disposable_domains.txt');
const free = readLines('free_providers.txt');
const roles = readLines('role_prefixes.txt');
const top = readLines('top_domains.txt');
const typos = JSON.parse(readFileSync(join(here, 'domain_typos.json'), 'utf8'));

const dispSet = checkDomainList('disposable_domains.txt', disposable);
const freeSet = checkDomainList('free_providers.txt', free);
checkDomainList('top_domains.txt', top, { sorted: false }); // ordered by popularity
roles.forEach((r, i) => {
  if (!/^[a-z0-9._-]+$/.test(r)) fail(`role_prefixes.txt:${i + 1}: bad local part ${JSON.stringify(r)}`);
});
for (let i = 1; i < roles.length; i++) if (roles[i - 1] >= roles[i]) fail(`role_prefixes.txt:${i + 1}: not sorted`);
for (const d of top) if (!freeSet.has(d)) fail(`top_domains.txt: ${d} is not in free_providers.txt`);
for (const d of free) if (dispSet.has(d)) fail(`free_providers.txt: ${d} is also listed as disposable`);
for (const [bad, good] of Object.entries(typos)) {
  if (!DOMAIN_RE.test(bad) || !DOMAIN_RE.test(good)) fail(`domain_typos.json: bad entry ${bad} -> ${good}`);
  if (freeSet.has(bad)) fail(`domain_typos.json: ${bad} is a real provider (free_providers.txt) and must not be mapped`);
  if (bad === good) {
    // A pin: a real domain near a top domain that must never be "corrected" (skype.com -> sky.com).
    if (dispSet.has(bad)) fail(`domain_typos.json: pinned ${bad} is on the disposable list`);
    continue;
  }
  if (!freeSet.has(good)) fail(`domain_typos.json: target ${good} is not in free_providers.txt`);
}

const gcs = buildGcs(disposable);
const negatives = [...free, ...Object.values(typos), 'example.com', 'example.org', 'formguard.org'];
const fpRes = measureFp(gcs, dispSet, negatives);
if (fpRes.knownFp.length) fail(`GCS false positive on a known real domain: ${fpRes.knownFp.join(', ')} — bump GCS_SALT`);
for (const d of disposable) if (!gcsHas(gcs, d)) fail(`GCS lost member ${d}`);

const b64 = Buffer.from(gcs.bytes).toString('base64');
console.log(`disposable: ${gcs.n} domains -> GCS P=${gcs.p}: ${gcs.bytes.length} bytes (${(gcs.bytes.length * 8 / gcs.n).toFixed(2)} bits/domain), base64 ${b64.length} chars`);
console.log(`GCS false positives: ${fpRes.fp} / ${fpRes.tested} random non-member domains = ${(fpRes.rate * 100).toFixed(4)}% per lookup (theory 2^-${gcs.p} = ${(100 / 2 ** gcs.p).toFixed(4)}%); 0 of ${negatives.length} known real domains`);
const pins = Object.entries(typos).filter(([b, g]) => b === g).length;
console.log(`free providers: ${free.length}, role prefixes: ${roles.length}, typos: ${Object.keys(typos).length - pins} (+ ${pins} pinned real domains), top domains: ${top.length}`);

if (checkOnly) process.exit(0);

// Typo map grouped by target: the widget expands it at load time.
const byTarget = {};
for (const [bad, good] of Object.entries(typos)) (byTarget[good] ||= []).push(bad);

const header = '// GENERATED by open/lists/build.mjs from open/lists/*.txt|json — do not edit.\n';
mkdirSync(widgetGen, { recursive: true });
writeFileSync(join(widgetGen, 'lists.ts'), header +
  `export const FREE = ${JSON.stringify(free.join(' '))};\n` +
  `export const ROLES = ${JSON.stringify(roles.join(' '))};\n` +
  `/** Ordered by popularity: earlier entries win ties in the edit-distance suggestion. */\n` +
  `export const TOP = ${JSON.stringify(top.join(' '))};\n` +
  `/** target domain -> space-separated misspellings */\n` +
  `export const TYPOS: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(byTarget).map(([k, v]) => [k, v.join(' ')])), null, 0)};\n`);
writeFileSync(join(widgetGen, 'disposable.ts'), header +
  `// Golomb-Rice coded set of cyrb53(SALT + domain) mod (N * 2^P), sorted deltas, MSB-first.\n` +
  `// False-positive rate per lookup: 2^-P (measured ${(fpRes.rate * 100).toFixed(4)}% on ${fpRes.tested} random domains).\n` +
  `export const N = ${gcs.n};\nexport const P = ${gcs.p};\nexport const SALT = ${JSON.stringify(gcs.salt)};\n` +
  `export const DATA = ${JSON.stringify(b64)};\n`);
mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'disposable.gcs.json'), JSON.stringify({ n: gcs.n, p: gcs.p, salt: gcs.salt, hash: 'cyrb53', data: b64 }) + '\n');
console.log('wrote', join(widgetGen, 'lists.ts'), join(widgetGen, 'disposable.ts'), join(here, 'dist', 'disposable.gcs.json'));

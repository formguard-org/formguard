// Bundle-size gate. `npm test` builds first; run `node build.mjs` before running this alone.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const CORE_GZIP_LIMIT = 15 * 1024;
const sizesPath = new URL('../dist/sizes.json', import.meta.url);

describe('bundle size', () => {
  it('dist/sizes.json exists (run the build first)', () => expect(existsSync(sizesPath)).toBe(true));
  const sizes: Record<string, { raw: number; gzip: number }> = existsSync(sizesPath) ? JSON.parse(readFileSync(sizesPath, 'utf8')) : {};
  it(`core IIFE is <= ${CORE_GZIP_LIMIT} bytes gzip`, () => {
    expect(sizes['formguard.min.js'].gzip).toBeLessThanOrEqual(CORE_GZIP_LIMIT);
  });
  it(`core ESM entry is <= ${CORE_GZIP_LIMIT} bytes gzip`, () => {
    expect(sizes['esm/index.js'].gzip).toBeLessThanOrEqual(CORE_GZIP_LIMIT);
  });
  it('heavy data stays out of the core', () => {
    const core = readFileSync(new URL('../dist/formguard.min.js', import.meta.url), 'utf8');
    expect(core).not.toContain('mailinator'); // disposable list
    expect(core).not.toContain('kpnmail'); // free providers / typo map
    expect(core).not.toContain('countryCallingCodes'); // libphonenumber metadata
    expect(core).not.toContain('Bedoelde je'); // non-English messages are lazy chunks
    expect(core).not.toContain('Skipped forms'); // the debug view is a lazy chunk
  });
  it('every non-English language has its chunk', () => {
    const spec = JSON.parse(readFileSync(new URL('../../spec/messages.json', import.meta.url), 'utf8'));
    for (const l of spec.languages.filter((x: string) => x !== 'en')) expect(sizes[`formguard.lang-${l}.min.js`], l).toBeTruthy();
  });
  it('the debug view has its chunk', () => expect(sizes['formguard.debug.min.js']).toBeTruthy());
  it('the label table, the SHA-256 fallback and the allow-list/report code are lazy chunks', () => {
    for (const c of ['hints', 'labels', 'sha256', 'site']) expect(sizes[`formguard.${c}.min.js`], c).toBeTruthy();
    const core = readFileSync(new URL('../dist/formguard.min.js', import.meta.url), 'utf8');
    const labels = readFileSync(new URL('../dist/formguard.labels.min.js', import.meta.url), 'utf8');
    expect(labels).toMatch(/\\u7535\\u8bdd/i); // 电话 (Chinese: telephone), escaped
    expect(core).not.toMatch(/\\u7535\\u8bdd/i);
    // the label table's CC BY-SA 4.0 attribution (Wiktionary) travels with it, IIFE and ESM (review M4)
    expect(labels).toContain('CC BY-SA 4.0');
    expect(labels).toContain('wiktionary.org');
    const esm = readdirSync(new URL('../dist/esm/chunks/', import.meta.url)).find((f) => f.startsWith('labels-'));
    expect(readFileSync(new URL('../dist/esm/chunks/' + esm, import.meta.url), 'utf8')).toContain('CC BY-SA 4.0');
    expect(core).not.toContain('Wiktionary');
  });
  it('every built file is ASCII-only (a page served in another charset cannot garble it)', () => {
    const files = [...readdirSync(new URL('../dist/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => '../dist/' + f),
      ...readdirSync(new URL('../dist/esm/', import.meta.url), { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => '../dist/esm/' + f)];
    expect(files.length).toBeGreaterThan(15);
    for (const f of files) expect([f, /[^\x00-\x7f]/.test(readFileSync(new URL(f, import.meta.url), 'utf8'))]).toEqual([f, false]);
  });
  it('no local check code: no email-list or phone chunk (open/spec/README.md §7)', () => {
    expect(Object.keys(sizes).filter((f) => /email|phone/.test(f))).toEqual([]);
  });
  it('the core defaults to the API and, without a script URL, to the formguard.org/v1/ chunks', () => {
    const core = readFileSync(new URL('../dist/formguard.min.js', import.meta.url), 'utf8');
    expect(core).toContain('https://api.formguard.org');
    expect(core).toContain('https://formguard.org/v1/');
  });
});

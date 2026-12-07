// Bundle-size gate. `npm test` builds first; run `node build.mjs` before running this alone.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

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
  });
  it('every non-English language has its chunk', () => {
    for (const l of ['nl', 'de', 'fr', 'es']) expect(sizes[`formguard.lang-${l}.min.js`], l).toBeTruthy();
  });
});

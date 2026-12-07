// Differential test of the IDNA subset against the Python reference (see gen_idna_cases.py).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { canonicalEmail } from '../src/spec';

const cases: { input: string; domain: string | null; canonical?: string | null }[] = JSON.parse(
  readFileSync(new URL('./fixtures/idna_cases.json', import.meta.url), 'utf8'),
);

// Inputs where the browser-URL-based subset knowingly differs from Python idna 3.x.
// Each entry is documented in README.md ("IDNA subset"). Keep this list short and explicit.
export const KNOWN_DIVERGENCES: Record<string, string> = {};

describe('IDNA subset vs reference', () => {
  it(`matches the reference on ${cases.length} cases (except documented divergences)`, () => {
    const diffs: string[] = [];
    for (const c of cases) {
      const got = canonicalEmail(c.input);
      const dom = got ? got.domain : null;
      const okDomain = dom === c.domain;
      const okCanon = c.canonical === undefined || (got ? got.canonical : null) === c.canonical;
      if ((!okDomain || !okCanon) && !(c.input in KNOWN_DIVERGENCES)) {
        diffs.push(`${JSON.stringify(c.input)}: got ${JSON.stringify(got)} want ${JSON.stringify(c)}`);
      }
    }
    expect(diffs).toEqual([]);
  });
});

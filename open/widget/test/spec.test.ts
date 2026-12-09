import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { canonicalEmail, emailHash, valueHash, pyTrim, sendableValue } from '../src/spec';

const vectors = JSON.parse(readFileSync(new URL('../../spec/vectors.json', import.meta.url), 'utf8'));

describe('spec §2 email vectors', () => {
  for (const v of vectors.emails) {
    it(JSON.stringify(v.input), async () => {
      const c = canonicalEmail(v.input);
      expect(c !== null).toBe(v.hashable);
      expect(c ? c.domain : null).toBe(v.domain);
      expect(c ? c.canonical : null).toBe(v.canonical);
      expect(await emailHash(v.input)).toBe(v.hash);
    });
  }
});

describe('spec §3 value vectors', () => {
  for (const v of vectors.values) {
    it(JSON.stringify(v.input), async () => {
      expect(await valueHash(v.input)).toBe(v.hash);
      expect(sendableValue(v.input)).toBe(v.sendable);
    });
  }
});

describe('trim matches Python str.strip()', () => {
  it('strips U+001C-U+001F and U+0085 but not U+FEFF', () => {
    expect(pyTrim('\x1c\x85 a 　')).toBe('a');
    expect(pyTrim('﻿a')).toBe('﻿a');
  });
});

describe('SHA-256 fallback (non-secure contexts)', () => {
  it('matches node:crypto on assorted inputs and lengths', async () => {
    const { createHash } = await import('node:crypto');
    const { sha256HexSync } = await import('../src/sha256');
    const inputs = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), '用户@xn--fsqu00a.xn--fiqs8s', '😀'.repeat(40)];
    for (const s of inputs) {
      expect(sha256HexSync(new TextEncoder().encode(s))).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });
  it('passes every spec vector without Web Crypto', async () => {
    const { sha256HexSync } = await import('../src/sha256');
    for (const v of vectors.emails.filter((x: { hashable: boolean }) => x.hashable)) {
      expect(sha256HexSync(new TextEncoder().encode(v.canonical))).toBe(v.hash);
    }
    for (const v of vectors.values) expect(sha256HexSync(new TextEncoder().encode(pyTrim(v.input)))).toBe(v.hash);
  });
});

describe('spec §2.1 syntax vectors', async () => {
  const { syntaxError, fallbackError } = await import('../src/lazy/syntax');
  const sv = JSON.parse(readFileSync(new URL('../../spec/syntax-vectors.json', import.meta.url), 'utf8'));
  for (const v of sv.vectors) {
    it(`${v.type} ${JSON.stringify(v.input).slice(0, 80)} (${v.note})`, () => {
      expect(syntaxError(v.type, pyTrim(v.input))).toBe(v.syntax);
      expect(fallbackError(v.type, pyTrim(v.input))).toBe(v.fallback);
    });
  }
});

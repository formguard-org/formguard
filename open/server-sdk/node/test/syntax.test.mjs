// Value syntax (open/spec/README.md §2.1): every vector in open/spec/syntax-vectors.json (read
// from open/spec, not a copy), `syntax` and `fallback`, through the exported syntaxError() and
// fallbackError(). The one-call helper's use of it is in verify.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { syntaxError, fallbackError } from '../dist/esm/index.js';
import * as cjs from '../dist/cjs/index.js';

const path = new URL('../../../spec/syntax-vectors.json', import.meta.url);
const SV = JSON.parse(readFileSync(path, 'utf8'));

test('syntax-vectors.json is the expected file', () => {
  assert.ok(SV.vectors.length > 100, `only ${SV.vectors.length} vectors`);
  assert.deepEqual(SV.max_length, { email: 254, phone: 64, url: 2048 });
  assert.deepEqual(SV.phone_digits, { plus: [6, 17], national: [4, 17] });
});

for (const [i, v] of SV.vectors.entries()) {
  test(`syntax#${i} ${v.type} ${JSON.stringify(v.input).slice(0, 80)}`, () => {
    assert.equal(syntaxError(v.type, v.input), v.syntax, v.note);
    assert.equal(fallbackError(v.type, v.input), v.fallback, v.note);
  });
}

test('extension words: the vectors list them all, longest-first in the regex', () => {
  for (const w of SV.phone_extension_words) {
    assert.equal(syntaxError('phone', `+31 20 123 4567 ${w} 12`), null, w);
    assert.equal(syntaxError('phone', `+31 20 123 4567 ${w.toUpperCase()} 12`), null, w.toUpperCase());
  }
});

test('trims like Python str.strip(); unknown type throws', () => {
  assert.equal(syntaxError('email', ' 　jan@example.com\u0085 '), null);
  assert.equal(syntaxError('email', '﻿jan@example.com'), 'syntax'); // U+FEFF is not stripped
  assert.equal(syntaxError('email', ''), 'syntax');
  assert.throws(() => syntaxError('text', 'x'), TypeError);
});

test('CommonJS build exports the same functions', () => {
  assert.equal(cjs.syntaxError('url', 'javascript:alert(1)'), 'unsupported_scheme');
  assert.equal(cjs.fallbackError('phone', '123'), 'too_short');
});

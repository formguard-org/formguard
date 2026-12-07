// High-level verify(): local checks + token + Policy + fail_mode (mirrors the WordPress
// plugin's Engine::check_field, open/wordpress/formguard/includes/Engine.php).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { KeySet, KeyStore, Lists, verify, verifySync, checkFields, emailHash, valueHash } from '../dist/esm/index.js';
import { keypair, signToken, FIXTURE_LISTS } from './helpers.mjs';

const SITE = 'fg_pub_testsite0000000';
const NOW = 1765100100;
const kp = keypair();
const keysDoc = { v: 1, alg: 'Ed25519', keys: { k1: kp.x } };
const lists = Lists.fromDirectory(FIXTURE_LISTS);
const base = { keys: keysDoc, lists, clock: () => NOW };

function token(entries, override = {}) {
  return signToken({ v: 1, kid: 'k1', sk: SITE, iat: NOW, exp: NOW + 1800, f: entries, ...override }, kp.privateKey);
}
const email = (v) => ({ name: 'email', type: 'email', value: v });

test('bound valid token accepts; source api', async () => {
  const d = await verify(token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'valid', r: [] }]),
    [email('a@company.org')], SITE, base);
  assert.equal(d.accepted, true);
  assert.equal(d.token.valid, true);
  assert.equal(d.field('email').source, 'api');
  assert.equal(d.field('email').binding, 'bound');
});

test('API invalid blocks with its reason and a message', async () => {
  const d = await verify(token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'invalid', r: ['no_mx'] }]),
    [email('a@company.org')], SITE, base);
  assert.equal(d.accepted, false);
  assert.deepEqual(d.reasons, [{ field: 'email', reason: 'no_mx' }]);
  assert.match(d.field('email').message, /can’t receive email/);
});

test('site rules win over API risky verdicts', async () => {
  const tok = token([{ n: 'email', t: 'email', h: emailHash('a@gmail.com'), s: 'risky', r: ['free_provider'] }]);
  assert.equal((await verify(tok, [email('a@gmail.com')], SITE, base)).accepted, true);
  const d = await verify(tok, [email('a@gmail.com')], SITE, { ...base, rules: { blockFree: true } });
  assert.deepEqual(d.field('email').blocking, ['free_provider']);
});

test('API unknown never blocks', async () => {
  const tok = token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'unknown', r: [] }]);
  assert.equal((await verify(tok, [email('a@company.org')], SITE, { ...base, failMode: 'closed' })).accepted, true);
});

test('no token: fail_mode open uses local checks, closed blocks with unverified', async () => {
  let d = await verify('', [email('a@company.org')], SITE, base);
  assert.equal(d.accepted, true);
  assert.equal(d.token.reason, 'absent');
  d = await verify(null, [email('a@company.org')], SITE, { ...base, failMode: 'closed' });
  assert.equal(d.accepted, false);
  assert.deepEqual(d.field('email').blocking, ['unverified']);
  assert.match(d.field('email').message, /submit again/);
  d = await verify('', [email('x@mailinator.com')], SITE, base);
  assert.deepEqual(d.field('email').blocking, ['disposable'], 'local checks still apply');
});

test('tampered / expired / foreign token falls back to fail_mode', async () => {
  const good = token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'valid', r: [] }]);
  const bad = [
    good.slice(0, -2) + (good.endsWith('AA') ? 'BA' : 'AA'),
    token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'valid', r: [] }], { exp: NOW - 3600, iat: NOW - 5400 }),
    token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'valid', r: [] }], { sk: 'fg_pub_other' }),
  ];
  for (const t of bad) {
    assert.equal((await verify(t, [email('a@company.org')], SITE, base)).accepted, true, 'open');
    const d = await verify(t, [email('a@company.org')], SITE, { ...base, failMode: 'closed' });
    assert.equal(d.accepted, false, 'closed');
    assert.equal(d.token.valid, false);
  }
});

test('changed value after the check (hash mismatch) is treated as unverified', async () => {
  const tok = token([{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'valid', r: [] }]);
  const d = await verify(tok, [email('b@company.org')], SITE, { ...base, failMode: 'closed' });
  assert.equal(d.field('email').binding, 'hash_mismatch');
  assert.deepEqual(d.field('email').blocking, ['unverified']);
});

test('unhashable email: local syntax decides, never "unverified"', async () => {
  const d = await verify('', [email('a@under_score.com')], SITE, { ...base, failMode: 'closed' });
  assert.deepEqual(d.field('email').blocking, ['syntax']);
  const tok = token([]);
  const d2 = await verify(tok, [email('not an email')], SITE, { ...base, failMode: 'closed' });
  assert.equal(d2.field('email').binding, 'unhashable');
  assert.deepEqual(d2.field('email').blocking, ['syntax']);
});

test('typo suggestion goes first and carries the full address', () => {
  const d = checkFields([email('john@gmial.com')], { lists });
  assert.deepEqual(d.field('email').blocking[0], 'typo_suspected');
  assert.equal(d.field('email').suggestion, 'john@gmail.com');
  assert.match(d.field('email').message, /Did you mean john@gmail.com\?/);
});

test('empty fields pass', () => {
  const d = checkFields([email('  '), { name: 'tel', type: 'phone', value: '' }], { lists });
  assert.equal(d.accepted, true);
  assert.equal(d.field('tel').source, 'empty');
});

test('phone and url fields bind by value hash', () => {
  const keys = KeySet.fromJson(keysDoc);
  const tok = token([
    { n: 'tel', t: 'phone', h: valueHash('+31 6 12345678'), s: 'risky', r: ['voip'] },
    { n: 'site', t: 'url', h: valueHash('example.org'), s: 'valid', r: [] },
  ]);
  const f = [{ name: 'tel', type: 'phone', value: ' +31 6 12345678' }, { name: 'site', type: 'url', value: 'example.org ' }];
  assert.equal(verifySync(tok, f, SITE, keys, { lists, clock: () => NOW }).accepted, true);
  const d = verifySync(tok, f, SITE, keys, { lists, clock: () => NOW, rules: { block_voip: true } });
  assert.deepEqual(d.reasons, [{ field: 'tel', reason: 'voip' }]);
});

test('unknown kid triggers one keys.json refetch', async () => {
  const k2 = keypair();
  let calls = 0;
  const store = new KeyStore({
    fetch: async () => {
      calls++;
      const keys = calls === 1 ? { k1: kp.x } : { k1: kp.x, k2: k2.x };
      return new Response(JSON.stringify({ v: 1, alg: 'Ed25519', keys }), { status: 200 });
    },
    refreshIntervalMs: 0,
  });
  const tok = signToken({ v: 1, kid: 'k2', sk: SITE, iat: NOW, exp: NOW + 1800,
    f: [{ n: 'email', t: 'email', h: emailHash('a@company.org'), s: 'valid', r: [] }] }, k2.privateKey);
  const d = await verify(tok, [email('a@company.org')], SITE, { keys: store, lists, clock: () => NOW });
  assert.equal(d.token.valid, true);
  assert.equal(calls, 2);
});

test('CommonJS build exposes the same API', () => {
  const require = createRequire(import.meta.url);
  const cjs = require('../dist/cjs/index.js');
  assert.equal(typeof cjs.verify, 'function');
  assert.equal(cjs.emailHash('user@example.com'), emailHash('user@example.com'));
  assert.ok(cjs.Lists.bundled().isFreeProvider('gmail.com'), 'CJS finds the bundled lists');
});

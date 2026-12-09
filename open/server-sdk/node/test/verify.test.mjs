// High-level verify()/verifyForm(): token v2 + Policy + failMode, no local checks
// (open/spec/README.md §7), and the shared cases in open/server-sdk/testdata/v2.json (also run by
// the PHP and Python SDKs). Port of open/server-sdk/python/tests/test_verify.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  KeySet, KeyStore, Policy, Verifier, verify, verifySync, verifyForm, canonicalEmail, emailHash, valueHash, normalizeSite, siteDomain,
} from '../dist/esm/index.js';
import { keypair, signToken } from './helpers.mjs';

const SITE = 'example.com';
const NOW = 1765100100;
const kp = keypair();
const keysDoc = { v: 1, alg: 'Ed25519', keys: { k1: kp.x } };
const base = { keys: keysDoc, clock: () => NOW };
const V2 = JSON.parse(readFileSync(new URL('../../testdata/v2.json', import.meta.url), 'utf8'));
const SPEC = JSON.parse(readFileSync(new URL('../../../spec/vectors.json', import.meta.url), 'utf8'));

function token(entries, override = {}) {
  return signToken({ v: 2, kid: 'k1', sd: SITE, iat: NOW, exp: NOW + 1800, f: entries, ...override }, kp.privateKey);
}
const entry = (value, s = 'valid', r = [], n = 'email') => ({ n, t: 'email', h: emailHash(value), d: canonicalEmail(value).domain, s, r });
const email = (v) => ({ name: 'email', type: 'email', value: v });

// ------------------------------------------------------------ shared cases

for (const c of V2.tokens) {
  test(`shared token: ${c.name}`, () => {
    const v = new Verifier(KeySet.fromJson(V2.keys), c.site, { siteKey: c.site_key, clock: () => c.now });
    const r = v.verify(c.token, c.fields, c.accept ?? ['valid', 'unknown']);
    assert.deepEqual([r.accepted, r.reason, r.tokenValid()], [c.accepted, c.reason, c.token_valid]);
    for (const [name, binding] of Object.entries(c.bindings ?? {})) assert.equal(r.field(name).binding, binding);
  });
}

test('shared site normalisation', () => {
  for (const [raw, want] of V2.sites) assert.equal(normalizeSite(raw), want, JSON.stringify(raw));
});

test('spec site domains (open/spec/vectors.json sites)', () => {
  for (const v of SPEC.sites) {
    assert.equal(siteDomain(v.input), v.site_domain, JSON.stringify(v.input));
    assert.equal(normalizeSite(v.input), v.site_domain ?? '', JSON.stringify(v.input));
  }
});

test('policy is the spec §5 table', () => {
  const p = new Policy();
  assert.deepEqual(p.blocking('email', ['no_mx'], 'invalid'), ['no_mx']);
  assert.deepEqual(p.blocking('email', [], 'invalid'), ['invalid']);
  assert.deepEqual(p.blocking('email', ['free_provider'], 'invalid'), ['invalid']);
  assert.deepEqual(p.blocking('email', ['disposable', 'free_provider'], 'invalid'), ['disposable']);
  assert.deepEqual(p.blocking('url', ['domain_not_found'], 'invalid'), ['domain_not_found']);
  assert.deepEqual(p.blocking('email', ['something_new'], 'invalid'), ['something_new']);
  for (const st of ['valid', 'unknown']) assert.deepEqual(p.blocking('email', ['no_mx', 'free_provider'], st), []);
  assert.deepEqual(p.blocking('email', ['typo_suspected'], 'risky'), ['typo_suspected']);
  // "use my address anyway" (spec §5.1): typo_confirmed is informational, never a blocking reason
  assert.deepEqual(p.blocking('email', ['typo_confirmed'], 'valid'), []);
  assert.deepEqual(p.blocking('email', ['domain_not_found', 'typo_confirmed'], 'invalid'), ['domain_not_found']);
  assert.deepEqual(new Policy({ blockRisky: true }).blocking('email', ['typo_confirmed'], 'risky'), []);
  assert.deepEqual(p.blocking('phone', ['premium_rate'], 'risky'), ['premium_rate']);
  for (const [t, r] of [['email', 'parked_domain'], ['phone', 'voip'],
    ['url', 'unreachable'], ['url', 'parked_domain'], ['email', 'something_new'], ['email', 'free_provider'], ['email', 'disposable']]) {
    assert.deepEqual(p.blocking(t, [r], 'risky'), [], `${t} ${r}`);
  }
  assert.deepEqual(new Policy({ blockTypo: false }).blocking('email', ['typo_suspected'], 'risky'), []);
  assert.deepEqual(new Policy({ block_typos: false }).blocking('email', ['typo_suspected'], 'risky'), []);
  assert.deepEqual(new Policy({ block_typo: false }).blocking('email', ['typo_suspected'], 'risky'), []); // spec §5 name
  assert.equal(new Policy({ blockTypo: false }).rule('blockTypo'), false);
  // v1 options (blockRole, blockGibberish) are accepted and ignored; their reasons are gone (L3)
  assert.deepEqual(new Policy({ blockRole: true, blockGibberish: true }).rules, new Policy().rules);
  assert.deepEqual(new Policy({ blockRole: true }).blocking('email', ['role_account', 'free_provider'], 'risky'), []);
  assert.deepEqual(new Policy({ block_parked: true }).blocking('url', ['parked_domain'], 'risky'), ['parked_domain']);
  assert.deepEqual(new Policy({ blockRisky: true }).blocking('email', ['something_new', 'free_provider'], 'risky'), ['something_new']);
  assert.deepEqual(new Policy({ blockRisky: true }).blocking('phone', ['voip'], 'risky'), []);
});

// ------------------------------------------------------------ verify()

test('bound valid token accepts; source api', async () => {
  const d = await verify(token([entry('a@company.org')]), [email('a@company.org')], SITE, base);
  assert.equal(d.accepted, true);
  assert.equal(d.token.valid, true);
  assert.equal(d.field('email').source, 'api');
  assert.equal(d.field('email').binding, 'bound');
});

test('API invalid blocks with its reason and a message', async () => {
  const tok = token([entry('a@company.org', 'invalid', ['no_mx'])]);
  let d = await verify(tok, [email('a@company.org')], SITE, base);
  assert.equal(d.blocked, true);
  assert.deepEqual(d.reasons, [{ field: 'email', reason: 'no_mx' }]);
  assert.match(d.field('email').message, /can’t receive email/);
  assert.deepEqual(d.errors, { email: d.field('email').message });
  d = await verify(tok, [email('a@company.org')], SITE, { ...base, lang: 'nl-BE' });
  assert.match(d.field('email').message, /^Op dit adres/);
});

test('site rules apply to API verdicts', async () => {
  const tok = token([entry('a@info.org', 'risky', ['parked_domain'])]);
  assert.equal((await verify(tok, [email('a@info.org')], SITE, base)).accepted, true);
  const d = await verify(tok, [email('a@info.org')], SITE, { ...base, rules: { blockParked: true } });
  assert.deepEqual(d.field('email').blocking, ['parked_domain']);
  const free = token([entry('a@gmail.com', 'valid', ['free_provider'])]);
  assert.equal((await verify(free, [email('a@gmail.com')], SITE, { ...base, rules: { blockFree: true } })).accepted, true);
  const t2 = token([entry('a@mailinator.com', 'invalid', ['disposable'])]);
  assert.deepEqual((await verify(t2, [email('a@mailinator.com')], SITE, base)).field('email').blocking, ['disposable']);
});

test('API unknown never blocks', async () => {
  const tok = token([entry('a@company.org', 'unknown')]);
  assert.equal((await verify(tok, [email('a@company.org')], SITE, { ...base, failMode: 'closed' })).accepted, true);
});

test('no token: open passes (no local checks), closed blocks with unverified', async () => {
  let d = await verify('', [email('x@mailinator.com')], SITE, base);
  assert.equal(d.accepted, true);
  assert.equal(d.token.reason, 'absent');
  assert.equal(d.field('email').source, 'none');
  d = await verify(null, [email('a@company.org')], SITE, { ...base, failMode: 'closed' });
  assert.deepEqual(d.field('email').blocking, ['unverified']);
  assert.match(d.field('email').message, /submit again/);
});

test('expired, foreign or v1 tokens fall back to failMode', async () => {
  for (const o of [{ exp: NOW - 3600, iat: NOW - 5400 }, { sd: 'other.example' }, { v: 1 }]) {
    const tok = token([entry('a@company.org')], o);
    assert.equal((await verify(tok, [email('a@company.org')], SITE, base)).accepted, true);
    const d = await verify(tok, [email('a@company.org')], SITE, { ...base, failMode: 'closed' });
    assert.equal(d.accepted, false);
    assert.equal(d.token.valid, false);
  }
});

test('hash or domain mismatch is unverified', async () => {
  let d = await verify(token([entry('a@company.org')]), [email('b@company.org')], SITE, { ...base, failMode: 'closed' });
  assert.equal(d.field('email').binding, 'hash_mismatch');
  assert.deepEqual(d.field('email').blocking, ['unverified']);
  const t = token([{ ...entry('firstlast@gmail.com'), d: 'googlemail.com' }]);
  d = await verify(t, [email('firstlast@gmail.com')], SITE, base);
  assert.equal(d.accepted, true);
  assert.equal(d.field('email').binding, 'domain_mismatch');
  d = await verify(t, [email('firstlast@gmail.com')], SITE, { ...base, failMode: 'closed' });
  assert.deepEqual(d.field('email').blocking, ['unverified']);
});

test('type mismatch is unverified (an email verdict does not cover a phone field)', async () => {
  const t = token([entry('firstlast@gmail.com')]);
  const phone = { name: 'email', type: 'phone', value: '+31 6 1234 5678' }; // a phone value (an address would fail §2.1)
  let d = await verify(t, [phone], SITE, base);
  assert.equal(d.field('email').binding, 'type_mismatch');
  assert.equal(d.field('email').source, 'none');
  d = await verify(t, [phone], SITE, { ...base, failMode: 'closed' });
  assert.equal(d.blocked, true);
  assert.deepEqual(d.field('email').blocking, ['unverified']);
});

test('unhashable email that passes §2.1: no verdict, failMode decides (never syntax)', async () => {
  const addr = 'jan@xn--zz.com'; // the shape passes, IDNA (§2) fails
  assert.equal(emailHash(addr), null);
  for (const failMode of ['open', 'closed']) {
    for (const t of [token([]), '', null, 'garbage']) {
      const d = await verify(t, [email(addr)], SITE, { ...base, failMode });
      assert.equal(d.blocked, failMode === 'closed');
      assert.deepEqual(d.field('email').blocking, failMode === 'closed' ? ['unverified'] : []);
      assert.equal(d.field('email').source, 'none');
    }
    // even an (old-API) entry with h="" and status valid does not bind it
    const bad = { n: 'email', t: 'email', h: '', d: '', s: 'valid', r: [] };
    const d = await verify(token([bad]), [email(addr)], SITE, { ...base, failMode });
    assert.equal(d.field('email').binding, 'unhashable');
    assert.equal(d.field('email').source, 'none');
  }
});

// ------------------------------------------------------------ §2.1 value syntax (spec §6 step 3, first)

test('junk local part with a valid token: blocked with syntax, whatever the token says', async () => {
  const junk = 'jan<script>@example.com'; // hashable: the API (domain + hash) would not notice
  assert.notEqual(emailHash(junk), null);
  for (const failMode of ['open', 'closed']) {
    const d = await verify(token([entry(junk)]), [email(junk)], SITE, { ...base, failMode });
    assert.equal(d.token.valid, true);
    assert.equal(d.field('email').binding, 'bound');
    assert.equal(d.blocked, true);
    assert.deepEqual(d.reasons, [{ field: 'email', reason: 'syntax' }]);
    assert.deepEqual([d.field('email').source, d.field('email').status], ['local', 'invalid']);
    assert.ok(d.errors.email);
  }
});

test('junk local part without a token (failMode open): blocked with syntax', async () => {
  for (const t of ['', null, 'garbage']) {
    const d = await verify(t, [email('jan<script>@example.com')], SITE, { ...base, failMode: 'open' });
    assert.equal(d.blocked, true);
    assert.deepEqual(d.reasons, [{ field: 'email', reason: 'syntax' }]);
  }
  // verifyForm with declared fields, no token at all (direct POST)
  const d = await verifyForm({ email: 'a@', phone: '12', site: 'javascript:alert(1)' },
    { ...base, site: SITE, fields: { email: 'email', phone: 'phone', site: 'url' } });
  assert.deepEqual(d.reasons, [
    { field: 'email', reason: 'syntax' }, { field: 'phone', reason: 'too_short' }, { field: 'site', reason: 'unsupported_scheme' },
  ]);
});

test('valid address without a token (failMode open): passes', async () => {
  const d = await verify('', [email('jan@example.com'), { name: 'tel', type: 'phone', value: '+31 6 1234 5678' }], SITE,
    { ...base, failMode: 'open' });
  assert.equal(d.accepted, true);
  assert.equal(d.field('email').source, 'none');
});

test('fallback digit bounds only without a valid token', async () => {
  const tel = { name: 'tel', type: 'phone', value: '123' };
  const t = signToken({ v: 2, kid: 'k1', sd: SITE, iat: NOW, exp: NOW + 1800,
    f: [{ n: 'tel', t: 'phone', h: valueHash('123'), s: 'valid', r: [] }] }, kp.privateKey);
  assert.equal((await verify(t, [tel], SITE, base)).accepted, true);
  assert.deepEqual((await verify('', [tel], SITE, base)).reasons, [{ field: 'tel', reason: 'too_short' }]);
});

test('fallback bounds per field: a valid token that does not list or bind the field', async () => {
  const tel = { name: 'tel', type: 'phone', value: '123' };
  const missing = token([entry('jan@example.com')]); // valid token, no entry for tel
  let d = await verify(missing, [email('jan@example.com'), tel], SITE, base);
  assert.equal(d.token.valid, true);
  assert.equal(d.field('tel').binding, 'missing');
  assert.deepEqual(d.reasons, [{ field: 'tel', reason: 'too_short' }]);
  const other = signToken({ v: 2, kid: 'k1', sd: SITE, iat: NOW, exp: NOW + 1800,
    f: [{ n: 'tel', t: 'phone', h: valueHash('+31 6 1234 5678'), s: 'valid', r: [] }] }, kp.privateKey);
  d = await verify(other, [tel], SITE, base); // entry for another value: hash_mismatch
  assert.equal(d.field('tel').binding, 'hash_mismatch');
  assert.deepEqual(d.reasons, [{ field: 'tel', reason: 'too_short' }]);
});

test('empty fields pass', async () => {
  const d = await verify('', [email('  '), { name: 'tel', type: 'phone', value: '' }], SITE, base);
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
  assert.equal(verifySync(tok, f, SITE, keys, { clock: () => NOW }).accepted, true);
  const d = verifySync(tok, f, SITE, keys, { clock: () => NOW, rules: { block_voip: true } });
  assert.deepEqual(d.reasons, [{ field: 'tel', reason: 'voip' }]);
});

test('site key', async () => {
  const tok = token([entry('a@company.org')], { sk: 'fg_pub_testsite0000000' });
  assert.equal((await verify(tok, [email('a@company.org')], SITE, { ...base, siteKey: 'fg_pub_testsite0000000' })).token.valid, true);
  const d = await verify(tok, [email('a@company.org')], SITE, { ...base, siteKey: 'fg_pub_other00000000000' });
  assert.equal(d.token.reason, 'site_key_mismatch');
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
  const tok = signToken({ v: 2, kid: 'k2', sd: SITE, iat: NOW, exp: NOW + 1800, f: [entry('a@company.org')] }, k2.privateKey);
  const d = await verify(tok, [email('a@company.org')], SITE, { keys: store, clock: () => NOW });
  assert.equal(d.token.valid, true);
  assert.equal(calls, 2);
});

// ------------------------------------------------------------ verifyForm()

test('verifyForm uses the fields named in the token', async () => {
  const tok = token([entry('a@company.org', 'invalid', ['disposable'], 'your-email')]);
  const form = { 'your-email': 'a@company.org', message: 'hi', formguard_token: tok };
  let d = await verifyForm(form, { site: 'www.example.com', ...base });
  assert.equal(d.blocked, true);
  assert.deepEqual(d.field('your-email').blocking, ['disposable']);
  assert.deepEqual(d.fields.map((f) => f.name), ['your-email']);
  d = await verifyForm(new URLSearchParams(form), { site: SITE, acceptLanguage: 'de-DE,de;q=0.9', ...base });
  assert.match(d.field('your-email').message, /^Das sieht/);
});

test('verifyForm with explicit fields', async () => {
  const form = { email: 'a@company.org', phone: '+31 6 12345678', formguard_token: token([entry('a@company.org')]) };
  const fields = { email: 'email', phone: 'phone' };
  const d = await verifyForm(form, { site: SITE, fields, failMode: 'closed', ...base });
  assert.equal(d.field('email').accepted, true);
  assert.deepEqual(d.field('phone').blocking, ['unverified']);
  assert.equal((await verifyForm(form, { site: SITE, fields, ...base })).accepted, true);
});

test('verifyForm without a token', async () => {
  let d = await verifyForm({ email: 'a@company.org' }, { site: SITE, ...base });
  assert.equal(d.accepted, true);
  assert.deepEqual(d.fields, []);
  d = await verifyForm({ email: 'a@company.org' }, { site: SITE, failMode: 'closed', ...base });
  assert.deepEqual(d.reasons, [{ field: '', reason: 'unverified' }]);
  assert.match(d.message, /submit again/);
  await assert.rejects(verifyForm({}, { site: '' }), TypeError);
});

test('CommonJS build exposes the same API', () => {
  const require = createRequire(import.meta.url);
  const cjs = require('../dist/cjs/index.js');
  assert.equal(typeof cjs.verifyForm, 'function');
  assert.equal(cjs.emailHash('user@example.com'), emailHash('user@example.com'));
});

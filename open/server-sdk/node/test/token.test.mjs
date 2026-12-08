// Port of open/server-sdk/php/tests/TokenTest.php, plus KeyStore behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeySet, KeyStore, Verifier, emailHash, valueHash, b64urlDecode, b64urlEncode } from '../dist/esm/index.js';
import { keypair, signToken } from './helpers.mjs';

const SITE = 'example.com';
const KEY = 'fg_pub_testsite0000000';
const NOW = 1765100100;
const kp = keypair();
const sign = (p, key = kp.privateKey) => signToken(p, key);

function payload(override = {}) {
  return {
    v: 2, kid: 'k1', sd: SITE, iat: NOW - 100, exp: NOW + 1700,
    f: [
      { n: 'your-email', t: 'email', h: emailHash('First.Last@Gmail.com'), d: 'gmail.com', s: 'valid', r: [] },
      { n: 'tel', t: 'phone', h: valueHash('+31 6 12345678'), s: 'valid', r: [] },
    ],
    ...override,
  };
}
const verifier = (now = NOW) => new Verifier(new KeySet({ k1: kp.x }), SITE, { clock: () => now });
const fields = (email = 'firstlast+x@gmail.com', tel = ' +31 6 12345678 ') => [
  { name: 'your-email', type: 'email', value: email },
  { name: 'tel', type: 'phone', value: tel },
];

test('valid token', () => {
  const r = verifier().verify(sign(payload()), fields());
  assert.equal(r.accepted, true, r.reason);
  assert.equal(r.reason, 'ok');
  assert.equal(r.field('your-email').binding, 'bound');
  assert.equal(r.field('tel').status, 'valid');
});

test('expired, with 60 s skew', () => {
  const tok = sign(payload());
  assert.equal(verifier(NOW + 1700 + 60).verify(tok, fields()).reason, 'expired');
  assert.equal(verifier(NOW + 1700 + 59).verify(tok, fields()).accepted, true);
});

test('not yet valid', () => {
  assert.equal(verifier().verify(sign(payload({ iat: NOW + 61 })), fields()).reason, 'not_yet_valid');
  assert.equal(verifier().verify(sign(payload({ iat: NOW + 60 })), fields()).accepted, true);
});

test('wrong site', () => {
  const r = verifier().verify(sign(payload({ sd: 'other.example' })), fields());
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'site_mismatch');
  assert.equal(r.tokenValid(), false);
  // sd is already a site domain: compared as-is, only the configured value is normalised
  assert.equal(verifier().verify(sign(payload({ sd: 'WWW.Example.com' })), fields()).reason, 'site_mismatch');
  const v = new Verifier(new KeySet({ k1: kp.x }), 'WWW.Example.com.', { clock: () => NOW });
  assert.equal(v.verify(sign(payload()), fields()).accepted, true);
});

test('site key is optional', () => {
  const withKey = new Verifier(new KeySet({ k1: kp.x }), 'www.example.com', { siteKey: KEY, clock: () => NOW });
  assert.equal(withKey.verify(sign(payload({ sk: KEY })), fields()).accepted, true);
  const r = withKey.verify(sign(payload({ sk: 'fg_pub_someoneelse' })), fields());
  assert.equal(r.reason, 'site_key_mismatch');
  assert.equal(r.tokenValid(), false);
  assert.equal(withKey.verify(sign(payload()), fields()).reason, 'site_key_mismatch');
  assert.equal(verifier().verify(sign(payload({ sk: 'fg_pub_someoneelse' })), fields()).accepted, true);
});

test('tampered payload', () => {
  const [p, s] = sign(payload()).split('.');
  const json = b64urlDecode(p).toString('utf8').replace('"s":"valid"', '"s":"risky"');
  assert.match(json, /risky/);
  assert.equal(verifier().verify(b64urlEncode(json) + '.' + s, fields()).reason, 'bad_signature');
  const other = b64urlEncode(JSON.stringify(payload({ exp: NOW + 99999 })));
  assert.equal(verifier().verify(other + '.' + s, fields()).reason, 'bad_signature');
});

test('tampered signature', () => {
  const [p, s] = sign(payload()).split('.');
  const sig = b64urlDecode(s);
  sig[10] ^= 1;
  assert.equal(verifier().verify(p + '.' + b64urlEncode(sig), fields()).reason, 'bad_signature');
});

test('signed by another key', () => {
  assert.equal(verifier().verify(sign(payload(), keypair().privateKey), fields()).reason, 'bad_signature');
});

test('hash mismatch', () => {
  const r = verifier().verify(sign(payload()), fields('someone.else@gmail.com'));
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'hash_mismatch');
  assert.equal(r.tokenValid(), true);
  assert.equal(r.field('your-email').binding, 'hash_mismatch');
  assert.equal(r.field('tel').binding, 'bound');
});

test('field missing', () => {
  const f = [...fields(), { name: 'website', type: 'url', value: 'https://example.org' }];
  assert.equal(verifier().verify(sign(payload()), f).reason, 'field_missing');
});

test('empty field needs no entry', () => {
  const f = [...fields(), { name: 'website', type: 'url', value: '  ' }];
  const r = verifier().verify(sign(payload()), f);
  assert.equal(r.accepted, true, r.reason);
  assert.equal(r.field('website').binding, 'empty');
});

test('unknown kid', () => {
  assert.equal(verifier().verify(sign(payload({ kid: 'k9' })), fields()).reason, 'unknown_kid');
});

test('status rules', () => {
  const p = payload();
  p.f[0].s = 'invalid';
  p.f[0].r = ['no_mx'];
  let r = verifier().verify(sign(p), fields());
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'status_rejected');
  assert.deepEqual(r.field('your-email').reasons, ['no_mx']);
  p.f[0].s = 'unknown';
  assert.equal(verifier().verify(sign(p), fields(), ['valid']).accepted, true, 'unknown is always accepted');
  p.f[0].s = 'risky';
  assert.equal(verifier().verify(sign(p), fields()).accepted, false);
  assert.equal(verifier().verify(sign(p), fields(), ['valid', 'risky']).accepted, true);
});

test('bad version', () => {
  assert.equal(verifier().verify(sign(payload({ v: 1 })), fields()).reason, 'bad_version');
});

test('malformed', () => {
  const v = verifier();
  for (const tok of ['', 'abc', 'a.b.c', '!!!.###', b64urlEncode('{}') + '.' + b64urlEncode('short'),
    b64urlEncode('not json') + '.' + b64urlEncode(Buffer.alloc(64)), 'x'.repeat(16385) + '.' + 'y']) {
    assert.equal(v.verify(tok, fields()).reason, 'malformed', tok.slice(0, 40));
  }
  assert.equal(v.verify(sign(payload({ iat: 'yesterday' })), fields()).reason, 'malformed');
  assert.equal(v.verify(sign(payload({ f: 'nope' })), fields()).reason, 'malformed');
});

test('unhashable email never binds', () => {
  const r = verifier().verify(sign(payload()), fields('not-an-email'));
  assert.equal(r.field('your-email').binding, 'unhashable');
  assert.deepEqual([r.accepted, r.reason, r.tokenValid()], [false, 'unhashable', true]);
  const p = payload();
  Object.assign(p.f[0], { h: '', s: 'valid' });
  assert.equal(verifier().verify(sign(p), fields('a@')).reason, 'unhashable');
});

test('IDN email binds', () => {
  const p = payload();
  p.f[0].h = emailHash('jörg@müller.de');
  p.f[0].d = 'xn--mller-kva.de';
  assert.equal(verifier().verify(sign(p), fields('JÖRG@MÜLLER.DE')).field('your-email').binding, 'bound');
  p.f[0].d = 'müller.de';
  assert.equal(verifier().verify(sign(p), fields('JÖRG@MÜLLER.DE')).field('your-email').binding, 'domain_mismatch');
});

test('email domain binding (d)', () => {
  // googlemail.com and gmail.com addresses share a hash, but the API checked another domain
  const r = verifier().verify(sign(payload()), fields('firstlast@googlemail.com'));
  assert.deepEqual([r.accepted, r.reason, r.field('your-email').binding], [false, 'domain_mismatch', 'domain_mismatch']);
  const p = payload();
  delete p.f[0].d;
  assert.equal(verifier().verify(sign(p), fields()).reason, 'domain_mismatch');
  p.f[0].d = null;
  assert.equal(verifier().verify(sign(p), fields()).reason, 'domain_mismatch');
  p.f[0].d = 'GMAIL.com';
  assert.equal(verifier().verify(sign(p), fields()).accepted, true);
  assert.equal(verifier().verify(sign(payload()), fields('x@mailinator.com')).reason, 'hash_mismatch');
});

test('key set document', () => {
  const doc = { v: 1, alg: 'Ed25519', keys: { k1: kp.x, k2: kp.x } };
  const set = KeySet.fromJson(JSON.stringify(doc));
  assert.equal(set.get('k1').toString('base64url'), kp.x);
  assert.ok(set.get('k2'));
  assert.ok(KeySet.fromJson(JSON.stringify({ k1: kp.x })).isEmpty(), 'bare map is not the spec shape');
  assert.ok(KeySet.fromJson(JSON.stringify({ ...doc, v: 2 })).isEmpty());
  assert.ok(KeySet.fromJson(JSON.stringify({ ...doc, alg: 'RS256' })).isEmpty());
  assert.ok(KeySet.fromJson('{"v":1,"alg":"Ed25519","keys":{"k1":"tooshort"}}').isEmpty());
  assert.ok(KeySet.fromJson('nonsense').isEmpty());
  assert.deepEqual(KeySet.fromJson(JSON.stringify(set.toJSON())).toObject(), set.toObject());
});

function fakeFetch(docs) {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    const d = docs.length > 1 ? docs.shift() : docs[0];
    if (d === null) return new Response('down', { status: 503 });
    return new Response(JSON.stringify(d), { status: 200 });
  };
  return { f, calls };
}

test('KeyStore: caches 24 h, refetches on unknown kid at most every 10 min, keeps keys on failure', async () => {
  let now = 1_000_000_000;
  const k2 = keypair();
  const doc1 = { v: 1, alg: 'Ed25519', keys: { k1: kp.x } };
  const doc2 = { v: 1, alg: 'Ed25519', keys: { k1: kp.x, k2: k2.x } };
  const { f, calls } = fakeFetch([doc1, doc2, null, doc2]);
  const store = new KeyStore({ apiBase: 'https://api.example/', fetch: f, now: () => now });
  assert.ok((await store.keySet()).get('k1'));
  assert.equal(calls[0], 'https://api.example/v1/keys.json');
  await store.keySet();
  assert.equal(calls.length, 1, 'cached');
  assert.equal(await store.refresh(), null, 'rate-limited right after the first fetch');
  now += 10 * 60 * 1000;
  assert.ok((await store.refresh()).get('k2'), 'refetch after 10 min');
  assert.equal(calls.length, 2);
  now += 24 * 3600 * 1000;
  assert.ok((await store.keySet()).get('k2'), 'stale + API down: old keys kept');
  assert.equal(calls.length, 3);
  assert.ok((await store.keySet()).get('k1'));
  assert.equal(calls.length, 3, 'failure is rate-limited too');
});

test('KeyStore: external cache is read first and written after a fetch', async () => {
  const doc = { v: 1, alg: 'Ed25519', keys: { k1: kp.x } };
  let stored = null;
  const cache = { get: () => stored, set: (json, ttl) => { stored = json; assert.equal(ttl, 86400); } };
  const { f, calls } = fakeFetch([doc]);
  await new KeyStore({ fetch: f, cache }).keySet();
  assert.equal(calls.length, 1);
  assert.ok(stored);
  const { f: f2, calls: calls2 } = fakeFetch([doc]);
  assert.ok((await new KeyStore({ fetch: f2, cache }).keySet()).get('k1'));
  assert.equal(calls2.length, 0);
});

test('phone country: token `c` (spec §6, 2026-12-08) exposed as `country`', () => {
  const withC = (i, c) => {
    const p = payload();
    p.f = p.f.map((e, j) => (j === i ? { ...e, c } : e));
    return sign(p);
  };
  let r = verifier().verify(withC(1, 'NL'), fields());
  assert.equal(r.field('tel').country, 'NL');
  assert.equal(r.field('your-email').country, null);
  assert.equal(verifier().verify(sign(payload()), fields()).field('tel').country, null);
  for (const bad of ['nl', 'NLD', 31, null]) assert.equal(verifier().verify(withC(1, bad), fields()).field('tel').country, null);
  r = verifier().verify(withC(0, 'NL'), fields());
  assert.equal(r.field('your-email').country, null);
});

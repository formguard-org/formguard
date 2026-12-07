// Port of open/server-sdk/php/tests/ChecksTest.php (same cases, same expectations).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Lists, checkEmail, checkPhone, checkUrl, asciiDigits, Policy } from '../dist/esm/index.js';
import { FIXTURE_LISTS } from './helpers.mjs';

const lists = () => Lists.fromDirectory(FIXTURE_LISTS);

const VALID = ['user@example.com', 'first.last@example.co.uk', "o'brien@example.ie", 'user+tag@example.org',
  '"quoted@local"@example.com', 'jörg@müller.de', '用户@例子.中国', 'δοκιμή@παράδειγμα.δοκιμή',
  'user@xn--mller-kva.de', 'user@example.com.', 'пользователь@пример.рф', 'मेल@उदाहरण.भारत'];
const INVALID = ['', 'plainaddress', '@example.com', 'user@', 'user@exa mple.com', 'user@localhost', 'a..b@example.com',
  '.a@example.com', 'a.@example.com', 'user@-example.com', 'user@example', 'user@[127.0.0.1]',
  'us er@example.com', 'user\n@example.com', 'a'.repeat(65) + '@example.com', 'user@exa_mple.com',
  'user@example.c0m', 'user@@example.com'];

for (const e of VALID) test(`valid email syntax ${e}`, () => assert.ok(!checkEmail(e, lists()).reasons.includes('syntax')));
for (const e of INVALID) {
  test(`invalid email syntax ${JSON.stringify(e)}`, () => {
    const r = checkEmail(e, lists());
    assert.deepEqual(r.reasons, ['syntax']);
    assert.equal(r.status, 'invalid');
  });
}

test('disposable', () => {
  const l = lists();
  assert.ok(checkEmail('x@mailinator.com', l).has('disposable'));
  assert.ok(checkEmail('x@foo.mailinator.com', l).has('disposable'));
  assert.ok(!checkEmail('x@notmailinator.com', l).has('disposable'));
  assert.equal(checkEmail('x@mailinator.com', l).status, 'risky');
});

test('role', () => {
  const l = lists();
  assert.ok(checkEmail('Info@example.com', l).has('role_account'));
  assert.ok(checkEmail('no-reply@example.com', l).has('role_account'));
  assert.ok(checkEmail('sales+eu@example.com', l).has('role_account'));
  assert.ok(!checkEmail('information.desk@example.com', l).has('role_account'));
});

test('free provider', () => {
  assert.ok(checkEmail('a@GMX.de', lists()).has('free_provider'));
  assert.ok(!checkEmail('a@company.de', lists()).has('free_provider'));
});

test('typo map and distance', () => {
  const l = lists();
  let r = checkEmail('john@gmial.com', l);
  assert.ok(r.has('typo_suspected'));
  assert.equal(r.suggestion, 'gmail.com');
  assert.equal(r.details.typo_source, 'map');
  r = checkEmail('john@hotmial.com', l);
  assert.equal(r.suggestion, 'hotmail.com');
  assert.equal(r.details.typo_source, 'distance');
  assert.equal(checkEmail('john@gmail.com', l).suggestion, null);
  assert.equal(checkEmail('john@mail.com', l).suggestion, null, 'listed provider is not a typo');
  assert.equal(checkEmail('john@acme-corp.com', l).suggestion, null);
});

test('a typo-map key pinned to itself is never corrected (benchmark: max.com -> mac.com)', () => {
  const l = Lists.fromArrays([], ['mac.com', 'sky.com'], [], { 'max.com': 'max.com', 'mxa.com': 'mac.com' }, ['mac.com', 'sky.com']);
  assert.deepEqual(checkEmail('a@max.com', l).reasons, []);
  assert.equal(checkEmail('a@max.com', l).suggestion, null);
  assert.equal(checkEmail('a@mxa.com', l).suggestion, 'mac.com');
  assert.equal(checkEmail('a@mbc.com', l).suggestion, 'mac.com', 'distance still runs for other domains');
  const b = Lists.bundled();
  for (const d of ['max.com', 'skype.com']) assert.equal(checkEmail(`a@${d}`, b).suggestion, null, d);
  assert.equal(checkEmail('a@gmial.com', b).suggestion, 'gmail.com');
  assert.equal(checkEmail('a@hotmial.com', b).suggestion, 'hotmail.com');
});

test('missing lists tolerated', () => {
  const l = Lists.fromDirectory('/nonexistent/dir');
  assert.equal(checkEmail('x@mailinator.com', l).status, 'valid');
  assert.equal(checkEmail('x@gmai.com', l).suggestion, 'gmail.com', 'fallback top domains');
});

test('fromArrays', () => {
  const l = Lists.fromArrays(['trash.test'], [], ['webmaster'], { 'yaho.com': 'yahoo.com' });
  assert.deepEqual(checkEmail('a@trash.test', l).reasons, ['disposable']);
  assert.deepEqual(checkEmail('webmaster@x.org', l).reasons, ['role_account']);
  assert.equal(checkEmail('a@yaho.com', l).suggestion, 'yahoo.com');
});

test('bundled lists are the real open/lists', () => {
  const l = Lists.bundled();
  assert.ok(l.isDisposable('mailinator.com'));
  assert.ok(l.isFreeProvider('gmail.com'));
  assert.equal(l.typoMapLookup('gmial.com'), 'gmail.com');
  assert.ok(l.topDomains().length > 50);
});

const PHONES = {
  'nl intl': ['+31 6 12345678', []],
  'nl national': ['06-12345678', []],
  us: ['(212) 555-0123', []],
  '00 prefix': ['0049 30 1234567', []],
  ext: ['+44 20 7946 0958 ext. 12', []],
  'arabic-indic digits': ['+٩٧١ ٥٠ ١٢٣ ٤٥٦٧', []],
  'devanagari digits': ['+९१ ९८७६५ ४३२१०', []],
  letters: ['call me', ['unparseable']],
  'mixed letters': ['+31 6 1234 abc', ['unparseable']],
  short: ['123', ['too_short']],
  // Shortest valid numbers (benchmark rows p00001, p00295, p01135; libphonenumber lengths).
  'short national NU': ['7012', []],
  'short national CK': ['21 234', []],
  'short national AC': ['62889', []],
  'short intl AT': ['+43 1110', []],
  'short intl too short': ['+43 111', ['too_short']],
  'ascension intl': ['+247 6 2889', []],
  'tristan da cunha intl': ['+290 8 999', []],
  'intl freephone': ['+800 1234 5678', []],
  long: ['+1 234 567 890 123 456', ['too_long']],
  'bad code': ['+999 1234567', ['invalid_for_region']],
  empty: ['', ['unparseable']],
};
for (const [name, [raw, reasons]] of Object.entries(PHONES)) {
  test(`phone ${name}`, () => assert.deepEqual(checkPhone(raw).reasons, reasons));
}

test('short regions have calling codes', () => {
  assert.equal(checkPhone('+247 6 2889').details.calling_code, '247');
  assert.deepEqual(checkPhone('+290 8 999', ['TA']).reasons, []);
  assert.deepEqual(checkPhone('+800 1234 5678', ['NL']).reasons, ['country_not_allowed']);
});

test('calling-code tables are the same in the Node, PHP and Python SDKs', () => {
  // The Python SDK test compares its table with libphonenumber (phonenumbers).
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const parse = (src) => {
    const regions = Object.fromEntries([...src.matchAll(/['"]([A-Z]{2})['"]\s*(?::|=>)\s*['"](\d+)['"]/g)].map((m) => [m[1], m[2]]));
    const nongeo = /NON_GEOGRAPHIC[A-Z_]*[^=]*=\s*[\[(]([^\])]*)[\])]/.exec(src);
    return { regions, nongeo: nongeo ? [...nongeo[1].matchAll(/\d+/g)].map((m) => m[0]) : null };
  };
  const node = parse(read('../src/callingCodes.ts').replace(/\b([A-Z]{2}):/g, "'$1':"));
  const php = parse(read('../../php/src/Check/CallingCodes.php'));
  const py = parse(read('../../python/src/formguard_verify/calling_codes.py'));
  assert.ok(Object.keys(node.regions).length > 240);
  assert.deepEqual(php, node);
  assert.deepEqual(py, node);
});

test('digit mapping', () => {
  assert.equal(asciiDigits('+٩٧١ ٥٠ ١٢٣ ٤٥٦٧'), '971501234567');
  assert.equal(asciiDigits('+९१ ९८७६५ ४३२१०'), '919876543210');
  assert.equal(asciiDigits('０１２３４５６７８９'), '0123456789');
});

test('phone allowed countries', () => {
  const c = (raw) => checkPhone(raw, ['nl', 'BE']).reasons;
  assert.deepEqual(c('+31 6 12345678'), []);
  assert.deepEqual(c('+32 470 12 34 56'), []);
  assert.deepEqual(c('+49 30 1234567'), ['country_not_allowed']);
  assert.deepEqual(c('030 1234567'), [], 'national format: region unknown, allowed');
  assert.equal(checkPhone('+٩٧١ ٥٠ ١٢٣ ٤٥٦٧').details.calling_code, '971');
});

const URLS = {
  https: ['https://example.org/a?b=c', []],
  'no scheme': ['example.org', []],
  'no scheme path': ['example.org/about', []],
  idn: ['ümlaut.example/päth', []],
  cyrillic: ['http://пример.рф', []],
  port: ['example.org:8080/x', []],
  userinfo: ['https://user:pw@example.org/', []],
  'public ip': ['http://8.8.8.8/', []],
  javascript: ['javascript:alert(1)', ['unsupported_scheme']],
  ftp: ['ftp://example.org/file', ['unsupported_scheme']],
  mailto: ['mailto:a@example.org', ['unsupported_scheme']],
  localhost: ['http://localhost:3000', ['private_address']],
  'private ip': ['http://192.168.1.1/admin', ['private_address']],
  'loopback v6': ['http://[::1]/', ['private_address']],
  'mapped v6': ['http://[::ffff:127.0.0.1]/', ['private_address']],
  'public v6': ['http://[2606:4700::1111]/', []],
  'dot local': ['printer.local', ['private_address']],
  spaces: ['exa mple.org', ['syntax']],
  'no tld': ['http://intranet/', ['syntax']],
  empty: ['', ['syntax']],
  'bad port': ['http://example.org:abc/', ['syntax']],
};
for (const [name, [raw, reasons]] of Object.entries(URLS)) {
  test(`url ${name}`, () => assert.deepEqual(checkUrl(raw).reasons, reasons));
}

test('policy', () => {
  const p = new Policy();
  assert.deepEqual(p.blocking('email', ['disposable', 'free_provider']), ['disposable']);
  assert.deepEqual(p.blocking('email', ['role_account']), []);
  assert.deepEqual(new Policy({ blockRole: true }).blocking('email', ['role_account']), ['role_account']);
  assert.deepEqual(new Policy({ block_role: true }).blocking('email', ['role_account']), ['role_account'], 'snake_case');
  assert.deepEqual(p.blocking('email', ['syntax']), ['syntax']);
  assert.deepEqual(p.blocking('email', ['typo_suspected'], null, { typo_source: 'distance' }), []);
  assert.deepEqual(p.blocking('email', ['typo_suspected'], null, { typo_source: 'map' }), ['typo_suspected']);
  assert.deepEqual(p.blocking('email', ['no_mx'], 'invalid'), ['no_mx']);
  assert.deepEqual(p.blocking('email', ['no_mx'], 'unknown'), []);
  assert.deepEqual(p.blocking('email', ['free_provider'], 'invalid'), [], 'site rules win over API');
  assert.deepEqual(p.blocking('email', ['something_new'], 'invalid'), ['something_new']);
  assert.deepEqual(p.blocking('phone', ['voip'], 'risky'), []);
  assert.deepEqual(new Policy({ blockVoip: true }).blocking('phone', ['voip'], 'risky'), ['voip']);
  assert.deepEqual(new Policy({ blockRisky: true }).blocking('url', ['something_new'], 'risky'), ['something_new']);
  assert.deepEqual(p.blocking('url', [], 'invalid'), ['invalid']);
});

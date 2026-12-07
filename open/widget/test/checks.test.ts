import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkEmailLocal, suggestDomain, osa } from '../src/checks/email';
import * as lists from '../src/lazy/email';
import { isGibberish } from '../src/checks/gibberish';
import { checkPhoneBasic } from '../src/checks/phone';
import { checkPhone } from '../src/lazy/phone';
import { checkUrlLocal } from '../src/checks/url';
import { checkNameLocal } from '../src/checks/name';
import { makeVerdict, blockingReasons, primaryReason } from '../src/verdict';
import { mergeConfig } from '../src/config';
import { messageKey, resolveMessages } from '../src/i18n';
import { en } from '../src/generated/messages';
import { messages as nl } from '../src/generated/messages.nl';
import { messages as de } from '../src/generated/messages.de';
import { messages as fr } from '../src/generated/messages.fr';
import { messages as es } from '../src/generated/messages.es';

const LANGS: Record<string, Record<string, string>> = { en, nl, de, fr, es };

const email = (s: string) => checkEmailLocal(s, lists);

describe('email syntax', () => {
  const ok = [
    'user@example.com', 'first.last+tag@sub.example.co.uk', "o'brien@example.ie", 'jörg@müller.de',
    '用户@例子.中国', 'иван@пример.рф', 'user@xn--mller-kva.de', '"john doe"@example.com', ' user@example.com ',
    'a@b.io', 'x_y-z@exa-mple.org', 'user@example.com.',
  ];
  const bad = [
    '', 'plainaddress', '@example.com', 'user@', 'user@localhost', 'user@1.2.3.4', 'user@[1.2.3.4]',
    'user@exa mple.com', 'us er@example.com', 'user..name@example.com', '.user@example.com', 'user.@example.com',
    'user@example', 'user@example.c', 'user@-example.com', 'user@exam_ple.com', 'user@example..com',
    'a'.repeat(65) + '@example.com', 'user@@example.com', 'user@example.com,', '<user@example.com>',
  ];
  for (const s of ok) it(`accepts ${JSON.stringify(s)}`, () => expect(email(s).reasons).not.toContain('syntax'));
  for (const s of bad) it(`rejects ${JSON.stringify(s)}`, () => expect(email(s).reasons).toContain('syntax'));
});

describe('not hashable but syntactically fine', () => {
  it('is checked locally, not flagged as a syntax error, and has no hash form', () => {
    // "--" in positions 3-4 is rejected by IDNA2008 (and the reference) but is not junk syntax.
    const r = email('jan@ab--cd.example');
    expect(r.reasons).toEqual([]);
    expect(r.canon).toBe(null);
  });
  it('double trailing dot is a syntax error (the reference would keep a trailing dot)', () => {
    expect(email('jan@example.com..').reasons).toEqual(['syntax']);
  });
});

describe('typo suggestion', () => {
  const cases: [string, string | null][] = [
    ['gmial.com', 'gmail.com'], ['hotmial.com', 'hotmail.com'], ['gmail.con', 'gmail.com'], ['yaho.com', 'yahoo.com'],
    ['outlok.com', 'outlook.com'], ['gmaill.con', 'gmail.com'], ['hotmaill.co.uk', 'hotmail.co.uk'], ['icloud.cmo', 'icloud.com'],
    ['gmail.com', null], ['hotmail.com', null], ['mail.com', null], ['gmx.de', null], ['me.com', null], ['web.de', null],
    ['abc.com', null], ['ibm.com', null], ['example.org', null], ['formguard.org', null], ['aol.de', null], ['tweakers.net', null],
    // pinned real domains (open/lists/domain_typos.json key -> itself; benchmark rows e00820, e01078)
    ['skype.com', null], ['max.com', null], ['kahoot.it', null], ['badoo.com', null], ['hover.com', null],
    // unpinned neighbours still get the suggestion
    ['skyp.com', 'sky.com'], ['macc.com', 'mac.com'],
  ];
  for (const [d, want] of cases) it(`${d} -> ${want}`, () => expect(suggestDomain(d, lists)).toBe(want));
  it('typo map never maps a real provider', () => {
    for (const k of lists.typoMap.keys()) expect(lists.freeProviders.has(k)).toBe(false);
  });
  it('typo-squat domains on the disposable list get the suggestion, not "disposable"', () => {
    const r = email('jan@gmial.com');
    expect(r.reasons).toContain('typo_suspected');
    expect(r.reasons).not.toContain('disposable');
    expect(r.suggestion).toBe('gmail.com');
  });
  it('osa distance', () => {
    expect(osa('gmial', 'gmail', 2)).toBe(1);
    expect(osa('abc', 'xyz', 1)).toBe(2);
  });
});

describe('role / free / disposable', () => {
  it('role accounts', () => {
    expect(email('info@example.com').reasons).toContain('role_account');
    expect(email('Info+x@example.com').reasons).toContain('role_account');
    expect(email('jan@example.com').reasons).not.toContain('role_account');
  });
  it('free providers', () => {
    expect(email('jan@gmail.com').reasons).toContain('free_provider');
    expect(email('jan@ziggo.nl').reasons).toContain('free_provider');
    expect(email('jan@example.com').reasons).not.toContain('free_provider');
  });
  it('disposable (GCS): every listed domain hits, subdomains too', () => {
    const listed = readFileSync(new URL('../../lists/disposable_domains.txt', import.meta.url), 'utf8').trim().split('\n');
    expect(listed.length).toBeGreaterThan(1000);
    for (const d of listed) expect(lists.isDisposable(d)).toBe(true);
    expect(lists.isDisposable('x.' + listed[0])).toBe(true);
    expect(email('a@' + listed[5]).reasons).toContain('disposable');
  });
  it('disposable (GCS): no false positives on real providers, low rate on random domains', () => {
    for (const d of lists.freeProviders) expect(lists.isDisposable(d)).toBe(false);
    let fp = 0;
    const n = 100_000;
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < n; i++) {
      const d = Math.floor(rnd() * 1e12).toString(36) + '-fg.com';
      if (lists.isDisposable(d)) fp++;
    }
    // 2 lookups (domain + parent) at 2^-14 each: expected ~12 per 100k; ceiling 0.1 %.
    expect(fp / n).toBeLessThan(0.001);
  });
});

describe('gibberish (conservative)', () => {
  const junk = ['asdfghjk', 'qwertyuiop', 'xkqzvbnrt', 'aaaaaaab', 'dfgdfgdfg', 'zxcvbnm123', 'hjkltrwq'];
  const real = [
    'jan', 'li', 'ng', 'ota', 'schmidt', 'mrschmidt', 'jvdberg', 'angstschweiss', 'krzysztof', 'brzeczyszczykiewicz',
    'mississippi', 'jean-pierre', 'oconnor', 'thompson', 'nguyen', 'wojciechowski', 'christopher', 'pfeiffer',
    'иван', 'александр', '用户', 'محمد', 'κώστας', 'jörg', 'françois', 'strengths', 'rhythms',
  ];
  for (const s of junk) it(`flags ${s}`, () => expect(isGibberish(s)).toBe(true));
  for (const s of real) it(`passes ${s}`, () => expect(isGibberish(s)).toBe(false));
});

describe('phone', () => {
  it('basic pre-check', () => {
    expect(checkPhoneBasic('+31 6 12345678').reasons).toEqual([]);
    expect(checkPhoneBasic('06-12345678').reasons).toEqual([]);
    expect(checkPhoneBasic('(020) 123 4567 ext. 12').reasons).toEqual([]);
    expect(checkPhoneBasic('call me').reasons).toEqual(['unparseable']);
    expect(checkPhoneBasic('123').reasons).toEqual(['too_short']);
    expect(checkPhoneBasic('+43 111').reasons).toEqual(['too_short']);
    expect(checkPhoneBasic('0043 111').reasons).toEqual(['too_short']);
    // Shortest valid numbers (benchmark rows p00001, p00295, p01135; same limits as the SDKs).
    for (const v of ['62889', '21 234', '7012', '8999', '+43 1110', '0043 1110', '+247 62889']) {
      expect(checkPhoneBasic(v).reasons, v).toEqual([]);
    }
    expect(checkPhoneBasic('+١٢٣٤٥٦٧٨٩').reasons).toEqual([]);
  });
  it('per-country (libphonenumber-js min)', () => {
    expect(checkPhone('06 12345678', 'NL', []).reasons).toEqual([]);
    expect(checkPhone('06 12345678', 'NL', []).e164).toBe('+31612345678');
    expect(['too_short', 'invalid_for_region']).toContain(checkPhone('+31 6 1234', null, []).reasons[0]);
    expect(checkPhone('+49 30 123456789012345', null, []).reasons).toEqual(['too_long']);
    // Short national numbers of small territories pass the per-country check too.
    for (const [v, c] of [['62889', 'AC'], ['21 234', 'CK'], ['7012', 'NU'], ['8999', 'TA']] as const) {
      expect(checkPhone(v, c, []).reasons, `${c} ${v}`).toEqual([]);
    }
    expect(checkPhone('+1 202 555 0123', null, ['NL', 'BE']).reasons).toContain('country_not_allowed');
    expect(checkPhone('+32 470 12 34 56', null, ['NL', 'BE']).reasons).toEqual([]);
    // national format without a country: nothing reliable to say locally
    expect(checkPhone('0612345678', null, []).reasons).toEqual([]);
    expect(checkPhone('0031612345678', null, []).reasons).toEqual([]);
  });
});

describe('url', () => {
  const ok = ['example.org', 'example.org/about', 'https://example.org/a?b=c', 'http://sub.example.co.uk', 'www.example.com',
    'bücher.example', 'https://bücher.de/päth', 'example.org:8080/x', '//example.org', 'https://1.2.3.4/',
    'local.example', 'https://internal.example.org/'];
  const bad: [string, string][] = [['javascript:alert(1)', 'unsupported_scheme'], ['ftp://example.org', 'unsupported_scheme'],
    ['mailto:x@example.org', 'unsupported_scheme'], ['not a url', 'syntax'], ['localhost', 'private_address'], ['http://exa_mple.com', 'syntax'],
    ['https://example', 'syntax'], ['example.c', 'syntax'],
    // special-use names, as in the SDKs and the API (benchmark row u00178)
    ['http://printer.local/', 'private_address'], ['http://printer.local./', 'private_address'],
    ['https://wiki.internal/x', 'private_address'], ['nas.lan', 'private_address'],
    ['http://router.home.arpa/', 'private_address'], ['http://box.localdomain', 'private_address'],
    ['http://app.localhost:3000/', 'private_address'], ['http://WIKI.Internal/', 'private_address']];
  for (const s of ok) it(`accepts ${s}`, () => expect(checkUrlLocal(s)).toEqual([]));
  for (const [s, r] of bad) it(`rejects ${s}`, () => expect(checkUrlLocal(s)).toEqual([r]));
});

describe('name', () => {
  it('heuristics', () => {
    expect(checkNameLocal('Jan de Vries')).toEqual([]);
    expect(checkNameLocal('Li')).toEqual([]);
    expect(checkNameLocal('Nguyễn Văn An')).toEqual([]);
    expect(checkNameLocal('王小明')).toEqual([]);
    expect(checkNameLocal('Scunthorpe Dickens')).toEqual([]);
    expect(checkNameLocal('J')).toEqual(['too_short']);
    expect(checkNameLocal('Buy now www.spam.example')).toEqual(['contains_url']);
    expect(checkNameLocal('cheap-pills.com')).toEqual(['contains_url']);
    expect(checkNameLocal('fuck you')).toEqual(['profanity']);
    expect(checkNameLocal('asdfghjkl')).toEqual(['gibberish']);
    expect(checkNameLocal('John 12345')).toEqual(['gibberish']);
  });
});

describe('verdicts', () => {
  const cfg = mergeConfig({});
  it('syntax is invalid and blocks', () => {
    const v = makeVerdict('email', ['syntax'], null, null, cfg);
    expect(v).toMatchObject({ status: 'invalid', blocking: true });
  });
  it('role/free/gibberish are risky, not blocking, by default', () => {
    const v = makeVerdict('email', ['role_account', 'free_provider', 'gibberish'], null, null, cfg);
    expect(v).toMatchObject({ status: 'risky', blocking: false });
    const strict = mergeConfig({ rules: { email: { blockRole: true } } });
    expect(makeVerdict('email', ['role_account'], null, null, strict)).toMatchObject({ status: 'invalid', blocking: true });
  });
  it('a local (probabilistic) disposable hit is only risky until the API confirms it', () => {
    expect(makeVerdict('email', ['disposable'], null, null, cfg)).toMatchObject({ status: 'risky', blocking: false });
    const confirmed = makeVerdict('email', ['disposable'], null,
      { name: 'e', type: 'email', status: 'invalid', reasons: ['disposable'], suggestion: null }, cfg);
    expect(confirmed).toMatchObject({ status: 'invalid', blocking: true, source: 'api' });
    const denied = makeVerdict('email', ['disposable'], null,
      { name: 'e', type: 'email', status: 'valid', reasons: [], suggestion: null }, cfg);
    expect(denied).toMatchObject({ status: 'valid', blocking: false, reasons: [] });
  });
  it('the API overrides a local phone metadata verdict (benchmark row p01665, +263 13 12345)', () => {
    const api = (status: 'valid' | 'unknown' | 'invalid', reasons: string[] = []) =>
      ({ name: 'p', type: 'phone' as const, status, reasons, suggestion: null });
    expect(makeVerdict('phone', ['invalid_for_region'], null, api('valid'), cfg))
      .toMatchObject({ status: 'valid', blocking: false, reasons: [] });
    expect(makeVerdict('phone', ['invalid_for_region'], null, api('invalid', ['invalid_for_region']), cfg))
      .toMatchObject({ status: 'invalid', blocking: true });
    // API could not check: the local verdict stands.
    expect(makeVerdict('phone', ['invalid_for_region'], null, api('unknown'), cfg)).toMatchObject({ blocking: true });
    // Not metadata-derived: stays.
    expect(makeVerdict('phone', ['country_not_allowed'], null, api('valid'), cfg)).toMatchObject({ blocking: true });
  });
  it('API invalid (no_mx) blocks; unknown never blocks', () => {
    expect(makeVerdict('email', [], null, { name: 'e', type: 'email', status: 'invalid', reasons: ['no_mx'], suggestion: null }, cfg).blocking).toBe(true);
    expect(makeVerdict('email', [], null, { name: 'e', type: 'email', status: 'unknown', reasons: [], suggestion: null }, cfg))
      .toMatchObject({ status: 'unknown', blocking: false });
  });
  it('typo is a hint, not a block, by default', () => {
    expect(makeVerdict('email', ['typo_suspected'], 'gmail.com', null, cfg)).toMatchObject({ status: 'risky', blocking: false, suggestion: 'gmail.com' });
  });
  it('a typo suggestion is the message even when the API also says disposable / no MX (gmial.com)', () => {
    const api = { name: 'e', type: 'email', status: 'invalid' as const, reasons: ['disposable', 'typo_suspected'], suggestion: 'gmail.com' };
    const v = makeVerdict('email', ['typo_suspected'], 'gmail.com', api, cfg);
    expect(v).toMatchObject({ status: 'invalid', blocking: true, suggestion: 'gmail.com' });
    const wp = mergeConfig({ rules: { email: { blockTypo: true } } });
    expect(primaryReason(blockingReasons(v, 'email', wp, 'invalid'))).toBe('typo_suspected');
    expect(primaryReason(['no_mx', 'typo_suspected'])).toBe('typo_suspected');
    expect(primaryReason(['syntax', 'typo_suspected'])).toBe('typo_suspected');
    // Without a corrected address a typo is the least helpful message.
    expect(primaryReason(['typo_suspected', 'no_mx'], false)).toBe('no_mx');
    expect(messageKey('email', 'typo_suspected', false)).toBe('email_gibberish');
  });
  it('url private_address gets its own message (not "could not be reached"), in every language', () => {
    expect(messageKey('url', 'private_address')).toBe('url_private');
    expect(messageKey('url', 'unreachable')).toBe('url_unreachable');
    expect(messageKey('url', 'syntax')).toBe('url_invalid');
    for (const [lang, builtin] of Object.entries(LANGS)) {
      const m = resolveMessages(lang, {}, builtin);
      expect(m.url_private, lang).toBeTruthy();
      expect(m.url_private).not.toBe(m.url_unreachable);
    }
    expect(resolveMessages('en', {}).url_private).toBe('Please enter a public web address.');
  });
  it('monitor mode never blocks', () => {
    const mon = mergeConfig({ mode: 'monitor' });
    expect(makeVerdict('email', ['syntax'], null, null, mon)).toMatchObject({ status: 'invalid', blocking: false });
  });
  it('name: contains_url blocks, profanity is risky', () => {
    expect(makeVerdict('name', ['contains_url'], null, null, cfg).blocking).toBe(true);
    expect(makeVerdict('name', ['profanity'], null, null, cfg)).toMatchObject({ status: 'risky', blocking: false });
  });
  it('phone: invalid_for_region blocks; voip only with blockVoip', () => {
    expect(makeVerdict('phone', ['invalid_for_region'], null, null, cfg).blocking).toBe(true);
    const api = { name: 'p', type: 'phone', status: 'risky' as const, reasons: ['voip'], suggestion: null };
    expect(makeVerdict('phone', [], null, api, cfg).blocking).toBe(false);
    expect(makeVerdict('phone', [], null, api, mergeConfig({ rules: { phone: { blockVoip: true } } })).blocking).toBe(true);
  });
});

// Local field checks (protocol v1 §7): no network access.
//
// Ported from open/server-sdk/php/src/Check/EmailCheck.php (check, syntaxValid,
// nearestTopDomain, osaDistance), PhoneCheck.php (check, asciiDigits), UrlCheck.php (check,
// extractHost) and Result.php. Same reason codes, same decisions.
import { BlockList, isIPv4, isIPv6 } from 'node:net';
import { matchCallingCode, regionsFor } from './callingCodes.js';
import { domainToAscii, pyStrip } from './email.js';
import { Lists } from './lists.js';

export type LocalStatus = 'valid' | 'invalid' | 'risky';

/** Outcome of a local check. Reason codes are the protocol v1 §5 codes. */
export class CheckResult {
  status: LocalStatus = 'valid';
  reasons: string[] = [];
  /** Corrected domain for typo_suspected. */
  suggestion: string | null = null;
  /** e.g. domain, host, calling_code, typo_source ('map' | 'distance'). */
  details: Record<string, string> = {};

  constructor(public readonly type: string) {}

  add(reason: string, status: LocalStatus): void {
    if (!this.reasons.includes(reason)) this.reasons.push(reason);
    if (status === 'invalid' || (status === 'risky' && this.status === 'valid')) this.status = status;
  }

  has(reason: string): boolean {
    return this.reasons.includes(reason);
  }
}

// ---------------------------------------------------------------- email

/** RFC 5322 atext plus any Unicode letter, mark or number. */
const ATOM = "[\\p{L}\\p{M}\\p{N}!#$%&'*+/=?^_`{|}~-]+";
const DOT_ATOM = new RegExp(`^${ATOM}(?:\\.${ATOM})*$`, 'u');
const QUOTED = /^"(?:[^"\\\p{Cc}]|\\[^\p{Cc}])*"$/u;
const LABEL = '[\\p{L}\\p{M}\\p{N}](?:[\\p{L}\\p{M}\\p{N}-]*[\\p{L}\\p{M}\\p{N}])?';
// At least two labels; the TLD is letters (any script) or a punycode label.
const EMAIL_DOMAIN = new RegExp(`^(?:${LABEL}\\.)+(?:\\p{L}[\\p{L}\\p{M}]+|xn--[a-z0-9-]+)$`, 'iu');

/** Pragmatic address syntax (EmailCheck::syntaxValid in the PHP SDK). */
export function emailSyntaxValid(s: string): boolean {
  if (Array.from(s).length > 254 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(s)) return false;
  const at = s.lastIndexOf('@');
  if (at <= 0 || at === s.length - 1) return false;
  const local = s.slice(0, at);
  let domain = s.slice(at + 1);
  if (Buffer.byteLength(local, 'utf8') > 64) return false;
  if (!DOT_ATOM.test(local) && !QUOTED.test(local)) return false;
  if (domain.endsWith('.')) domain = domain.slice(0, -1);
  if (!EMAIL_DOMAIN.test(domain)) return false;
  return domain.split('.').every((l) => Array.from(l).length <= 63);
}

/** Optimal string alignment distance (Levenshtein plus adjacent transposition). */
export function osaDistance(a: string, b: string): number {
  const la = a.length, lb = b.length;
  const d: number[][] = [];
  for (let i = 0; i <= la; i++) d[i] = [i];
  for (let j = 0; j <= lb; j++) d[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[la][lb];
}

/** A top domain at OSA distance 1, when the domain is not itself a top domain. */
function nearestTopDomain(lists: Lists, domain: string): string | null {
  const top = lists.topDomains();
  if (top.includes(domain) || domain.length < 6) return null;
  for (const t of top) {
    if (Math.abs(t.length - domain.length) <= 1 && osaDistance(domain, t) === 1) return t;
  }
  return null;
}

/**
 * Local email checks: syntax, disposable, role account, free provider, typo suggestion.
 * Syntax is pragmatic, not RFC 5322 complete: internationalised local parts and domains are
 * allowed; comments, IP-literal domains and dotless domains are not.
 */
export function checkEmail(raw: string, lists: Lists = Lists.bundled()): CheckResult {
  const r = new CheckResult('email');
  const s = pyStrip(String(raw ?? ''));
  if (s === '' || !emailSyntaxValid(s)) {
    r.add('syntax', 'invalid');
    return r;
  }
  const at = s.lastIndexOf('@');
  const local = s.slice(0, at);
  let domain = s.slice(at + 1).toLowerCase();
  if (domain.endsWith('.')) domain = domain.slice(0, -1);
  const ascii = domainToAscii(domain);
  if (ascii === null) {
    r.add('syntax', 'invalid');
    return r;
  }
  domain = ascii;
  r.details.domain = domain;
  if (lists.isDisposable(domain)) r.add('disposable', 'risky');
  if (lists.isRole(local)) r.add('role_account', 'risky');
  if (lists.isFreeProvider(domain)) r.add('free_provider', 'risky');
  const typo = lists.typoMapLookup(domain);
  if (typo !== null && typo !== domain) {
    r.add('typo_suspected', 'risky');
    r.suggestion = typo;
    r.details.typo_source = 'map';
  } else if (typo === null && !lists.isFreeProvider(domain) && !lists.isDisposable(domain)) {
    // (typo === domain: a pinned real domain, e.g. skype.com, max.com — never "corrected")
    const near = nearestTopDomain(lists, domain);
    if (near !== null) {
      r.add('typo_suspected', 'risky');
      r.suggestion = near;
      r.details.typo_source = 'distance';
    }
  }
  return r;
}

// ---------------------------------------------------------------- phone

// Shortest valid numbers in libphonenumber metadata: 4 national digits (NU 7012, SH/TA/TK,
// AC/CK/FK 5) and 6 international digits (+43 1110, +49 1640). Same values in the PHP and
// Python SDKs and the widget's checkPhoneBasic.
export const PHONE_MIN_DIGITS = 4;
export const PHONE_MIN_DIGITS_INTL = 6;
export const PHONE_MAX_DIGITS = 15; // E.164 maximum

const ND = /^\p{Nd}$/u;

/** Map decimal digits of any script to ASCII, dropping everything else. */
export function asciiDigits(s: string): string {
  let out = '';
  for (const ch of s.match(/\p{Nd}/gu) ?? []) {
    if (ch.length === 1 && ch >= '0' && ch <= '9') {
      out += ch;
      continue;
    }
    // Unicode decimal digits come in contiguous runs of ten, 0..9: the value is the number
    // of Nd code points directly before it, mod 10.
    const cp = ch.codePointAt(0)!;
    let k = 0;
    while (k < 60 && ND.test(String.fromCodePoint(cp - k - 1))) k++;
    out += String(k % 10);
  }
  return out;
}

/**
 * BASIC phone plausibility only — digits and length sanity, plus a coarse calling-code rule
 * for allowed countries. NOT libphonenumber: region validity and line type come from the API.
 */
export function checkPhone(raw: string, allowedCountries: string[] = []): CheckResult {
  const allowed = allowedCountries.map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  const r = new CheckResult('phone');
  const s = pyStrip(String(raw ?? ''));
  if (s === '') {
    r.add('unparseable', 'invalid');
    return r;
  }
  // Split off an extension: "ext. 12", "x12", "#12".
  const main = s.replace(/\s*(?:ext\.?|extension|x|#)\s*\p{Nd}{1,6}$/iu, '');
  // Allowed: any decimal digit (any script), spaces, - . / ( ), one leading + .
  if (!/^\+?[\p{Nd}\s\-./()‐-― ]+$/u.test(main)) {
    r.add('unparseable', 'invalid');
    return r;
  }
  let digits = asciiDigits(main);
  let intl = main[0] === '+';
  if (!intl && digits.startsWith('00')) {
    intl = true;
    digits = digits.slice(2);
  }
  const n = digits.length;
  if (n === 0) {
    r.add('unparseable', 'invalid');
    return r;
  }
  if (n < (intl ? PHONE_MIN_DIGITS_INTL : PHONE_MIN_DIGITS)) {
    r.add('too_short', 'invalid');
    return r;
  }
  if (n > PHONE_MAX_DIGITS) {
    r.add('too_long', 'invalid');
    return r;
  }
  if (intl) {
    const code = matchCallingCode(digits);
    if (code === null) {
      r.add('invalid_for_region', 'invalid');
      return r;
    }
    r.details.calling_code = code;
    if (allowed.length && !regionsFor(code).some((x) => allowed.includes(x))) r.add('country_not_allowed', 'invalid');
  }
  return r;
}

// ---------------------------------------------------------------- url

/** Schemes recognised even without "//" so that "javascript:..." is not read as a host. */
const KNOWN_SCHEMES = ['javascript', 'data', 'vbscript', 'mailto', 'tel', 'sms', 'file', 'ftp',
  'ftps', 'sftp', 'ssh', 'about', 'blob', 'chrome', 'irc', 'news', 'telnet', 'ws', 'wss', 'git'];

/**
 * Non-public address ranges (private, loopback, link-local, CGNAT, documentation, benchmark,
 * multicast, reserved). Same table in the Python SDK (formguard/checks.py _PRIVATE_NETS).
 */
const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4],
  ['240.0.0.0', 4]] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7],
  ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');

export function isPrivateIp(ip: string): boolean {
  if (isIPv4(ip)) return PRIVATE.check(ip, 'ipv4');
  if (!isIPv6(ip)) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPrivateIp(mapped[1]);
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16), lo = parseInt(hexMapped[2], 16);
    return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return PRIVATE.check(ip, 'ipv6');
}

/** Host part of an absolute http(s) URL, or null when it cannot be parsed. */
function extractHost(url: string): string | null {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(url);
  if (!m) return null;
  let authority = m[1];
  const at = authority.lastIndexOf('@');
  if (at >= 0) authority = authority.slice(at + 1);
  if (authority === '') return null;
  if (authority[0] === '[') {
    const end = authority.indexOf(']');
    if (end < 0) return null;
    const rest = authority.slice(end + 1);
    if (rest !== '' && !/^:\d{1,5}$/.test(rest)) return null;
    return authority.slice(0, end + 1);
  }
  const colon = authority.lastIndexOf(':');
  if (colon >= 0) {
    const port = authority.slice(colon + 1);
    if (port !== '' && !/^\d{1,5}$/.test(port)) return null;
    authority = authority.slice(0, colon);
  }
  return authority === '' ? null : authority;
}

const HOST_LABEL = '[\\p{L}\\p{M}\\p{N}_](?:[\\p{L}\\p{M}\\p{N}_-]*[\\p{L}\\p{M}\\p{N}])?';
const HOST = new RegExp(`^(?:${HOST_LABEL}\\.)+(?:\\p{L}[\\p{L}\\p{M}]+|xn--[a-z0-9-]+)$`, 'u');

/**
 * Local URL checks: syntax, unsupported scheme, private address. A missing scheme is accepted
 * ("example.org/about" means http(s)://example.org/about). Reachability, parking and DNS are
 * API checks.
 */
export function checkUrl(raw: string): CheckResult {
  const r = new CheckResult('url');
  let s = pyStrip(String(raw ?? ''));
  if (s === '' || /[\s\p{Cc}]/u.test(s)) {
    r.add('syntax', 'invalid');
    return r;
  }
  const m = /^([a-z][a-z0-9+.-]*):(\/\/)?/i.exec(s);
  if (m) {
    const scheme = m[1].toLowerCase();
    if (m[2] || KNOWN_SCHEMES.includes(scheme)) {
      if (scheme !== 'http' && scheme !== 'https') {
        r.add('unsupported_scheme', 'invalid');
        return r;
      }
    } else {
      s = 'http://' + s; // host:port/path without scheme
    }
  } else if (s.startsWith('//')) {
    s = 'http:' + s;
  } else {
    s = 'http://' + s;
  }
  const host = extractHost(s);
  if (host === null) {
    r.add('syntax', 'invalid');
    return r;
  }
  r.details.host = host;
  let ip = host;
  if (ip[0] === '[') {
    ip = ip.slice(1, -1);
    if (!isIPv6(ip)) {
      r.add('syntax', 'invalid');
      return r;
    }
  }
  if (isIPv4(ip) || isIPv6(ip)) {
    if (isPrivateIp(ip)) r.add('private_address', 'invalid');
    return r;
  }
  let h = host.toLowerCase();
  if (h.endsWith('.')) h = h.slice(0, -1);
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa|localdomain)$/.test(h)) {
    r.add('private_address', 'invalid');
    return r;
  }
  if (!HOST.test(h)) r.add('syntax', 'invalid');
  return r;
}

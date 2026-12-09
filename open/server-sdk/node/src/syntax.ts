// Value syntax (open/spec/README.md §2.1): the one check this SDK makes itself, before any token
// step (spec §6). Every vector in open/spec/syntax-vectors.json must pass (test/syntax.test.mjs).
//
// Ported from open/widget/src/lazy/syntax.ts (hostOk, email, phoneNumber, phone, url,
// syntaxError, fallbackError), itself a port of open/spec/syntax.py (host_shape, email,
// _phone_split, phone, url, check, fallback); without the widget's meantAs/check/localVerdict.
// Differences from the widget: values are trimmed here (Python str.strip(), pyStrip), and an
// unknown type throws a TypeError (Python: KeyError). Lengths count code points (Python len),
// not UTF-16 units.
import { pyStrip } from './email.js';

export type SyntaxType = 'email' | 'phone' | 'url';
export const SYNTAX_TYPES: readonly SyntaxType[] = ['email', 'phone', 'url'];

const MAX: Record<SyntaxType, number> = { email: 254, phone: 64, url: 2048 };
const cps = (s: string): string[] => Array.from(s);

// Label separators UTS-46 maps to "." (full stop, ideographic, fullwidth, halfwidth).
const DOTS = /[.。．｡]/;
// Letters, marks, digits, `-` and the IDNA2008 CONTEXTO/J code points (RFC 5892: Catalan
// "col\u00b7legi", Katakana middle dot, Greek keraia, Hebrew geresh, ZWNJ/ZWJ); IDNA decides context.
const LABEL = /^(?![\p{M}-])[\p{L}\p{M}\p{Nd}\u00b7\u0375\u05f3\u05f4\u30fb\u200c\u200d-]{1,63}$/u;
const TLD = /^(?:\p{L}[\p{L}\p{M}]+|[Xx][Nn]--[A-Za-z0-9-]+)$/u;

/** Spec §2.1 domain shape: an email domain or a URL host. */
function hostOk(h: string, trailingDot: boolean): boolean {
  if (trailingDot && DOTS.test(h.slice(-1))) h = h.slice(0, -1);
  if (!h || cps(h).length > 253) return false;
  const labels = h.split(new RegExp(DOTS.source, 'g'));
  if (labels.length < 2) return false;
  for (const l of labels) {
    const c = cps(l);
    if (!LABEL.test(l) || c[c.length - 1] === '-') return false;
    if (c[2] === '-' && c[3] === '-' && c.slice(0, 4).join('').toLowerCase() !== 'xn--') return false;
  }
  return TLD.test(labels[labels.length - 1]);
}

// One dot-atom of the local part: RFC 5322 atext, or non-ASCII letters, marks and numbers.
const ATOM = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~\-\p{L}\p{M}\p{N}]+$/u;

function email(s: string): string | null {
  const at = s.lastIndexOf('@');
  if (at < 0) return 'syntax';
  const local = s.slice(0, at);
  const bytes = new TextEncoder().encode(local).length;
  if (bytes < 1 || bytes > 64 || !local.split('.').every((a) => ATOM.test(a))) return 'syntax';
  return hostOk(s.slice(at + 1), false) ? null : 'syntax';
}

// Space separators (Zs) spelled out, as in the reference. Extension words: syntax.py EXT_WORDS,
// longest first; an optional `:` may follow the word ("Ext: 1200").
const SP = '\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u202f\\u205f\\u3000';
const EXT = new RegExp(
  '^(.*?)[' + SP + ',;]*(?:extension|extensi\\u00f3n|\\u0e40\\u0e1a\\u0e2d\\u0e23\\u0e4c\\u0e15\\u0e48\\u0e2d|poste|\\u062f\\u0627\\u062e\\u0644\\u06cc|\\u05e9\\u05dc\\u05d5\\u05d7\\u05d4|ext\\.|\\u0434\\u043e\\u0431\\.|int\\.|wew\\.|ext|dw\\.|\\u0434\\u043e\\u0431|\\u0432\\u043d\\.|int|wew|\\u0e15\\u0e48\\u0e2d|ex|dw|\\u0432\\u043d|w\\.|x|#):?[' + SP + ']*(\\p{Nd}{1,7})$',
  'iu',
);
const PLUS = /[+＋]/;
const PLUSES = /[+＋]/g;
// Digits, spaces, invisible format characters (copied numbers carry them) and + ( ) - . / with
// the dash, minus and fullwidth forms libphonenumber also reads as punctuation.
const PHONE_OK = /^[\p{Nd}\p{Zs}\p{Cf}+＋\-‐-―−－().（）/／．]*$/u;

/** The number without its extension (spec §2.1). */
function phoneNumber(s: string): string {
  const m = EXT.exec(s);
  return m && /\p{Nd}/u.test(m[1]) ? m[1] : s;
}

function phone(s: string): string | null {
  const num = phoneNumber(s);
  if (!/\p{Nd}/u.test(num) || !PHONE_OK.test(num)) return 'syntax';
  const plus = num.match(PLUSES);
  if (plus) {
    // `+` first (also right after `(`), or last: right-to-left pages write "966 5…+".
    const at = num.search(PLUS);
    const bare = (t: string) => t.replace(/[\p{Zs}\p{Cf}]/gu, '');
    if (plus.length > 1 || (!/^[(（]?$/.test(bare(num.slice(0, at))) && bare(num.slice(at + 1)))) return 'syntax';
  }
  return null;
}

const SCHEME = /^([A-Za-z][A-Za-z0-9+-]*):/;
const HOSTPORT = /^[^/?#:]+:[0-9]{1,5}(?:[/?#]|$)/;

function url(s: string): string | null {
  const m = SCHEME.exec(s);
  let rest = s;
  if (m && !HOSTPORT.test(s)) {
    if (!/^https?$/i.test(m[1])) return 'unsupported_scheme';
    if (s.slice(m[0].length, m[0].length + 2) !== '//') return 'syntax';
    rest = s.slice(m[0].length + 2);
  }
  const i = rest.search(/[/?#]/);
  const auth = i < 0 ? rest : rest.slice(0, i);
  if (!auth || auth.includes('@')) return 'syntax';
  let host = auth;
  const c = auth.lastIndexOf(':');
  if (c >= 0) {
    const port = auth.slice(c + 1);
    if (!/^[0-9]{1,5}$/.test(port) || +port < 1 || +port > 65535) return 'syntax';
    host = auth.slice(0, c);
  }
  if (!hostOk(host, true)) return 'syntax';
  return i >= 0 && /[<>"`\p{Z}\p{C}]/u.test(rest.slice(i)) ? 'syntax' : null;
}

function checkTrimmed(type: SyntaxType, s: string): string | null {
  if (cps(s).length > MAX[type]) return 'syntax';
  return type === 'email' ? email(s) : type === 'phone' ? phone(s) : url(s);
}

function trimmed(type: string, value: string): string {
  if (!(SYNTAX_TYPES as readonly string[]).includes(type)) throw new TypeError(`formguard: unknown field type ${JSON.stringify(type)} (email, phone or url)`);
  return pyStrip(String(value ?? ''));
}

/**
 * Spec §2.1 value syntax: null when `value` passes, else the reason (`syntax`,
 * `unsupported_scheme`). The value is trimmed first (Python `str.strip()`); an empty value fails
 * (the one-call helpers skip empty fields). Use it for inputs that FormGuard does not see.
 */
export function syntaxError(type: SyntaxType, value: string): string | null {
  return checkTrimmed(type, trimmed(type, value));
}

/**
 * Spec §2.1 fallback, for a value the API did not answer for (down, timeout, 429): the syntax
 * check plus the phone digit bounds (6–17 digits after `+`, 4–17 otherwise).
 */
export function fallbackError(type: SyntaxType, value: string): string | null {
  const s = trimmed(type, value);
  const r = checkTrimmed(type, s);
  if (r || type !== 'phone') return r;
  const num = phoneNumber(s);
  const n = (num.match(/\p{Nd}/gu) || []).length;
  const lo = PLUS.test(num) ? 6 : 4;
  return n < lo ? 'too_short' : n > 17 ? 'too_long' : null;
}

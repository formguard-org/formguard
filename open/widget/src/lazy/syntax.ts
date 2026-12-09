// Lazy chunk `syntax`: value syntax (open/spec/README.md §2.1), the one check the browser makes
// itself. Loaded with the first scan that finds a checkable field (controller.ts; core size gate);
// a value's check waits for it. Reference: open/spec/syntax.py; every vector in
// open/spec/syntax-vectors.json must pass (test/spec.test.ts). Values arrive trimmed (spec.ts
// pyTrim: no shared module, it would split the ESM core). Lengths count code points (Python len),
// not UTF-16 units. The build escapes non-ASCII characters (every built file stays ASCII-only).
import type { FieldType, Verdict } from '../types';

const MAX: Record<FieldType, number> = { email: 254, phone: 64, url: 2048 };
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

/** Spec §2.1 for a trimmed value: null when it passes, else the reason (`syntax`, `unsupported_scheme`). */
export function syntaxError(type: FieldType, s: string): string | null {
  if (cps(s).length > MAX[type]) return 'syntax';
  return type === 'email' ? email(s) : type === 'phone' ? phone(s) : url(s);
}

/**
 * Spec §2.1 fallback, for a value the API did not answer for (down, timeout, 429): the syntax
 * check plus the phone digit bounds (6–17 digits after `+`, 4–17 otherwise).
 */
export function fallbackError(type: FieldType, s: string): string | null {
  const r = syntaxError(type, s);
  if (r || type !== 'phone') return r;
  const num = phoneNumber(s);
  const n = (num.match(/\p{Nd}/gu) || []).length;
  const lo = PLUS.test(num) ? 6 : 4;
  return n < lo ? 'too_short' : n > 17 ? 'too_long' : null;
}

/**
 * A field typed only by its label, name or placeholder may hold free text ("Phone model":
 * "iPhone 15 Pro", "Website" in a job form: "Sales Manager", "E-mail or phone": a number). Its
 * value gets the §2.1 check only when it is meant as the type: email with an `@`; phone with
 * at least 6 digits and more digits than letters; URL with a scheme or `www.`, or a dot and no
 * whitespace. Other values (`n/a`, `-`, a sentence) stay unchecked.
 */
export function meantAs(type: FieldType, s: string): boolean {
  if (type === 'email') return s.includes('@');
  if (type === 'phone') {
    const digits = (s.match(/\p{Nd}/gu) || []).length;
    return digits >= 6 && digits > (s.match(/\p{L}/gu) || []).length;
  }
  return /^(?:[a-z][a-z0-9+-]*:|www\.)/i.test(s) || (/\./.test(s) && !/\s/.test(s));
}

/** The §2.1 result for a field's trimmed value; `labelOnly`: the field was typed by its label. */
export function check(type: FieldType, s: string, labelOnly: boolean): string | null {
  return !labelOnly || meantAs(type, s) ? syntaxError(type, s) : null;
}

/**
 * The verdict for a value failing §2.1 (`syntax`, `unsupported_scheme`; without an API answer
 * also a phone's `too_short` / `too_long`): `invalid` with that reason first, `source: 'local'`,
 * whatever the API said. The API's other reasons and details are kept (its typo suggestion is
 * dropped: fixing the domain would not fix the address). It blocks in active mode: the first
 * reason always blocks (spec §5: `invalid`).
 */
export function localVerdict(reason: string, api: Verdict | null, active: boolean): Verdict {
  const reasons = [reason, ...(api ? api.reasons.filter((r) => r !== reason && r !== 'typo_suspected' && r !== 'typo_confirmed') : [])];
  return { status: 'invalid', reasons, suggestion: null, source: 'local', blocking: active, ...(api && api.details ? { details: api.details } : {}) };
}

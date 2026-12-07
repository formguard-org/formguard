// FormGuard protocol v1 §2 (email canonicalisation + hash) and §3 (value hash).
//
// Ported from the reference implementation open/spec/gen_vectors.py, canonical_email(),
// email_hash() and value_hash(); structure follows open/server-sdk/php/src/Email.php run()
// and open/widget/src/spec.ts canonicalEmail(). Every vector in open/spec/vectors.json must pass.
import { createHash } from 'node:crypto';
import { toAsciiDomain } from './idna.js';

// Python's str.strip() whitespace set (str.isspace). Differs from JS trim(): it includes
// U+001C–U+001F and U+0085, and excludes U+FEFF.
// Copied from open/widget/src/spec.ts (WS / TRIM / pyTrim).
const WS = '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const TRIM = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g');
// A lone surrogate cannot be UTF-8 encoded; Python raises there, so such input is not hashable.
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Trim exactly like Python's str.strip(). */
export function pyStrip(s: string): string {
  return s.replace(TRIM, '');
}

export interface CanonicalEmail {
  /** ASCII domain as sent to the API (§2 step 3, before the gmail rewrite). */
  domain: string;
  canonical: string;
}

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

/**
 * Convert a lower-cased domain (one trailing ASCII dot already stripped) to ASCII per UTS-46
 * non-transitional + IDNA2008 rules, or null when the reference would reject it.
 */
export function domainToAscii(domain: string): string | null {
  if (domain === '' || domain.endsWith('.')) return null;
  // A trailing "。"/"．" maps to "." under UTS-46; the reference (Python idna) keeps that
  // root label, e.g. "例。" -> "xn--fsq.", and so does toAsciiDomain.
  return toAsciiDomain(domain);
}

/** §2 steps 1–7. Returns null when the address is not hashable. */
export function canonicalEmail(raw: string): CanonicalEmail | null {
  if (typeof raw !== 'string' || LONE_SURROGATE.test(raw)) return null;
  // 1. trim (Python str.strip)
  const s = pyStrip(raw);
  // 2. split at the last @
  const at = s.lastIndexOf('@');
  if (at <= 0 || at === s.length - 1) return null;
  // 3. domain: lowercase, strip one trailing dot, IDNA
  let domain = s.slice(at + 1).toLowerCase();
  if (domain.endsWith('.')) domain = domain.slice(0, -1);
  const ascii = domainToAscii(domain);
  if (ascii === null) return null;
  // 4. local part: NFC, lowercase
  let local = s.slice(0, at).normalize('NFC').toLowerCase();
  // 5. drop +tag when something remains before the +
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  // 6. gmail dot rule; the reference keeps the local part if removing dots empties it
  let canonDomain = ascii;
  if (ascii === 'gmail.com' || ascii === 'googlemail.com') {
    local = local.replace(/\./g, '') || local;
    canonDomain = 'gmail.com';
  }
  return { domain: ascii, canonical: local + '@' + canonDomain };
}

/** §2 step 8: lowercase hex SHA-256 of the canonical address, or null when not hashable. */
export function emailHash(raw: string): string | null {
  const c = canonicalEmail(raw);
  return c === null ? null : sha256Hex(c.canonical);
}

/** §3: phone / URL binding hash — SHA-256 hex of the trimmed raw value. */
export function valueHash(raw: string): string {
  return sha256Hex(pyStrip(String(raw)));
}

/** Binding hash for a field type: `email` uses §2, everything else §3. */
export function fieldHash(type: string, raw: string): string | null {
  return type === 'email' ? emailHash(raw) : valueHash(raw);
}

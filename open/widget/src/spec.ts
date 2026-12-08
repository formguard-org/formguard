// FormGuard protocol v1 §2 (email canonicalisation + hash) and §3 (value hash).
// Reference: open/spec/gen_vectors.py — every vector in open/spec/vectors.json must pass.
import { toAsciiDomain } from './idna';

// Python's str.strip() whitespace set (str.isspace), which the reference uses. It differs
// from JS String.prototype.trim(): it includes U+001C–U+001F and U+0085, and excludes U+FEFF.
const WS = '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const TRIM = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g');

export function pyTrim(s: string): string {
  return s.replace(TRIM, '');
}

export interface Canonical {
  /** ASCII domain as sent to the API (§2 step 3, before the gmail rewrite). */
  domain: string;
  canonical: string;
  /** Lower-cased NFC local part before +tag / dot removal. */
  local: string;
}

/** §2 steps 1–7. Returns null when the address is not hashable. */
export function canonicalEmail(raw: string): Canonical | null {
  const s = pyTrim(raw);
  const at = s.lastIndexOf('@');
  if (at <= 0 || at === s.length - 1) return null;
  let domain = s.slice(at + 1).toLowerCase();
  if (domain.endsWith('.')) domain = domain.slice(0, -1);
  if (domain === '' || domain.endsWith('.')) return null;
  const ascii = toAsciiDomain(domain);
  if (ascii === null) return null;
  const lower = s.slice(0, at).normalize('NFC').toLowerCase();
  let local = lower;
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  let canonDomain = ascii;
  if (ascii === 'gmail.com' || ascii === 'googlemail.com') {
    // The reference keeps the local part when removing dots would leave it empty.
    local = local.replace(/\./g, '') || local;
    canonDomain = 'gmail.com';
  }
  return { domain: ascii, canonical: local + '@' + canonDomain, local: lower };
}

const HEX = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/**
 * Where the small synchronous SHA-256 (src/sha256.ts) comes from when Web Crypto is missing
 * (crypto.subtle exists only in secure contexts): the `sha256` lazy chunk, wired up by create().
 * Plain-HTTP pages are the minority, so the core does not carry it.
 */
let syncSha: (() => Promise<{ sha256HexSync(b: Uint8Array): string }>) | null = null;
export function setShaFallback(f: typeof syncSha): void {
  syncSha = f;
}

/**
 * Lowercase hex SHA-256 of the UTF-8 bytes. Web Crypto where available; a small synchronous
 * implementation otherwise (loaded on first use).
 */
export async function sha256Hex(s: string): Promise<string> {
  const bytes = new TextEncoder().encode(s);
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle) {
    try {
      return HEX(await subtle.digest('SHA-256', bytes));
    } catch {
      /* fall through */
    }
  }
  return (await syncSha!()).sha256HexSync(bytes); // no fallback wired up: throws (no hash, nothing sent)
}

/** §2 step 8. */
export async function emailHash(raw: string): Promise<string | null> {
  const c = canonicalEmail(raw);
  return c ? sha256Hex(c.canonical) : null;
}

/** §3. */
export function valueHash(raw: string): Promise<string> {
  return sha256Hex(pyTrim(raw));
}

/** §1/§4: a phone or URL value containing `@` (email-like, URL userinfo) is never sent. */
export function sendableValue(raw: string): boolean {
  return !raw.includes('@');
}

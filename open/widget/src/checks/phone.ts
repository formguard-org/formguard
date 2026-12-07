// Phone checks. The core does a cheap character/length check; the per-country check runs in
// the lazy "phone" chunk (libphonenumber-js, min metadata) once it has loaded.
import { pyTrim } from '../spec';

export interface PhoneResult {
  reasons: string[];
  e164?: string;
  region?: string;
}

/** Core pre-check that needs no metadata. */
export function checkPhoneBasic(raw: string): PhoneResult {
  const s = pyTrim(raw);
  if (!s) return { reasons: [] };
  // Digits (any script), separators, a leading +, and an extension marker.
  if (!/^[+＋]?[\p{Nd}\s().\-/–]+(?:\s*(?:ext\.?|x|#|toestel|durchwahl|poste)\s*\p{Nd}{1,6})?$/iu.test(s)) {
    return { reasons: ['unparseable'] };
  }
  // Shortest valid numbers in libphonenumber metadata: 4 national digits (NU 7012), 6 after
  // "+" or "00" (+43 1110). Same limits as the server SDKs (PHONE_MIN_DIGITS[_INTL]).
  const all = s.match(/\p{Nd}/gu) || [];
  const plus = /^[+＋]/.test(s);
  const dz = !plus && all[0] === '0' && all[1] === '0';
  const digits = all.length - (dz ? 2 : 0);
  if (digits < (plus || dz ? 6 : 4)) return { reasons: ['too_short'] };
  if (digits > 17) return { reasons: ['too_long'] };
  return { reasons: [] };
}

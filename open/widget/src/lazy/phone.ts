// Lazy chunk: per-country phone validation with libphonenumber-js "min" metadata.
// "min" checks the national number length and leading digits per country (no number-type
// detection). The API runs full metadata and is authoritative; see README "Phone".
import { parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from 'libphonenumber-js/min';
import type { PhoneResult } from '../checks/phone';

const LENGTH_REASON: Record<string, string> = {
  TOO_SHORT: 'too_short',
  TOO_LONG: 'too_long',
  INVALID_LENGTH: 'invalid_for_region',
  INVALID_COUNTRY: 'unparseable',
  NOT_A_NUMBER: 'unparseable',
};

export function checkPhone(raw: string, country: string | null, allowed: string[]): PhoneResult {
  const value = raw.trim();
  const international = /^(?:\+|＋|00)/.test(value);
  const def = (country || undefined) as CountryCode | undefined;
  if (!international && !def) {
    // National format without a known country: nothing reliable to say locally.
    return { reasons: [] };
  }
  const normalised = value.replace(/^00/, '+');
  const lenErr = validatePhoneNumberLength(normalised, def);
  if (lenErr) return { reasons: [LENGTH_REASON[lenErr] || 'unparseable'] };
  const pn = parsePhoneNumberFromString(normalised, def);
  if (!pn) return { reasons: ['unparseable'] };
  const reasons: string[] = [];
  if (!pn.isValid()) reasons.push('invalid_for_region');
  if (allowed.length && (!pn.country || !allowed.includes(pn.country))) reasons.push('country_not_allowed');
  return { reasons, e164: pn.number, region: pn.country };
}

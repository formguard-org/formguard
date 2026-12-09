// Turns the API's answer for one field into a status and a blocking decision. Every reason and
// suggestion comes from the API (open/spec/README.md §7), except value syntax (§2.1), which the
// browser decides itself (lazy/syntax.ts localVerdict).
import type { ApiResult } from './api';
import type { Config, FieldType, Verdict } from './types';
import { PRIORITY } from './generated/messages';

/**
 * The site rule for a `risky` reason (open/spec/README.md §5, the one blocking table): a risky
 * field blocks only when one of its reasons has its rule on. `free_provider` is information and
 * never blocks; a risky reason not in the table (added later) blocks only with `blockRisky`.
 */
function riskyRule(type: FieldType, reason: string, cfg: Config): boolean {
  const r = cfg.rules;
  if (reason === 'free_provider' || reason === 'typo_confirmed') return false;
  if (reason === 'disposable' && !r.email.blockDisposable) return false;
  const rule = (type === 'email'
    ? { typo_suspected: r.email.blockTypo, parked_domain: r.email.blockParked }
    : type === 'phone'
      ? { premium_rate: r.phone.blockPremiumRate, voip: r.phone.blockVoip }
      : { unreachable: r.url.blockUnreachable, parked_domain: r.url.blockParked }) as Record<string, boolean | undefined>;
  return reason in rule ? !!rule[reason] : !!r.blockRisky;
}

// Which blocking reason the visitor message is for: the shared order of open/spec/messages.json
// (also used by the WordPress plugin and the SDKs). A typo suggestion comes first -- it carries
// the one-click fix (gmial.com is also disposable and has no MX) -- but only when there is one.
export function primaryReason(reasons: string[], hasSuggestion = true): string {
  const rank = (r: string): number => {
    const i = PRIORITY.indexOf(r);
    return r === 'typo_suspected' && !hasSuggestion ? 999 : i < 0 ? 99 : i;
  };
  return reasons.reduce((best, r) => (rank(r) < rank(best) ? r : best), reasons[0]);
}

/**
 * The reasons a field blocks for (empty: it does not block), decided by the API's `status`
 * (spec §5 blocking table): `invalid` always blocks — for all its reasons except the
 * informational `free_provider` / `typo_confirmed` (the message is picked from them); the
 * optional site rules (spec §5) let `disposable` pass and make `free_provider` block; `risky` blocks for the
 * reasons whose site rule is on; `valid` and `unknown` never block. The widget keeps no list of
 * its own saying which reasons are "hard": e.g. URL `domain_not_found` blocks because the API
 * says `invalid`, a typo because the API says `risky` and `blockTypo` is on.
 */
export function blockingReasons(v: Verdict, type: FieldType, cfg: Config): string[] {
  const e = cfg.rules.email;
  let out: string[] = [];
  if (v.status === 'invalid') {
    out = v.reasons.filter((r) => r !== 'free_provider' && r !== 'typo_confirmed' && (r !== 'disposable' || e.blockDisposable));
    // `invalid` with no blocking reason left: the generic message -- unless the only one was
    // `disposable` and the site accepts disposable addresses.
    if (!out.length && (e.blockDisposable || !v.reasons.includes('disposable'))) out = ['invalid'];
  } else if (v.status === 'risky') out = v.reasons.filter((r) => riskyRule(type, r, cfg));
  // Optional site rule "business addresses only": a free provider blocks unless the API could
  // not complete the check (`unknown` never blocks).
  if (type === 'email' && e.blockFree && v.status !== 'unknown' && v.reasons.includes('free_provider')) out.push('free_provider');
  return out;
}

/**
 * Verdict from the API result for a field. `allowedCountries` is applied to the region the API
 * found for a phone number (details.region): a site rule on API data, not a check of our own
 * (the API also reports `country_not_allowed` itself, as it receives the list, spec §4).
 */
export function makeVerdict(type: FieldType, api: ApiResult, cfg: Config): Verdict {
  const reasons = Array.isArray(api.reasons) ? api.reasons.slice() : [];
  const details = api.details || {};
  const allowed = cfg.rules.phone.allowedCountries;
  const region = typeof details.region === 'string' ? details.region.toUpperCase() : '';
  if (type === 'phone' && allowed.length && region && !allowed.includes(region) && !reasons.includes('country_not_allowed')) {
    reasons.push('country_not_allowed');
  }
  const suggestion = reasons.includes('typo_suspected') && api.suggestion ? api.suggestion : null;
  const status = reasons.includes('country_not_allowed') ? 'invalid' : api.status;
  const v: Verdict = { status, reasons, suggestion, source: 'api', blocking: false, details };
  v.blocking = cfg.mode === 'active' && blockingReasons(v, type, cfg).length > 0;
  return v;
}

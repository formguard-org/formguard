// Turns reason codes (local and/or API) into a status and a blocking decision.
import type { ApiResult } from './api';
import type { Config, FieldType, Status, Verdict } from './types';
import { PRIORITY } from './generated/messages';

// Reasons that always make a field invalid.
const HARD: Record<FieldType, string[]> = {
  email: ['syntax', 'domain_not_found', 'no_mx', 'null_mx'],
  phone: ['unparseable', 'invalid_for_region', 'too_short', 'too_long', 'country_not_allowed'],
  url: ['syntax', 'unsupported_scheme', 'private_address'],
  name: [],
};

/** Reasons whose blocking is decided by a site rule; returns the rule value or undefined. */
function ruleFor(type: FieldType, reason: string, cfg: Config): boolean | undefined {
  const r = cfg.rules;
  switch (type) {
    case 'email':
      return ({
        disposable: r.email.blockDisposable, role_account: r.email.blockRole, free_provider: r.email.blockFree,
        gibberish: r.email.blockGibberish, typo_suspected: r.email.blockTypo,
      } as Record<string, boolean>)[reason];
    case 'phone':
      return reason === 'voip' ? r.phone.blockVoip : undefined;
    case 'url':
      return reason === 'unreachable' || reason === 'domain_not_found' ? r.url.blockUnreachable || undefined : undefined;
    case 'name':
      return ({
        contains_url: r.name.blockUrl, profanity: r.name.blockProfanity, gibberish: r.name.blockGibberish,
        too_short: r.name.blockTooShort,
      } as Record<string, boolean>)[reason];
  }
}

// Local phone reasons that come from libphonenumber-js metadata; the API's metadata wins.
const API_OVERRIDES_PHONE = ['invalid_for_region', 'too_short', 'too_long'];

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

/** Reasons that block under the rules (in active mode). */
export function blockingReasons(v: Verdict, type: FieldType, cfg: Config, apiStatus?: Status): string[] {
  return v.reasons.filter((r) => {
    if (HARD[type].includes(r)) return true;
    // A disposable hit from the local probabilistic set only blocks once the API confirms it.
    if (r === 'disposable' && v.source !== 'api') return false;
    const rule = ruleFor(type, r, cfg);
    if (rule !== undefined) return rule;
    return apiStatus === 'invalid';
  });
}

/**
 * Build a verdict from local reasons and an optional API result for the same value.
 * The API is authoritative for what it checks (it has the fresh disposable list), so a local
 * "disposable" hit is dropped when the API answered without it. Likewise a local phone length /
 * region verdict from libphonenumber-js metadata is dropped when the API (phonenumbers, full
 * metadata) checked the number and answered without it: the two metadata releases can differ.
 */
export function makeVerdict(
  type: FieldType,
  local: string[],
  suggestion: string | null,
  api: ApiResult | null,
  cfg: Config,
  details?: Record<string, unknown>,
): Verdict {
  let reasons = local.slice();
  let source: Verdict['source'] = 'local';
  let apiStatus: Status | undefined;
  if (api) {
    source = 'api';
    apiStatus = api.status;
    const checked = api.status !== 'unknown';
    reasons = reasons.filter((r) => !(r === 'disposable' || (checked && type === 'phone' && API_OVERRIDES_PHONE.includes(r)))
      || api.reasons.includes(r));
    for (const r of api.reasons) if (!reasons.includes(r)) reasons.push(r);
    if (api.suggestion) suggestion = api.suggestion;
    details = { ...details, ...api.details };
  }
  if (!reasons.includes('typo_suspected')) suggestion = null;
  const v: Verdict = { status: 'valid', reasons, suggestion, source, blocking: false, details };
  const blocking = blockingReasons(v, type, cfg, apiStatus);
  v.blocking = cfg.mode === 'active' && blocking.length > 0;
  v.status = blocking.length || apiStatus === 'invalid' ? 'invalid'
    : reasons.length || apiStatus === 'risky' ? 'risky'
      : apiStatus === 'unknown' ? 'unknown' : 'valid';
  return v;
}

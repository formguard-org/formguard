// High-level server-side decision for one form submission: local checks + verdict token
// (protocol v1 §6) + site rules (Policy) + fail_mode.
//
// Per-field logic ported from open/wordpress/formguard/includes/Engine.php check_field() and
// verify() (without the WordPress-only allow/block lists and monitor mode).
import { checkEmail, checkPhone, checkUrl, CheckResult } from './checks.js';
import { pyStrip } from './email.js';
import { KeyStore } from './keystore.js';
import { Lists } from './lists.js';
import { messageFor, orderReasons } from './messages.js';
import { Policy, type PolicyRules } from './policy.js';
import { KeySet, Verifier, VerifyResult, type Binding, type SubmittedField, type TokenReason } from './token.js';

export type FailMode = 'open' | 'closed';

export interface VerifyOptions {
  /**
   * Public keys: a KeyStore (fetches {api}/v1/keys.json, caches 24 h, refetches once on an
   * unknown kid), a KeySet, or a keys.json document (string or object). Default: a shared
   * KeyStore for `apiBase`.
   */
  keys?: KeyStore | KeySet | string | Record<string, unknown>;
  /** Used for the default KeyStore. */
  apiBase?: string;
  /** No usable token for a field: `open` (default) = local checks decide; `closed` = block it. */
  failMode?: FailMode;
  /** Site rules (Policy); camelCase or snake_case names. */
  rules?: PolicyRules | Record<string, unknown>;
  /** ISO alpha-2 codes for the coarse local phone rule; empty = all. */
  allowedCountries?: string[];
  /** Lists for local checks (default: bundled). */
  lists?: Lists;
  /** Visitor message overrides by key (see MESSAGES). */
  messages?: Record<string, string>;
  /** Language of the visitor message: en (default), nl, de, fr, es; `nl-BE` style codes work. */
  lang?: string;
  skewSeconds?: number;
  /** Unix seconds (tests). */
  clock?: () => number;
}

export interface FieldOutcome {
  name: string;
  type: string;
  /** False when the field blocks the submission. */
  accepted: boolean;
  /** Blocking reasons in message order (open/spec/messages.json; typo first). Empty when accepted. */
  blocking: string[];
  /** valid | invalid | risky | unknown — the API status when bound, else the local one. */
  status: string;
  /** All reasons (local + API). */
  reasons: string[];
  /** Corrected full value for typo_suspected (e.g. john@gmail.com). */
  suggestion: string | null;
  /** Where the verdict came from. */
  source: 'local' | 'api' | 'empty';
  /** Token binding for this field, null when there was no usable token. */
  binding: Binding | null;
  /** Visitor message for blocking[0], null when accepted. */
  message: string | null;
}

export interface Decision {
  accepted: boolean;
  /** One entry per blocking reason. */
  reasons: { field: string; reason: string }[];
  fields: FieldOutcome[];
  /** By name. */
  field(name: string): FieldOutcome | undefined;
  token: { present: boolean; valid: boolean; reason: TokenReason | 'absent' };
}

const stores = new Map<string, KeyStore>();

function storeFor(opts: VerifyOptions): KeyStore {
  const k = opts.keys;
  if (k instanceof KeyStore) return k;
  if (k !== undefined) return KeyStore.fixed(k);
  const base = opts.apiBase ?? '';
  let s = stores.get(base);
  if (!s) {
    s = new KeyStore(base ? { apiBase: base } : {});
    stores.set(base, s);
  }
  return s;
}

/** Run the local check for a field type. */
export function localCheck(type: string, value: string, opts: VerifyOptions = {}): CheckResult {
  switch (type) {
    case 'email':
      return checkEmail(value, opts.lists ?? Lists.bundled());
    case 'phone':
      return checkPhone(value, opts.allowedCountries ?? []);
    case 'url':
      return checkUrl(value);
  }
  return new CheckResult(type);
}

/**
 * Verify a submission: `token` is the `formguard_token` form value ('' or null when absent),
 * `fields` the protected fields as submitted, `siteKey` your public site key.
 * Never throws for bad input or an unreachable API.
 */
export async function verify(token: string | null | undefined, fields: SubmittedField[], siteKey: string,
  opts: VerifyOptions = {}): Promise<Decision> {
  let result: VerifyResult | null = null;
  const tok = typeof token === 'string' ? token.trim() : '';
  if (tok !== '' && siteKey && fields.length) {
    const store = storeFor(opts);
    const vopts = { skewSeconds: opts.skewSeconds, clock: opts.clock };
    // The Policy decides on statuses, not the verifier.
    const all = ['valid', 'invalid', 'risky', 'unknown'];
    result = new Verifier(await store.keySet(), siteKey, vopts).verify(tok, fields, all);
    if (result.reason === 'unknown_kid') {
      const fresh = await store.refresh();
      if (fresh) result = new Verifier(fresh, siteKey, vopts).verify(tok, fields, all);
    }
  }
  return decide(fields, result, { ...opts, failMode: siteKey ? opts.failMode : 'open' }, tok !== '');
}

/** Synchronous variant with a known KeySet (no fetching). */
export function verifySync(token: string | null | undefined, fields: SubmittedField[], siteKey: string,
  keys: KeySet, opts: Omit<VerifyOptions, 'keys'> = {}): Decision {
  const tok = typeof token === 'string' ? token.trim() : '';
  const result = tok !== '' && siteKey
    ? new Verifier(keys, siteKey, { skewSeconds: opts.skewSeconds, clock: opts.clock })
      .verify(tok, fields, ['valid', 'invalid', 'risky', 'unknown'])
    : null;
  return decide(fields, result, { ...opts, failMode: siteKey ? opts.failMode : 'open' }, tok !== '');
}

/** Local checks only (no token, no API): what `verify` does with fail_mode `open` and no token. */
export function checkFields(fields: SubmittedField[], opts: Omit<VerifyOptions, 'keys' | 'failMode'> = {}): Decision {
  return decide(fields, null, { ...opts, failMode: 'open' }, false);
}

function decide(fields: SubmittedField[], result: VerifyResult | null, opts: VerifyOptions, present: boolean): Decision {
  const policy = new Policy(opts.rules ?? {});
  const outcomes = fields.map((f) => decideField(f, result, policy, opts));
  const reasons = outcomes.flatMap((o) => o.blocking.map((reason) => ({ field: o.name, reason })));
  const byName = new Map(outcomes.map((o) => [o.name, o]));
  return {
    accepted: outcomes.every((o) => o.accepted),
    reasons,
    fields: outcomes,
    field: (name: string) => byName.get(name),
    token: {
      present,
      valid: result !== null && result.tokenValid(),
      reason: result === null ? 'absent' : result.reason,
    },
  };
}

function decideField(f: SubmittedField, result: VerifyResult | null, policy: Policy, opts: VerifyOptions): FieldOutcome {
  const name = String(f.name);
  const type = String(f.type);
  const value = pyStrip(String(f.value ?? ''));
  const o: FieldOutcome = {
    name, type, accepted: true, blocking: [], status: 'valid', reasons: [], suggestion: null,
    source: 'empty', binding: null, message: null,
  };
  if (value === '') return o; // Required-ness is the form's job.

  const local = localCheck(type, value, opts);
  o.source = 'local';
  o.status = local.status;
  o.reasons = [...local.reasons];
  let blocking = policy.blocking(type, local.reasons, null, local.details);
  let suggestion = local.suggestion;

  const fv = result ? result.field(name) : null;
  o.binding = fv ? fv.binding : null;
  if (result && result.tokenValid() && fv && fv.binding === 'bound') {
    o.source = 'api';
    o.status = fv.status ?? 'unknown';
    o.reasons = [...new Set([...o.reasons, ...fv.reasons])];
    blocking = [...new Set([...blocking, ...policy.blocking(type, fv.reasons, fv.status)])];
  } else if (opts.failMode === 'closed' && !blocking.length && !(fv && fv.binding === 'unhashable')) {
    // Fail closed: no usable verdict for this field. The visitor can resubmit once the
    // browser script has checked the field.
    blocking = ['unverified'];
    o.reasons.push('unverified');
    o.status = 'unknown';
  }

  // Message order shared by every client (open/spec/messages.json): a typo with a suggestion
  // first, because its message carries the fix.
  blocking = orderReasons(blocking, !!suggestion);
  if (suggestion && type === 'email') {
    const at = value.lastIndexOf('@');
    suggestion = value.slice(0, at < 0 ? 0 : at) + '@' + suggestion;
  }
  o.suggestion = suggestion;
  o.blocking = blocking;
  o.accepted = blocking.length === 0;
  if (!o.accepted) {
    o.message = messageFor(type, blocking[0], blocking[0] === 'typo_suspected' ? suggestion : null, opts.messages, opts.lang);
  }
  return o;
}

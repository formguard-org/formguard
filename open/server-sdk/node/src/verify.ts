// High-level decision for one form submission from the verdict token (spec §6, token v2,
// open/spec/README.md §6 and §7). The SDK's one check of its own is value syntax (§2.1,
// syntax.ts), first, for every non-empty field, in every failMode. Every other verdict comes from
// the API via the token; site rules (Policy) and failMode decide what blocks.
//
// Ported from open/server-sdk/python/src/formguard_verify/verify.py (verify(), verify_form(),
// _decide()); same API shape as the PHP SDK (open/server-sdk/php/src/FormGuard.php).
import { emailHash, pyStrip } from './email.js';
import { KeyStore } from './keystore.js';
import { messageFor, orderReasons } from './messages.js';
import { Policy, type PolicyRules } from './policy.js';
import { normalizeSite } from './site.js';
import { SYNTAX_TYPES, fallbackError, syntaxError, type SyntaxType } from './syntax.js';
import { KeySet, Verifier, VerifyResult, type Binding, type SubmittedField, type TokenReason } from './token.js';

export type FailMode = 'open' | 'closed';
export const TOKEN_FIELD = 'formguard_token';
const TYPES: readonly string[] = SYNTAX_TYPES;

export interface VerifyOptions {
  /** Your site key, only if you use one (the token's `sk` must then equal it). */
  siteKey?: string | null;
  /**
   * Public keys: a KeyStore (fetches {api}/v1/keys.json, caches 24 h, refetches once on an
   * unknown kid), a KeySet, or a keys.json document (string or object). Default: a shared
   * KeyStore for `apiBase`.
   */
  keys?: KeyStore | KeySet | string | Record<string, unknown>;
  /** Used for the default KeyStore. */
  apiBase?: string;
  /** A field without a usable verdict: `open` (default) = it passes; `closed` = it blocks. */
  failMode?: FailMode;
  /** Site rules (Policy) applied to the API's reasons; camelCase or snake_case names. */
  rules?: PolicyRules | Record<string, unknown>;
  /** Visitor message overrides by key (see MESSAGES). */
  messages?: Record<string, string>;
  /** Language of the visitor messages (`nl-BE` style codes work; default en). */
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
  /** Blocking reasons in message order (open/spec/messages.json). Empty when accepted. */
  blocking: string[];
  /** valid | invalid | risky | unknown — the API status from the token (unknown without one); invalid when the value fails §2.1. */
  status: string;
  /** The API's reason codes for this field, or the §2.1 reason (source `local`). */
  reasons: string[];
  /**
   * api: verdict from the token · local: the value fails §2.1 syntax (checked here, whatever the
   * token says) · none: no usable verdict · empty: nothing submitted.
   */
  source: 'api' | 'local' | 'none' | 'empty';
  /** Token binding for this field, null when there was no usable token. */
  binding: Binding | null;
  /** Visitor message for blocking[0], null when accepted. */
  message: string | null;
}

export interface Decision {
  accepted: boolean;
  /** !accepted */
  blocked: boolean;
  /** One entry per blocking reason (field '' = the whole form). */
  reasons: { field: string; reason: string }[];
  fields: FieldOutcome[];
  /** By name. */
  field(name: string): FieldOutcome | undefined;
  /** Field name -> visitor message, for the blocking fields. */
  errors: Record<string, string>;
  /** Form-level visitor message when the form is blocked without a field to show it on (failMode closed, no usable token). */
  message: string | null;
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

const ALL = ['valid', 'invalid', 'risky', 'unknown']; // the Policy decides on statuses, not the verifier

async function verifyToken(tok: string, fields: SubmittedField[], site: string, opts: VerifyOptions): Promise<VerifyResult> {
  const store = storeFor(opts);
  const vopts = { siteKey: opts.siteKey, skewSeconds: opts.skewSeconds, clock: opts.clock };
  let result = new Verifier(await store.keySet(), site, vopts).verify(tok, fields, ALL);
  if (result.reason === 'unknown_kid') {
    const fresh = await store.refresh();
    if (fresh) result = new Verifier(fresh, site, vopts).verify(tok, fields, ALL);
  }
  return result;
}

/**
 * Verify a submission against its verdict token: `token` is the `formguard_token` form value
 * ('' or null when absent), `fields` the protected fields as submitted (type email|phone|url),
 * `site` your domain (`example.com`). Each non-empty field is first checked for §2.1 value syntax
 * (with the fallback phone digit bounds unless the token binds an API answer for it), in every failMode: a
 * failure blocks the field with that reason. Never throws for bad input or an unreachable API.
 */
export async function verify(token: string | null | undefined, fields: SubmittedField[], site: string,
  opts: VerifyOptions = {}): Promise<Decision> {
  const tok = typeof token === 'string' ? token.trim() : '';
  const result = tok !== '' && normalizeSite(site) ? await verifyToken(tok, fields, site, opts) : null;
  return decide(fields, result, opts, tok !== '');
}

/** Synchronous variant with a known KeySet (no fetching). */
export function verifySync(token: string | null | undefined, fields: SubmittedField[], site: string,
  keys: KeySet, opts: Omit<VerifyOptions, 'keys'> = {}): Decision {
  const tok = typeof token === 'string' ? token.trim() : '';
  const result = tok !== '' && normalizeSite(site)
    ? new Verifier(keys, site, { siteKey: opts.siteKey, skewSeconds: opts.skewSeconds, clock: opts.clock }).verify(tok, fields, ALL)
    : null;
  return decide(fields, result, opts, tok !== '');
}

export interface VerifyFormOptions extends VerifyOptions {
  /** Your site's domain, e.g. `example.com` (required). */
  site: string;
  /**
   * Field name -> `email` | `phone` | `url`: the fields that must carry a verdict. PASS THIS.
   * Default: the fields named in the (authentic) token — then a field the browser never sent
   * (script blocked, direct POST, no token) is never examined, not even for §2.1 syntax. List
   * yours so none can be left out and each is bound to your type (spec §6 `type_mismatch`).
   */
  fields?: Record<string, string>;
  /** Default: the `formguard_token` field. */
  token?: string;
  /** The visitor's Accept-Language header, for the message language (or pass `lang`). */
  acceptLanguage?: string | null;
}

/**
 * One call per form submission: `await verifyForm(req.body, { site: 'example.com', fields: { email: 'email' } })`.
 * `form`: the submitted fields (object, FormData or URLSearchParams).
 */
export async function verifyForm(form: unknown, opts: VerifyFormOptions): Promise<Decision> {
  if (!opts || !normalizeSite(opts.site)) throw new TypeError("formguard: verifyForm() needs your site's domain, e.g. { site: 'example.com' }");
  const values = formValues(form);
  const token = (opts.token ?? values.get(TOKEN_FIELD) ?? '').trim();
  let types = opts.fields;
  if (!types) {
    types = {};
    if (token !== '') {
      const r = await verifyToken(token, [], opts.site, opts);
      if (r.tokenValid() && r.payload) {
        for (const e of r.payload.f) {
          const x = e as { n?: unknown; t?: unknown };
          if (typeof x?.n === 'string' && typeof x.t === 'string' && TYPES.includes(x.t) && !(x.n in types)) types[x.n] = x.t;
        }
      }
    }
  }
  const fields: SubmittedField[] = Object.entries(types)
    .filter(([, t]) => TYPES.includes(t))
    .map(([name, type]) => ({ name, type, value: values.get(name) ?? '' }));
  const lang = opts.lang ?? ((opts.acceptLanguage ?? '').split(',')[0].split(';')[0].trim() || 'en');
  return verify(token, fields, opts.site, { ...opts, lang });
}

function formValues(form: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!form || typeof form !== 'object') return out;
  const entries = typeof (form as { entries?: unknown }).entries === 'function' && !Array.isArray(form)
    ? [...(form as { entries(): Iterable<[string, unknown]> }).entries()]
    : Object.entries(form as Record<string, unknown>);
  for (const [k, v] of entries) if (typeof v === 'string' && !out.has(k)) out.set(k, v);
  return out;
}

function decide(fields: SubmittedField[], result: VerifyResult | null, opts: VerifyOptions, present: boolean): Decision {
  const policy = new Policy(opts.rules ?? {});
  const failMode = opts.failMode ?? 'open';
  const outcomes = fields.map((f) => decideField(f, result, policy, failMode, opts));
  const reasons = outcomes.flatMap((o) => o.blocking.map((reason) => ({ field: o.name, reason })));
  const valid = result !== null && result.tokenValid();
  let message: string | null = null;
  if (failMode === 'closed' && !valid && !fields.some((f) => pyStrip(String(f.value ?? '')) !== '')) {
    // Nothing to show a message on, but the form has no usable token: block it as a whole.
    reasons.push({ field: '', reason: 'unverified' });
    message = messageFor('email', 'unverified', null, opts.messages, opts.lang);
  }
  const byName = new Map(outcomes.map((o) => [o.name, o]));
  return {
    accepted: reasons.length === 0,
    blocked: reasons.length > 0,
    reasons,
    fields: outcomes,
    field: (name: string) => byName.get(name),
    errors: Object.fromEntries(outcomes.filter((o) => !o.accepted).map((o) => [o.name, o.message ?? ''])),
    message,
    token: { present, valid, reason: result === null ? 'absent' : result.reason },
  };
}

function decideField(f: SubmittedField, result: VerifyResult | null, policy: Policy, failMode: FailMode,
  opts: VerifyOptions): FieldOutcome {
  const name = String(f.name);
  const type = String(f.type);
  const value = pyStrip(String(f.value ?? ''));
  const o: FieldOutcome = {
    name, type, accepted: true, blocking: [], status: 'unknown', reasons: [], source: 'none', binding: null, message: null,
  };
  if (value === '') return { ...o, source: 'empty', status: 'valid' }; // Required-ness is the form's job.

  const fv = result ? result.field(name) : null;
  o.binding = fv ? fv.binding : null;
  let blocking: string[] = [];
  const tokenValid = !!result && result.tokenValid();
  // Spec §6 step 3, first: value syntax (§2.1) before any token step, in every failMode, whatever
  // the token says. Decided per field: only a value the API answered for (a valid token with a
  // bound entry for it) gets the plain check; every other field (no valid token, a token that
  // does not list it or does not bind its value) also gets the fallback phone digit bounds.
  const answered = tokenValid && !!fv && fv.binding === 'bound';
  const bad = TYPES.includes(type)
    ? (answered ? syntaxError : fallbackError)(type as SyntaxType, value)
    : null;
  // An address that passes §2.1 but cannot be hashed (§2: IDNA fails) was never sent to the API:
  // no verdict (binding `unhashable`), so failMode decides — never `syntax`.
  const unhashable = !bad && type === 'email' && emailHash(value) === null;
  if (bad) {
    o.source = 'local';
    o.status = 'invalid';
    blocking = [bad];
    o.reasons = [bad];
  } else if (!unhashable && tokenValid && fv && fv.binding === 'bound') {
    o.source = 'api';
    o.status = fv.status ?? 'unknown';
    o.reasons = [...fv.reasons];
    blocking = policy.blocking(type, fv.reasons, fv.status);
  } else if (failMode === 'closed') {
    // No usable verdict (also an unhashable address): the visitor can resubmit once the browser
    // script has checked the field.
    blocking = ['unverified'];
    o.reasons = [...blocking];
  }
  o.blocking = orderReasons(blocking, false);
  o.accepted = o.blocking.length === 0;
  if (!o.accepted) o.message = messageFor(type, o.blocking[0], null, opts.messages, opts.lang);
  return o;
}

// Local verification of FormGuard verdict tokens (spec §6, token v2).
//
//   token = base64url(payload_json) "." base64url(ed25519_signature(payload_json))
//
// Ported from open/server-sdk/php/src/Token/Verifier.php (decode(), verify(), bindField()),
// KeySet.php, FieldVerdict.php, VerifyResult.php and Base64Url.php. Same reasons, same order.
//
// Token v2 payload: {"v": 2, "kid", "sd", "sk"?, "iat", "exp", "f": [...]}. A verifier is
// configured with the site's domain (`sd`, already a site domain, must equal normalizeSite() of
// it) and optionally a site key (then `sk` must equal it). Only `v` 2 is accepted. An email entry
// binds both the hash and the checked domain `d` (spec §2 step 3) to the submitted value.
import { createPublicKey, timingSafeEqual, verify as edVerify, type KeyObject } from 'node:crypto';
import { canonicalEmail, pyStrip, sha256Hex, valueHash } from './email.js';
import { normalizeSite } from './site.js';

export const MAX_TOKEN_LENGTH = 16384;

/** Strict decode of unpadded base64url; null on any invalid character. */
export function b64urlDecode(s: string): Buffer | null {
  if (typeof s !== 'string' || s === '' || !/^[A-Za-z0-9_-]+$/.test(s) || s.length % 4 === 1) return null;
  return Buffer.from(s, 'base64url');
}

export function b64urlEncode(b: Uint8Array | string): string {
  return Buffer.from(b as Uint8Array).toString('base64url');
}

/** Public Ed25519 keys by kid, as published at {api}/v1/keys.json. */
export class KeySet {
  private keys = new Map<string, { raw: Buffer; key: KeyObject }>();

  /** @param keys kid => base64url raw 32-byte key */
  constructor(keys: Record<string, string> = {}) {
    for (const [kid, b64] of Object.entries(keys)) this.add(kid, String(b64));
  }

  /**
   * Parse the key document (protocol v1 §6):
   *   {"v": 1, "alg": "Ed25519", "keys": {"<kid>": "<base64url raw 32-byte key>"}}
   * Anything else (other version/algorithm, invalid keys) yields an empty or partial set.
   */
  static fromJson(json: string | Record<string, unknown>): KeySet {
    const set = new KeySet();
    let data: unknown;
    try {
      data = typeof json === 'string' ? JSON.parse(json) : json;
    } catch {
      return set;
    }
    if (!isObject(data) || data.v !== 1 || data.alg !== 'Ed25519' || !isObject(data.keys)) return set;
    for (const [kid, b64] of Object.entries(data.keys)) {
      if (typeof b64 === 'string') set.add(kid, b64);
    }
    return set;
  }

  /** @returns false when the key is not a valid base64url 32-byte key */
  add(kid: string, b64url: string): boolean {
    const raw = b64urlDecode(b64url);
    if (kid === '' || raw === null || raw.length !== 32) return false;
    let key: KeyObject;
    try {
      key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
    } catch {
      return false;
    }
    this.keys.set(kid, { raw, key });
    return true;
  }

  /** Raw 32-byte public key, or null. */
  get(kid: string): Buffer | null {
    return this.keys.get(kid)?.raw ?? null;
  }

  /** @internal */
  keyObject(kid: string): KeyObject | null {
    return this.keys.get(kid)?.key ?? null;
  }

  isEmpty(): boolean {
    return this.keys.size === 0;
  }

  /** kid => base64url (for caching). */
  toObject(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [kid, { raw }] of this.keys) out[kid] = b64urlEncode(raw);
    return out;
  }

  /** The key document, e.g. to cache it. */
  toJSON(): { v: 1; alg: 'Ed25519'; keys: Record<string, string> } {
    return { v: 1, alg: 'Ed25519', keys: this.toObject() };
  }
}

export type Binding = 'bound' | 'missing' | 'type_mismatch' | 'hash_mismatch' | 'domain_mismatch' | 'unhashable' | 'empty';

/** Outcome of binding one submitted field to the token. */
export interface FieldVerdict {
  name: string;
  type: string;
  /**
   * bound: entry found, hash (and for email the checked domain `d`) matches · missing: no entry
   * with this name · type_mismatch: the entry was checked as another type (`t`) than the field
   * you declared · hash_mismatch: value changed after the check · domain_mismatch: email hash
   * matches but the API checked another domain · unhashable: email cannot be hashed (spec §2), a
   * syntax error that always blocks · empty: nothing submitted, nothing to bind
   */
  binding: Binding;
  /** API status from the token (valid|invalid|risky|unknown) when bound. */
  status: string | null;
  /** API reason codes from the token when bound. */
  reasons: string[];
  /** The status is one the caller accepts. */
  statusAccepted: boolean;
  /**
   * Phone only, when bound: the number's country as the API resolved it (token `c`, ISO 3166-1
   * alpha-2), present whenever the API read a valid number; null otherwise and in tokens from an
   * API before 2026-12-08 (spec §6).
   */
  country: string | null;
}

/** True when this field blocks acceptance of the token. */
export function isProblem(fv: FieldVerdict): boolean {
  if (fv.binding === 'missing' || fv.binding === 'type_mismatch' || fv.binding === 'hash_mismatch'
    || fv.binding === 'domain_mismatch' || fv.binding === 'unhashable') return true;
  return fv.binding === 'bound' && !fv.statusAccepted;
}

/** Token-level reasons: the token is unusable, the caller falls back to its fail_mode. */
export const TOKEN_REASONS = [
  'malformed', 'unknown_kid', 'bad_signature', 'bad_version', 'not_yet_valid', 'expired', 'site_mismatch',
  'site_key_mismatch',
] as const;
/** Field-level reasons: token authentic, but a field is not covered or not accepted. */
export const FIELD_REASONS = [
  'field_missing', 'type_mismatch', 'hash_mismatch', 'domain_mismatch', 'unhashable', 'status_rejected',
] as const;

export type TokenReason = (typeof TOKEN_REASONS)[number] | (typeof FIELD_REASONS)[number] | 'ok';

export interface TokenPayload {
  v: number;
  kid: string;
  sd: string;
  sk?: string;
  iat: number;
  exp: number;
  f: unknown[];
  [k: string]: unknown;
}

export class VerifyResult {
  constructor(
    public readonly accepted: boolean,
    public readonly reason: TokenReason,
    /** Decoded payload once the signature was valid. */
    public readonly payload: TokenPayload | null = null,
    /** Per field, by name. */
    public readonly fields: Record<string, FieldVerdict> = {},
  ) {}

  /** The token itself is authentic, current and for this site (fields may still fail). */
  tokenValid(): boolean {
    return this.payload !== null && !(TOKEN_REASONS as readonly string[]).includes(this.reason);
  }

  field(name: string): FieldVerdict | null {
    return Object.prototype.hasOwnProperty.call(this.fields, name) ? this.fields[name] : null;
  }
}

export interface SubmittedField {
  name: string;
  /** email | phone | url */
  type: string;
  /** The value as submitted. */
  value: string;
}

export interface VerifierOptions {
  /** Your site key, only if you use one: then the token's `sk` must equal it. */
  siteKey?: string | null;
  /** Allowed clock skew in seconds (default 60, §6). */
  skewSeconds?: number;
  /** Unix time in seconds (tests). */
  clock?: () => number;
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** `new Verifier(keys, 'example.com')`, or with a site key: `new Verifier(keys, 'example.com', { siteKey })`. */
export class Verifier {
  private readonly skew: number;
  private readonly clock: () => number;
  private readonly site: string;
  private readonly siteKey: string | null;

  constructor(private readonly keys: KeySet, site: string, opts: VerifierOptions = {}) {
    this.site = normalizeSite(site);
    this.siteKey = opts.siteKey || null;
    this.skew = opts.skewSeconds ?? 60;
    this.clock = opts.clock ?? (() => Math.floor(Date.now() / 1000));
  }

  /** Check signature, version, time window, site and site key. Does not look at fields. */
  decode(token: string): VerifyResult {
    if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH || token.split('.').length !== 2) {
      return new VerifyResult(false, 'malformed');
    }
    const [p64, s64] = token.split('.');
    const payloadBytes = b64urlDecode(p64);
    const sig = b64urlDecode(s64);
    if (payloadBytes === null || sig === null || sig.length !== 64) return new VerifyResult(false, 'malformed');
    let payload: unknown;
    try {
      payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes));
    } catch {
      return new VerifyResult(false, 'malformed');
    }
    if (!isObject(payload) || typeof payload.kid !== 'string') return new VerifyResult(false, 'malformed');
    const key = this.keys.keyObject(payload.kid);
    if (key === null) return new VerifyResult(false, 'unknown_kid');
    let ok = false;
    try {
      ok = edVerify(null, payloadBytes, key, sig);
    } catch {
      ok = false;
    }
    if (!ok) return new VerifyResult(false, 'bad_signature');
    // From here on the payload is authentic.
    const p = payload as TokenPayload;
    if (p.v !== 2) return new VerifyResult(false, 'bad_version', p);
    if (!Number.isInteger(p.iat) || !Number.isInteger(p.exp)) return new VerifyResult(false, 'malformed', p);
    const now = Math.floor(this.clock());
    if (p.iat > now + this.skew) return new VerifyResult(false, 'not_yet_valid', p);
    if (now >= p.exp + this.skew) return new VerifyResult(false, 'expired', p);
    if (!this.site || typeof p.sd !== 'string' || !safeEqual(this.site, p.sd)) {
      return new VerifyResult(false, 'site_mismatch', p);
    }
    if (this.siteKey !== null && (typeof p.sk !== 'string' || !safeEqual(this.siteKey, p.sk))) {
      return new VerifyResult(false, 'site_key_mismatch', p);
    }
    if (!Array.isArray(p.f)) return new VerifyResult(false, 'malformed', p);
    return new VerifyResult(true, 'ok', p);
  }

  /**
   * Full §6 verification.
   *
   * @param fields the protected fields of the submission (type email|phone|url, value as submitted)
   * @param acceptStatuses API statuses the site accepts (`unknown` never blocks per §5, so it
   *        is always accepted)
   */
  verify(token: string, fields: SubmittedField[], acceptStatuses: string[] = ['valid', 'unknown']): VerifyResult {
    const base = this.decode(token);
    if (!base.accepted || base.payload === null) return base;
    const accept = new Set(acceptStatuses);
    accept.add('unknown');
    const entries = base.payload.f;
    const verdicts: Record<string, FieldVerdict> = {};
    let reason: TokenReason = 'ok';
    for (const field of fields) {
      const name = String(field.name);
      const fv = bindField(entries, name, String(field.type), String(field.value ?? ''), accept);
      verdicts[name] = fv;
      if (reason === 'ok' && isProblem(fv)) {
        reason = FIELD_REASON[fv.binding as keyof typeof FIELD_REASON];
      }
    }
    return new VerifyResult(reason === 'ok', reason, base.payload, verdicts);
  }
}

const FIELD_REASON = {
  bound: 'status_rejected', missing: 'field_missing', type_mismatch: 'type_mismatch', hash_mismatch: 'hash_mismatch',
  domain_mismatch: 'domain_mismatch', unhashable: 'unhashable',
} as const;

function verdict(name: string, type: string, binding: Binding): FieldVerdict {
  return { name, type, binding, status: null, reasons: [], statusAccepted: true, country: null };
}

function bindField(entries: unknown[], name: string, type: string, value: string, accept: Set<string>): FieldVerdict {
  if (pyStrip(value) === '') return verdict(name, type, 'empty');
  let hash: string;
  let domain: string | null = null;
  if (type === 'email') {
    const c = canonicalEmail(value);
    if (c === null) {
      // Not hashable (spec §2): never sent to the API, a syntax error in every mode.
      return { ...verdict(name, type, 'unhashable'), reasons: ['syntax'], statusAccepted: false };
    }
    hash = sha256Hex(c.canonical);
    domain = c.domain;
  } else {
    hash = valueHash(value);
  }
  let sameName = false;
  let sameType = false;
  let sameHash = false;
  for (const e of entries) {
    if (!isObject(e) || e.n !== name) continue;
    sameName = true;
    // The type the API checked (`t`) must be the type the site declared for this field (spec
    // §6): a verdict for an email does not cover a phone or URL field, whatever its hash.
    if (e.t !== type) continue;
    sameType = true;
    if (typeof e.h !== 'string' || !safeEqual(e.h.toLowerCase(), hash)) continue;
    // The token binds the domain the API checked (`d`, spec §2 step 3): googlemail.com and
    // gmail.com addresses share a hash but are different domains.
    if (domain !== null && (typeof e.d !== 'string' || !safeEqual(e.d.toLowerCase(), domain))) {
      sameHash = true;
      continue;
    }
    const fv = verdict(name, type, 'bound');
    fv.status = typeof e.s === 'string' ? e.s : 'unknown';
    fv.reasons = Array.isArray(e.r) ? e.r.filter((x): x is string => typeof x === 'string') : [];
    fv.statusAccepted = accept.has(fv.status);
    if (type === 'phone' && typeof e.c === 'string' && /^[A-Z]{2}$/.test(e.c)) fv.country = e.c;
    return fv;
  }
  return verdict(name, type,
    sameHash ? 'domain_mismatch' : sameType ? 'hash_mismatch' : sameName ? 'type_mismatch' : 'missing');
}

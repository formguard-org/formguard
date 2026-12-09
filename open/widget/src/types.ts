/** Field types FormGuard detects and sends: only what the API verifies. */
export type FieldType = 'email' | 'phone' | 'url';
export type Status = 'valid' | 'invalid' | 'risky' | 'unknown';

/** Verdict for one field: the API's answer, or the browser's own value-syntax check (spec §2.1). */
export interface Verdict {
  status: Status;
  /** Reason codes from spec §5. Never shown to visitors. */
  reasons: string[];
  /** Corrected domain for typo_suspected (e.g. "gmail.com"), else null (spec §5). */
  suggestion: string | null;
  /**
   * 'api', or 'local' when the value fails spec §2.1 (reasons start with `syntax`,
   * `unsupported_scheme`, or, without an API answer, `too_short` / `too_long` for a phone).
   */
  source: 'api' | 'local';
  /** True when this verdict blocks submission under the current rules and mode. */
  blocking: boolean;
  /** True when the value is on the site's allow-list (`allow`): never blocks, no message. */
  allowed?: boolean;
  details?: Record<string, unknown>;
}

// Site rules for `risky` reasons (open/spec/README.md §5, the one blocking table). An API
// `invalid` always blocks and `valid`/`unknown` never do; these switches only decide which
// `risky` reasons block. Defaults are the spec's: typo and premium-rate on, the rest off.
export interface EmailRules {
  /** Block on a suspected typo until the visitor accepts the suggestion or edits (default on). */
  blockTypo: boolean;
  /** Block an address on a parked domain (default off). */
  blockParked: boolean;
  /**
   * Block disposable (throwaway) addresses (default on). Off: a `disposable` reason alone never
   * blocks, other reasons of an `invalid` verdict still do. Script URL `?disposable_email=1`,
   * attribute `data-disposable-email="1"` (open/spec/README.md §5, optional site rules).
   */
  blockDisposable: boolean;
  /**
   * Only accept business addresses: a free provider (`free_provider`, e.g. gmail.com) blocks
   * (default off). Script URL `?business_email=1`, attribute `data-business-email="1"`.
   */
  blockFree: boolean;
}
export interface PhoneRules {
  /**
   * ISO 3166-1 alpha-2 codes (`UK` is read as `GB`; other values are dropped); empty = all
   * allowed. Sent to the API with each phone field as `allowed_countries`: a number written
   * without a country code is tried in every one of them (script URL `?country_code=NL,BE`).
   */
  allowedCountries: string[];
  /**
   * Optional: a fixed country for every phone field that names none itself, sent as the field's
   * explicit `country` — it LOCKS the number to that country, like `data-formguard-country`.
   * Not set by `country_code` (a list never locks to its first entry). Leave empty for a site
   * whose visitors use several countries.
   */
  defaultCountry: string;
  blockVoip: boolean;
  /** Block premium-rate numbers (default on). */
  blockPremiumRate: boolean;
}
export interface UrlRules {
  /** Block when the API could not reach the site (default off). */
  blockUnreachable: boolean;
  /** Block a parked domain (default off). */
  blockParked: boolean;
}
export interface Rules {
  email: EmailRules;
  phone: PhoneRules;
  url: UrlRules;
  /** Block a `risky` reason that has no rule above (one the API adds later). Default off. */
  blockRisky: boolean;
}

export type Messages = Record<string, string>;

export interface ResultDetail {
  field: HTMLInputElement;
  form: HTMLFormElement | null;
  type: FieldType;
  verdict: Verdict;
}
export interface BlockDetail {
  form: HTMLFormElement;
  fields: ResultDetail[];
  /** True in monitor mode: the submit was NOT blocked; this reports what would have been. */
  monitor: boolean;
}

/** Field mapping value for `fields`: a type, or `off` to leave the field alone. */
export type FieldMapping = FieldType | 'off';

export interface Config {
  /** Optional site key (later paid features). Without it the API identifies the site by Origin. */
  siteKey: string;
  /** API base, default https://api.formguard.org. (Empty string: no API calls; tests only.) */
  api: string;
  /**
   * `monitor`: show nothing and never block in the browser. Only the browser's behaviour depends
   * on it; nothing security-relevant does (the site's server verifies the token and applies its
   * own, current mode). A page cached under one mode keeps that behaviour until the cache expires.
   */
  mode: 'active' | 'monitor';
  rules: Rules;
  /** `auto` (default: <html lang>, then navigator.languages, then en) or a language code. */
  lang: string;
  /** Messages override: { en: {...}, nl: {...} } or flat { key: text }. */
  messages: Record<string, Messages> | Messages;
  /** API timeout in ms (spec: 2.5 s). */
  timeout: number;
  /** Send a small set of client signals (time zone, screen, language) in client.fp. */
  signals: boolean;
  /** Base URL for lazy chunks (IIFE build); defaults to the directory of the script. */
  chunkBase: string;
  /** CSS selector -> field type (or `off`). Wins over auto-detection; data-formguard wins over it. */
  fields: Record<string, FieldMapping>;
  /** CSS selector -> `on` | `off` for whole forms. data-formguard on the form wins over it. */
  forms: Record<string, 'on' | 'off'>;
  /**
   * The site's allow-list: an allowed value never blocks and shows no message (it is still
   * sent to the API). `domains`: email domains (A-label, lowercase; subdomains included).
   * `url`: optional same-origin URL asked, only for a field about to block, whether its binding
   * hash (spec §2 email hash, §3 value hash) is allowed: POST `{"hash"}` -> `{"allowed": bool}`.
   * Anything but a 200 with a boolean `allowed` within `timeout` (error, rate limit, a security
   * plugin's 401) is "unknown": the field then shows nothing and does not block in the browser
   * (fail open; the site's server still decides). Unknown answers are not cached.
   * `hashes`: binding hashes listed inline (visible in the page: prefer `url` for personal data).
   */
  allow: { domains: string[]; hashes: string[]; url: string };
  /**
   * Optional same-origin URL: when a submit is stopped in active mode, the script posts
   * `{token, form, fields}` there (fire-and-forget), so the site's own log can show it. The
   * WordPress plugin sets it. Empty (default): no report.
   */
  report: string;
  /** Show the debug view (also `?formguard-debug` in the page URL). */
  debug: boolean;
  on: {
    result?: (d: ResultDetail) => void;
    block?: (d: BlockDetail) => void;
  };
}

export type PartialConfig = Partial<Omit<Config, 'rules' | 'on'>> & {
  rules?: { [K in Exclude<keyof Rules, 'blockRisky'>]?: Partial<Rules[K]> } & { blockRisky?: boolean };
  on?: Config['on'];
};

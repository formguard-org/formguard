export type FieldType = 'email' | 'phone' | 'url' | 'name';
export type Status = 'valid' | 'invalid' | 'risky' | 'unknown';

/** Verdict for one field, local or merged with the API answer. */
export interface Verdict {
  status: Status;
  /** Reason codes from spec §5. Never shown to visitors. */
  reasons: string[];
  /** Corrected domain for typo_suspected (e.g. "gmail.com"), else null (spec §5). */
  suggestion: string | null;
  /** Where the verdict came from. */
  source: 'local' | 'api';
  /** True when this verdict blocks submission under the current rules and mode. */
  blocking: boolean;
  details?: Record<string, unknown>;
}

export interface EmailRules {
  blockDisposable: boolean;
  blockRole: boolean;
  blockFree: boolean;
  blockGibberish: boolean;
  /** Block on a suspected typo until the visitor accepts or edits (default false: suggest only). */
  blockTypo: boolean;
}
export interface PhoneRules {
  /** ISO 3166-1 alpha-2 codes; empty = all allowed. */
  allowedCountries: string[];
  blockVoip: boolean;
}
export interface UrlRules {
  /** Block when the API says the site does not resolve / respond. */
  blockUnreachable: boolean;
}
export interface NameRules {
  blockUrl: boolean;
  blockProfanity: boolean;
  blockGibberish: boolean;
  blockTooShort: boolean;
}
export interface Rules {
  email: EmailRules;
  phone: PhoneRules;
  url: UrlRules;
  name: NameRules;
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

export interface Config {
  siteKey: string;
  /** API base, default https://api.formguard.org. Empty string disables API calls. */
  api: string;
  mode: 'active' | 'monitor';
  rules: Rules;
  /** Language code (en, nl, de, fr, es) or messages override: { en: {...}, nl: {...} } or flat. */
  lang: string;
  messages: Record<string, Messages> | Messages;
  /** API timeout in ms (spec: 2.5 s). */
  timeout: number;
  /** Send a small set of client signals (time zone, screen, language) in client.fp. */
  signals: boolean;
  /** Base URL for lazy chunks (IIFE build); defaults to the directory of the script. */
  chunkBase: string;
  on: {
    result?: (d: ResultDetail) => void;
    block?: (d: BlockDetail) => void;
  };
}

export type PartialConfig = Partial<Omit<Config, 'rules' | 'on'>> & {
  rules?: { [K in keyof Rules]?: Partial<Rules[K]> };
  on?: Config['on'];
};

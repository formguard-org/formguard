import type { Config, PartialConfig } from './types';

export const DEFAULT_API = 'https://api.formguard.org';

export function defaults(): Config {
  return {
    siteKey: '',
    api: DEFAULT_API,
    mode: 'active',
    rules: {
      // open/spec/README.md §5: typo and premium-rate on, every other risky rule off.
      email: { blockTypo: true, blockParked: false, blockDisposable: true, blockFree: false },
      phone: { allowedCountries: [], defaultCountry: '', blockVoip: false, blockPremiumRate: true },
      url: { blockUnreachable: false, blockParked: false },
      blockRisky: false,
    },
    lang: 'auto',
    messages: {},
    timeout: 2500,
    signals: true,
    chunkBase: '',
    fields: {},
    forms: {},
    allow: { domains: [], hashes: [], url: '' },
    report: '',
    debug: false,
    on: {},
  };
}

/** Deep-merge partial configs (later wins) onto the defaults. */
export function mergeConfig(...parts: (PartialConfig | undefined | null)[]): Config {
  const c = defaults();
  for (const p of parts) {
    if (!p || typeof p !== 'object') continue;
    for (const k of Object.keys(p) as (keyof PartialConfig)[]) {
      const v = p[k];
      if (v === undefined) continue;
      if (k === 'rules') {
        const r = v as NonNullable<PartialConfig['rules']>;
        for (const t of Object.keys(r) as (keyof Config['rules'])[]) {
          if (t === 'blockRisky') c.rules.blockRisky = !!r.blockRisky;
          else if (r[t] && typeof r[t] === 'object' && c.rules[t]) Object.assign(c.rules[t], r[t]);
        }
      } else if (k === 'on' || k === 'fields' || k === 'forms') {
        Object.assign(c[k], v); // merged: script-tag mappings and window.formguard mappings combine
      } else {
        (c as unknown as Record<string, unknown>)[k] = v;
      }
    }
  }
  c.mode = c.mode === 'monitor' ? 'monitor' : 'active';
  const al = (c.allow || {}) as Partial<Config['allow']>;
  const low = (x: unknown) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string').map((v: string) => v.toLowerCase().replace(/^[@.]+|\.$/g, '')) : []);
  c.allow = { domains: low(al.domains), hashes: low(al.hashes), url: typeof al.url === 'string' ? al.url : '' };
  c.report = typeof c.report === 'string' ? c.report : '';
  const ph = c.rules.phone;
  ph.allowedCountries = codes(ph.allowedCountries || []);
  ph.defaultCountry = codes([ph.defaultCountry])[0] || '';
  return c;
}

const on = (v: string | null) => v !== null && !/^(0|false|no|off)$/i.test(v);
/** A country code the browser knows as a region (Intl.DisplayNames; without it every code). */
const known = (c: string) => {
  try {
    return !!new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }).of(c);
  } catch {
    return true;
  }
};
/**
 * `NL, be, UK` (or a list) -> ['NL', 'BE', 'GB']: ISO 3166-1 alpha-2 only, `UK` read
 * as `GB`; alpha-3, names, groupings (EU, UN) and unknown codes are dropped. Empty = no limit.
 */
export const codes = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : String(v).split(/[\s,;]+/))
  .map((x) => String(x).trim().toUpperCase().replace(/^UK$/, 'GB'))
  .filter((x) => /^[A-Z]{2}$/.test(x) && !/^(E[UZ]|UN|ZZ|Q|X[^K])/.test(x) && known(x)))];

/**
 * The three simple site settings, from the script URL's query (`formguard.min.js?country_code=NL,BE
 * &business_email=1&disposable_email=1`) or the same names as data- attributes on the tag
 * (`data-country-code`, `data-business-email`, `data-disposable-email`). The URL wins over every
 * other source. `country_code`: phone numbers from these countries only (sent as the field's
 * `allowed_countries`, never as its `country`: the API tries every one of them, so the list never locks to its first entry); a
 * value with no valid code changes nothing (other settings stay as they are). `business_email=1`: free-provider
 * addresses block. `disposable_email=1`: disposable addresses are accepted.
 */
export function simpleSettings(get: (name: string) => string | null): PartialConfig {
  const out: PartialConfig = {};
  const email: Partial<Config['rules']['email']> = {};
  const b = get('business_email');
  const d = get('disposable_email');
  const cc = get('country_code');
  if (b !== null) email.blockFree = on(b);
  if (d !== null) email.blockDisposable = !on(d);
  out.rules = { email };
  const list = codes(cc || '');
  if (list.length) out.rules.phone = { allowedCountries: list };
  return out;
}

/** simpleSettings() from a script URL's query string ({} for no URL or no query). */
export function configFromUrl(src: string | null | undefined): PartialConfig {
  let q: URLSearchParams;
  if (!src) return {}; // never the page's own address
  try {
    q = new URL(src, location.href).searchParams;
  } catch {
    return {};
  }
  return simpleSettings((n) => q.get(n));
}

/** Config from data- attributes on the <script> tag or a form. */
export function configFromAttributes(el: Element | null): PartialConfig {
  if (!el) return {};
  const a = (n: string) => el.getAttribute(n);
  const out: PartialConfig = {};
  if (a('data-site-key') !== null) out.siteKey = a('data-site-key') as string;
  if (a('data-api') !== null) out.api = a('data-api') as string;
  if (a('data-mode') !== null) out.mode = a('data-mode') as Config['mode'];
  if (a('data-lang') !== null) out.lang = a('data-lang') as string;
  if (a('data-chunk-base') !== null) out.chunkBase = a('data-chunk-base') as string;
  const block = a('data-block');
  if (block !== null) {
    // data-block="typo parked" -> the risky rules (spec §5): each listed word is on, every
    // one not listed off. `disposable` and `free` are accepted and ignored (invalid / information).
    const set = new Set(block.toLowerCase().split(/[\s,]+/));
    const on = (w: string) => set.has(w);
    out.rules = {
      email: { blockTypo: on('typo'), blockParked: on('parked') },
      phone: { blockVoip: on('voip'), blockPremiumRate: on('premium_rate') || on('premium') },
      url: { blockUnreachable: on('unreachable'), blockParked: on('parked') },
      blockRisky: on('risky'),
    };
  }
  const fields = a('data-fields');
  if (fields) out.fields = parseMap(fields) as Config['fields'];
  const forms = a('data-forms');
  if (forms) out.forms = parseMap(forms) as Config['forms'];
  const debug = a('data-debug');
  if (debug !== null) out.debug = !/^(false|0|off)$/i.test(debug);
  const countries = a('data-allowed-countries');
  if (countries) {
    out.rules = { ...out.rules, phone: { ...out.rules?.phone, allowedCountries: countries.split(/[\s,]+/).filter(Boolean) } };
  }
  const simple = simpleSettings((n) => a('data-' + n.replace('_', '-'))).rules!;
  out.rules = { ...out.rules, email: { ...out.rules?.email, ...simple.email }, phone: { ...out.rules?.phone, ...simple.phone } };
  return out;
}

/** `input[name=e]=email; #tel=phone` -> { 'input[name=e]': 'email', '#tel': 'phone' } (last `=` splits). */
export function parseMap(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split(';')) {
    const i = part.lastIndexOf('=');
    const sel = part.slice(0, i).trim();
    if (i > 0 && sel) out[sel] = part.slice(i + 1).trim().toLowerCase();
  }
  return out;
}

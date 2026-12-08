import type { Config, PartialConfig } from './types';

export const DEFAULT_API = 'https://api.formguard.org';

export function defaults(): Config {
  return {
    siteKey: '',
    api: DEFAULT_API,
    mode: 'active',
    rules: {
      // open/spec/README.md §5: typo and premium-rate on, every other risky rule off.
      email: { blockTypo: true, blockParked: false },
      phone: { allowedCountries: [], blockVoip: false, blockPremiumRate: true },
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
  c.rules.phone.allowedCountries = c.rules.phone.allowedCountries.map((x) => x.toUpperCase());
  return c;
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

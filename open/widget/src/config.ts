import type { Config, PartialConfig } from './types';

export const DEFAULT_API = 'https://api.formguard.org';

export function defaults(): Config {
  return {
    siteKey: '',
    api: DEFAULT_API,
    mode: 'active',
    rules: {
      email: { blockDisposable: true, blockRole: false, blockFree: false, blockGibberish: false, blockTypo: false },
      phone: { allowedCountries: [], blockVoip: false },
      url: { blockUnreachable: false },
      name: { blockUrl: true, blockProfanity: false, blockGibberish: false, blockTooShort: false },
    },
    lang: '',
    messages: {},
    timeout: 2500,
    signals: true,
    chunkBase: '',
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
        for (const t of Object.keys(r) as (keyof Config['rules'])[]) Object.assign(c.rules[t], r[t]);
      } else if (k === 'on') {
        Object.assign(c.on, v);
      } else {
        (c as unknown as Record<string, unknown>)[k] = v;
      }
    }
  }
  c.mode = c.mode === 'monitor' ? 'monitor' : 'active';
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
    // data-block="disposable role free" -> email rules
    const set = new Set(block.split(/[\s,]+/));
    out.rules = {
      email: { blockDisposable: set.has('disposable'), blockRole: set.has('role'), blockFree: set.has('free') },
    };
  }
  const countries = a('data-allowed-countries');
  if (countries) out.rules = { ...out.rules, phone: { allowedCountries: countries.split(/[\s,]+/).filter(Boolean) } };
  return out;
}

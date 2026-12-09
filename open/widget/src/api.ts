// Check API client (spec §4/§5). Privacy rule (spec §1): an email field is sent as
// { domain, hash } only; the full address is never put in a request. Phone and URL values
// are sent as typed, except a value containing `@` (an email address or URL userinfo), which is
// not sent at all (spec §1; controller.ts prepare()). Personal names are not detected, so never sent. Message, password
// and payment fields are never read in the first place (detect.ts).
import type { FieldType, Status } from './types';

export interface ApiField {
  name: string;
  type: FieldType;
  domain?: string;
  hash?: string;
  value?: string;
  country?: string;
  /** Raw value of a country field in the same form (phone only; the API maps it). */
  form_country?: string;
  /** The site's allowed phone countries (phone only, spec §4); the API reports country_not_allowed. */
  allowed_countries?: string[];
  /** Email only: the visitor chose "use my address anyway" for exactly this value (spec §5.1). */
  confirmed?: boolean;
}

export interface ApiResult {
  name: string;
  type: string;
  status: Status;
  reasons: string[];
  suggestion: string | null;
  details?: Record<string, unknown>;
}

export interface ApiResponse {
  results: ApiResult[];
  token?: string;
  expires_in?: number;
}

// 0.2.0: sends page `hints` and `form_country`; `country` is only the field's explicit one. The
// API treats `country` from older versions as a guess (spec §4), so keep this at >= 0.2.0.
// 0.3.1: value syntax in the browser (spec §2.1).
// 0.3.0: `confirmed` (use my address anyway), `allowed_countries`, site default country.
export const VERSION = '0.3.1';
export const MAX_FIELDS = 10;

/**
 * The page URL without query string or fragment (they can carry personal data). A path that
 * holds an `@` (e.g. /users/jan@example.com) is dropped too: no request carries an address.
 */
export function pageUrl(): string {
  return fitPage(location.origin, /@|%40/i.test(location.pathname) ? '/' : location.pathname);
}

/** API limit for `page` (the check API's maximum length of `page`). */
export const MAX_PAGE = 2048;

/**
 * Origin + path, the path cut so the whole fits the API's limit (a too-long page address must
 * not make the request a 400 and lose every field's check). A cut never ends inside a %XX escape.
 */
export function fitPage(origin: string, path: string): string {
  const room = MAX_PAGE - origin.length;
  if (room <= 0) return '';
  if (path.length <= room) return origin + path;
  return origin + path.slice(0, room).replace(/%[0-9A-Fa-f]?$/, '');
}

/** A small set of client signals (spec §4 client.fp). No canvas/audio fingerprinting. */
export function signals(): Record<string, unknown> {
  const n = navigator as Navigator & { deviceMemory?: number };
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* ignore */
  }
  return {
    tz,
    lang: n.language,
    langs: (n.languages || []).slice(0, 5),
    sw: screen.width,
    sh: screen.height,
    dpr: devicePixelRatio,
    hc: n.hardwareConcurrency,
    dm: n.deviceMemory,
    tp: n.maxTouchPoints,
  };
}

let refused = '';
/** The last refused check request ("403 origin_not_allowed"), '' if none: for the debug view. */
export const apiRefused = (): string => refused;

/**
 * POST {api}/v1/check with a hard timeout. Resolves null on timeout, network error, non-2xx
 * or a malformed body: callers then fail open (no verdicts, no token).
 */
export async function postCheck(
  api: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<ApiResponse | null> {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      if (ctl) ctl.abort();
      resolve(null);
    }, timeoutMs);
  });
  const req = (async () => {
    try {
      const r = await fetch(api.replace(/\/+$/, '') + '/v1/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctl ? ctl.signal : undefined,
        credentials: 'omit',
        keepalive: false,
        // Never the full page address: its query string can hold personal data (?email=…).
        referrerPolicy: 'origin',
      });
      if (!r.ok) {
        // Kept for the debug view only (a page on localhost gets 403 origin_not_allowed and
        // otherwise stays silent). Visitors still see nothing (fail open).
        refused = r.status + ' ' + (((await r.json().catch(() => 0)) || {}).error || '');
        return null;
      }
      const j = (await r.json()) as ApiResponse;
      return j && Array.isArray(j.results) ? j : null;
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([req, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

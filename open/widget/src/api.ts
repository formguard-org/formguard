// Check API client (spec §4/§5). Privacy rule (spec §1): an email field is sent as
// { domain, hash, flags } only; the full address is never put in a request. Names are never
// sent. Message/password/payment fields are never read in the first place (detect.ts).
import type { FieldType, Status } from './types';

export interface ApiField {
  name: string;
  type: Exclude<FieldType, 'name'>;
  domain?: string;
  hash?: string;
  flags?: Record<string, boolean>;
  value?: string;
  country?: string;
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

export const VERSION = '0.1.0';
export const MAX_FIELDS = 10;

/** The page URL without query string or fragment (they can carry personal data). */
export function pageUrl(): string {
  return location.origin + location.pathname;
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

/**
 * POST {api}/v1/check with a hard timeout. Resolves null on timeout, network error, non-2xx
 * or a malformed body: callers then fail open (local verdicts only, no token).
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
      });
      if (!r.ok) return null;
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

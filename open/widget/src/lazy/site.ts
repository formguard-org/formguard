// Lazy chunk `site`: the requests to the site's own URLs (both set by the WordPress plugin):
// the allow-list question (config `allow.url`), only for a field about to block, and the report
// of a stopped submit (config `report`). Moved out of controller.ts unchanged (size gate).

/**
 * POST `{hash}` to `url`. Resolves true/false for a clear answer, or null when there is none:
 * network error, non-200 (rate limit, a security plugin guarding the REST API), malformed body
 * or timeout.
 */
export function fetchAllowed(url: string, hash: string, timeoutMs: number): Promise<boolean | null> {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      if (ctl) ctl.abort();
      resolve(null);
    }, timeoutMs);
  });
  const req = Promise.resolve()
    .then(() => fetch(url, {
      method: 'POST',
      body: JSON.stringify({ hash }),
      credentials: 'same-origin',
      signal: ctl ? ctl.signal : undefined,
    }))
    .then((r) => (r.status === 200 ? r.json() : null))
    .then((j) => (j && typeof j.allowed === 'boolean' ? (j.allowed as boolean) : null))
    .catch(() => null);
  return Promise.race([req, timeout]).then((ans) => {
    clearTimeout(timer);
    return ans;
  });
}

/** Fire-and-forget POST of a stopped submit's report (Controller.report()); best effort. */
export function sendReport(url: string, body: string): void {
  try {
    if (!(navigator.sendBeacon && navigator.sendBeacon(url, body))) {
      fetch(url, { method: 'POST', body, keepalive: true, credentials: 'same-origin' }).catch(() => undefined);
    }
  } catch {
    /* reporting is best effort */
  }
}

// keys.json fetching and caching (protocol v1 §6: cache 24 h, refetch once on an unknown kid).
//
// Behaviour mirrors open/wordpress/formguard/includes/Keys.php keyset()/fetch(): the cached set
// is used while fresh; a refresh happens when the cache is empty/stale, or on an unknown kid —
// at most once per `refreshIntervalMs` (default 10 min), so a stream of tokens with a bogus kid
// cannot make this server hammer the API. A failed fetch keeps the old keys.
import { KeySet } from './token.js';

export const DEFAULT_API = 'https://api.formguard.org';

/** Optional persistent cache shared between processes (Redis, a file, …). */
export interface KeyCache {
  get(): Promise<string | null | undefined> | string | null | undefined;
  set(json: string, ttlSeconds: number): Promise<void> | void;
}

export interface KeyStoreOptions {
  /** API base URL (default https://api.formguard.org); keys are read from {apiBase}/v1/keys.json. */
  apiBase?: string;
  /** Full keys.json URL (overrides apiBase). */
  url?: string;
  /** Cache lifetime, default 24 h. */
  ttlMs?: number;
  /** Minimum time between two keys.json fetch attempts (unknown kid, stale cache), default 10 min. */
  refreshIntervalMs?: number;
  /** HTTP timeout, default 5 s. */
  timeoutMs?: number;
  /** fetch implementation (default globalThis.fetch, Node ≥ 18). */
  fetch?: typeof globalThis.fetch;
  cache?: KeyCache;
  /** Milliseconds (tests). */
  now?: () => number;
}

export class KeyStore {
  private keys: KeySet | null = null;
  private loadedAt = 0;
  private lastRefresh = -Infinity;
  private inflight: Promise<KeySet | null> | null = null;
  private readonly url: string;
  private readonly ttl: number;
  private readonly interval: number;
  private readonly timeout: number;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly now: () => number;

  constructor(private readonly opts: KeyStoreOptions = {}) {
    this.url = opts.url ?? (opts.apiBase ?? DEFAULT_API).replace(/\/+$/, '') + '/v1/keys.json';
    this.ttl = opts.ttlMs ?? 24 * 3600 * 1000;
    this.interval = opts.refreshIntervalMs ?? 10 * 60 * 1000;
    this.timeout = opts.timeoutMs ?? 5000;
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
    this.now = opts.now ?? Date.now;
  }

  /** A store with fixed keys that never fetches (keys.json document or a KeySet). */
  static fixed(keys: KeySet | string | Record<string, unknown>): KeyStore {
    const s = new KeyStore({ fetch: (async () => { throw new Error('fixed key store'); }) as unknown as typeof fetch });
    s.keys = keys instanceof KeySet ? keys : KeySet.fromJson(keys);
    s.loadedAt = Infinity;
    s.lastRefresh = Infinity;
    return s;
  }

  /** Current keys: memory, then the external cache, then the network. Never throws. */
  async keySet(): Promise<KeySet> {
    if (this.keys && this.now() - this.loadedAt < this.ttl) return this.keys;
    if (this.opts.cache) {
      try {
        const json = await this.opts.cache.get();
        const set = json ? KeySet.fromJson(json) : null;
        if (set && !set.isEmpty()) {
          this.keys = set;
          this.loadedAt = this.now();
          return set;
        }
      } catch {
        /* cache unavailable: fall through */
      }
    }
    return (await this.refresh()) ?? this.keys ?? new KeySet();
  }

  /**
   * Fetch keys.json now (used on an unknown kid and when the cache is stale). Rate-limited to
   * one attempt per refreshIntervalMs, successful or not, so an outage or a stream of bogus
   * kids cannot make every request wait on the API. Returns the new set, or null when nothing
   * was fetched (rate limit or failure).
   */
  async refresh(): Promise<KeySet | null> {
    if (this.inflight) return this.inflight;
    if (this.now() - this.lastRefresh < this.interval) return null;
    this.lastRefresh = this.now();
    this.inflight = this.fetchKeys().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async fetchKeys(): Promise<KeySet | null> {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), this.timeout);
      let body: string;
      try {
        const res = await this.fetchImpl(this.url, { headers: { Accept: 'application/json' }, signal: ctl.signal });
        if (res.status !== 200) return null;
        body = await res.text();
      } finally {
        clearTimeout(t);
      }
      const set = KeySet.fromJson(body);
      if (set.isEmpty()) return null;
      this.keys = set;
      this.loadedAt = this.now();
      if (this.opts.cache) {
        try {
          await this.opts.cache.set(JSON.stringify(set.toJSON()), Math.floor(this.ttl / 1000));
        } catch {
          /* ignore cache errors */
        }
      }
      return set;
    } catch {
      return null;
    }
  }
}

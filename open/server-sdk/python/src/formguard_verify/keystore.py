"""keys.json fetching and caching (protocol v1 §6: cache 24 h, refetch once on an unknown kid).

Behaviour mirrors open/wordpress/formguard/includes/Keys.php keyset()/fetch() and the Node SDK
(open/server-sdk/node/src/keystore.ts): the cached set is used while fresh; keys.json is fetched
when the cache is empty/stale or on an unknown kid — at most one attempt per
``refresh_interval`` (default 10 min), successful or not, so an outage or a stream of tokens
with a bogus kid cannot make every request wait on the API. A failed fetch keeps the old keys.
"""
from __future__ import annotations

import threading
import time
import urllib.request
from typing import Callable, Optional, Protocol

from .token import KeySet

DEFAULT_API = "https://api.formguard.org"


class KeyCache(Protocol):
    """Optional cache shared between processes (Django cache, Redis, a file, ...)."""

    def get(self) -> Optional[str]: ...

    def set(self, json_text: str, ttl_seconds: int) -> None: ...


Fetcher = Callable[[str, float], Optional[str]]
"""(url, timeout) -> response body for HTTP 200, else None."""


def _urllib_fetch(url: str, timeout: float) -> Optional[str]:
    req = urllib.request.Request(url, headers={"Accept": "application/json",
                                               "User-Agent": "formguard-python"})
    with urllib.request.urlopen(req, timeout=timeout) as res:  # noqa: S310 — https URL from config
        if res.status != 200:
            return None
        return res.read(1_000_000).decode("utf-8")


class KeyStore:
    def __init__(self, api_base: str = DEFAULT_API, *, url: Optional[str] = None,
                 ttl: float = 24 * 3600, refresh_interval: float = 600, timeout: float = 5,
                 fetch: Optional[Fetcher] = None, cache: Optional[KeyCache] = None,
                 now: Optional[Callable[[], float]] = None) -> None:
        self.url = url or api_base.rstrip("/") + "/v1/keys.json"
        self._ttl = ttl
        self._interval = refresh_interval
        self._timeout = timeout
        self._fetch = fetch or _urllib_fetch
        self._cache = cache
        self._now = now or time.monotonic
        self._keys: Optional[KeySet] = None
        self._loaded_at = 0.0
        self._last_refresh: Optional[float] = None
        self._lock = threading.Lock()

    @classmethod
    def fixed(cls, keys: "KeySet | str | dict") -> "KeyStore":
        """A store with fixed keys that never fetches (a KeySet or a keys.json document)."""
        s = cls(fetch=lambda url, timeout: None)
        s._keys = keys if isinstance(keys, KeySet) else KeySet.from_json(keys)
        s._loaded_at = float("inf")
        s._last_refresh = float("inf")
        s._ttl = float("inf")
        return s

    def key_set(self) -> KeySet:
        """Current keys: memory, then the external cache, then the network. Never raises."""
        if self._keys is not None and self._now() - self._loaded_at < self._ttl:
            return self._keys
        if self._cache is not None:
            try:
                text = self._cache.get()
                ks = KeySet.from_json(text) if text else None
                if ks is not None and not ks.is_empty():
                    self._keys, self._loaded_at = ks, self._now()
                    return ks
            except Exception:  # noqa: BLE001 — a broken cache must not break form handling
                pass
        fresh = self.refresh()
        if fresh is not None:
            return fresh
        return self._keys if self._keys is not None else KeySet()

    def refresh(self) -> Optional[KeySet]:
        """Fetch keys.json now (unknown kid, stale cache); rate-limited to one attempt per
        refresh_interval. Returns the new set, or None (rate limit or failure)."""
        with self._lock:
            now = self._now()
            if self._last_refresh is not None and now - self._last_refresh < self._interval:
                return None
            self._last_refresh = now
            try:
                body = self._fetch(self.url, self._timeout)
            except Exception:  # noqa: BLE001 — network errors mean "no new keys"
                body = None
            ks = KeySet.from_json(body) if body else None
            if ks is None or ks.is_empty():
                return None
            self._keys, self._loaded_at = ks, self._now()
        if self._cache is not None:
            try:
                import json

                self._cache.set(json.dumps(ks.to_document()), int(self._ttl))
            except Exception:  # noqa: BLE001
                pass
        return ks

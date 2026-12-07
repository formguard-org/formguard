"""The open lists (open/lists/): disposable domains, free providers, role prefixes, domain typo
map, top domains. Files are read lazily; a missing file is an empty list.

Ported from open/server-sdk/php/src/Check/Lists.php (all methods).
"""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Dict, Iterable, List, Mapping, Optional, Set

FALLBACK_TOP = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com",
                "aol.com", "live.com", "msn.com", "gmx.de", "web.de", "yandex.ru", "mail.ru", "qq.com",
                "163.com", "protonmail.com", "proton.me", "hotmail.co.uk", "yahoo.co.uk", "orange.fr", "free.fr"]
"""Used for edit-distance typo suggestions when top_domains.txt is missing."""

_HERE = Path(__file__).resolve().parent


def bundled_lists_dir() -> Optional[Path]:
    """Lists shipped in the package (copied from open/lists/ by scripts/sync_lists.py); in a
    repository checkout without that step, open/lists/ itself."""
    env = os.environ.get("FORMGUARD_LISTS_DIR")
    candidates = [Path(env)] if env else []
    candidates += [_HERE / "lists", _HERE.parents[3] / "lists" if len(_HERE.parents) > 3 else _HERE]
    for d in candidates:
        if (d / "free_providers.txt").is_file():
            return d
    return None


_bundled: Optional["Lists"] = None
_bundled_lock = threading.Lock()


def _to_set(items: Iterable[str]) -> Set[str]:
    return {str(i).strip().lower() for i in items if str(i).strip()}


class Lists:
    def __init__(self, directory: "Optional[str | os.PathLike[str]]" = None) -> None:
        self._dir = Path(directory) if directory is not None else None
        self._sets: Dict[str, Set[str]] = {}
        self._typos: Optional[Dict[str, str]] = None
        self._top: Optional[List[str]] = None

    @classmethod
    def from_directory(cls, directory: "str | os.PathLike[str]") -> "Lists":
        return cls(directory)

    @classmethod
    def bundled(cls) -> "Lists":
        """The lists shipped with the package (shared instance). Empty when none are found."""
        global _bundled
        with _bundled_lock:
            if _bundled is None:
                _bundled = cls(bundled_lists_dir())
            return _bundled

    @classmethod
    def from_lists(cls, disposable: Iterable[str], free: Iterable[str], role_prefixes: Iterable[str],
                   typos: Optional[Mapping[str, str]] = None, top: Optional[List[str]] = None) -> "Lists":
        """In-memory lists (tests, or callers with their own storage)."""
        lst = cls(None)
        lst._sets = {"disposable_domains": _to_set(disposable), "free_providers": _to_set(free),
                     "role_prefixes": _to_set(role_prefixes)}
        lst._typos = {str(k).lower(): str(v).lower() for k, v in (typos or {}).items()}
        lst._top = top
        return lst

    def is_disposable(self, domain: str) -> bool:
        """True for the domain itself or any parent domain on the list (sub.mailinator.com)."""
        s = self._set("disposable_domains")
        d = domain.lower()
        while True:
            if d in s:
                return True
            dot = d.find(".")
            if dot < 0:
                return False
            d = d[dot + 1:]
            if "." not in d:
                return False  # never match a bare TLD

    def is_free_provider(self, domain: str) -> bool:
        return domain.lower() in self._set("free_providers")

    def is_role(self, local: str) -> bool:
        """Local part (without +tag) equals a role prefix, also ignoring . _ - (no-reply = noreply)."""
        s = self._set("role_prefixes")
        lp = local.lower()
        plus = lp.find("+")
        if plus > 0:
            lp = lp[:plus]
        if lp in s:
            return True
        squashed = lp.replace(".", "").replace("_", "").replace("-", "")
        return squashed != lp and squashed in s

    def typo_map_lookup(self, domain: str) -> Optional[str]:
        """Intended domain from the typo map, or None."""
        if self._typos is None:
            self._typos = {}
            raw = self._read("domain_typos.json")
            try:
                data = json.loads(raw) if raw is not None else None
            except ValueError:
                data = None
            if isinstance(data, dict):
                self._typos = {str(k).lower(): v.lower() for k, v in data.items() if isinstance(v, str)}
        return self._typos.get(domain.lower())

    def top_domains(self) -> List[str]:
        if self._top is None:
            self._top = self._lines("top_domains.txt") or list(FALLBACK_TOP)
        return self._top

    def _set(self, name: str) -> Set[str]:
        s = self._sets.get(name)
        if s is None:
            s = _to_set(self._lines(name + ".txt"))
            self._sets[name] = s
        return s

    def _lines(self, file: str) -> List[str]:
        raw = self._read(file)
        if raw is None:
            return []
        out = []
        for line in raw.splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                out.append(line)
        return out

    def _read(self, file: str) -> Optional[str]:
        if self._dir is None:
            return None
        try:
            return (self._dir / file).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            return None

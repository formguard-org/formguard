"""Site domain (spec §4.1).

normalize_site() is the spec's site domain of a host, ported from open/spec/gen_vectors.py
site_domain(): trim; an IP literal gives its canonical text form; else lowercase, strip one
trailing dot, IDNA to ASCII exactly as for email domains, and strip ONE leading ``www.`` only
when what remains still contains a dot. As a convenience for the configured value, a URL
(``https://www.example.com/contact``) or ``host:port`` is first reduced to its host.

Only the configured domain is normalised: the token's ``sd`` is already a site domain and is
compared as-is. Shared cases: open/spec/vectors.json ``sites`` and
open/server-sdk/testdata/v2.json ``sites``.
"""
from __future__ import annotations

import ipaddress
import re
from typing import Optional

from .hashing import domain_to_ascii

_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*://")


def _host(s: str) -> str:
    """Host part of a configured value: drops scheme, path/query/fragment, userinfo and port."""
    if _SCHEME.match(s):
        s = _SCHEME.sub("", s, count=1)
        s = re.split(r"[/?#]", s, maxsplit=1)[0]
        s = s.rsplit("@", 1)[-1]
    else:
        s = re.split(r"[/?#]", s, maxsplit=1)[0]
    if s.startswith("["):
        end = s.find("]")
        return s[:end + 1] if end > 0 else s
    if s.count(":") == 1:
        s = s.split(":", 1)[0]
    return s


def site_domain(host: object) -> Optional[str]:
    """Spec §4.1 for a host. None when it is invalid."""
    if not isinstance(host, str):
        return None
    raw = host.strip()
    try:
        return str(ipaddress.ip_address(raw[1:-1] if raw.startswith("[") and raw.endswith("]") else raw))
    except ValueError:
        pass
    d = raw.lower()
    if d.endswith("."):
        d = d[:-1]
    if not d or d.endswith("."):
        return None
    a = domain_to_ascii(d)
    if a is None:
        return None
    if a.startswith("www.") and "." in a[4:]:
        a = a[4:]
    return a


def normalize_site(site: object) -> str:
    """``" https://www.Example.com/contact "`` -> ``"example.com"``; ``"müller.de"`` ->
    ``"xn--mller-kva.de"``. Returns '' for an empty or invalid value. Never raises."""
    if not isinstance(site, str):
        return ""
    return site_domain(_host(site.strip())) or ""

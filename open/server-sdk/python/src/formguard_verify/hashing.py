"""FormGuard protocol v1 §2 (email canonicalisation + hash) and §3 (value hash).

Ported from the reference implementation open/spec/gen_vectors.py, canonical_email(),
email_hash() and value_hash(), which this module follows line by line: it uses the same
``idna.encode(d, uts46=True, transitional=False)`` call, so it is exact by construction.
"""
from __future__ import annotations

import hashlib
import unicodedata
from typing import NamedTuple, Optional

import idna


class CanonicalEmail(NamedTuple):
    domain: str
    """ASCII domain as sent to the API (§2 step 3, before the gmail rewrite)."""
    canonical: str


def sha256_hex(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def domain_to_ascii(domain: str) -> Optional[str]:
    """Lower-cased domain (one trailing dot already stripped) to ASCII, or None (§2 step 3)."""
    if not domain or domain.endswith("."):
        return None
    try:
        return idna.encode(domain, uts46=True, transitional=False).decode("ascii")
    except (idna.IDNAError, UnicodeError, ValueError):
        return None


def canonical_email(raw: str) -> Optional[CanonicalEmail]:
    """§2 steps 1–7. None when the address is not hashable."""
    if not isinstance(raw, str):
        return None
    # 1. trim
    s = raw.strip()
    # 2. split at the last @
    at = s.rfind("@")
    if at <= 0 or at == len(s) - 1:
        return None
    local, domain = s[:at], s[at + 1:]
    # 3. domain: lowercase, strip one trailing dot, IDNA
    domain = domain.lower()
    if domain.endswith("."):
        domain = domain[:-1]
    ascii_domain = domain_to_ascii(domain)
    if ascii_domain is None:
        return None
    # 4. local part: NFC, lowercase
    local = unicodedata.normalize("NFC", local).lower()
    # 5. drop +tag when something remains before the +
    plus = local.find("+")
    if plus > 0:
        local = local[:plus]
    # 6. gmail dot rule; keep the local part if removing dots empties it
    canon_domain = ascii_domain
    if ascii_domain in ("gmail.com", "googlemail.com"):
        local = local.replace(".", "") or local
        canon_domain = "gmail.com"
    canonical = f"{local}@{canon_domain}"
    try:
        canonical.encode("utf-8")
    except UnicodeEncodeError:  # lone surrogates: the reference cannot hash them either
        return None
    return CanonicalEmail(ascii_domain, canonical)


def email_hash(raw: str) -> Optional[str]:
    """§2 step 8: lowercase hex SHA-256 of the canonical address, or None."""
    c = canonical_email(raw)
    return None if c is None else sha256_hex(c.canonical)


def value_hash(raw: str) -> str:
    """§3: phone / URL binding hash — SHA-256 hex of the trimmed raw value."""
    s = str(raw).strip()
    try:
        b = s.encode("utf-8")
    except UnicodeEncodeError:
        # Lone surrogates (only from surrogateescape'd input): U+FFFD, as the Node SDK does.
        b = s.encode("utf-16", "surrogatepass").decode("utf-16", "replace").encode("utf-8")
    return hashlib.sha256(b).hexdigest()


def field_hash(field_type: str, raw: str) -> Optional[str]:
    """Binding hash for a field type: ``email`` uses §2, everything else §3."""
    return email_hash(raw) if field_type == "email" else value_hash(raw)

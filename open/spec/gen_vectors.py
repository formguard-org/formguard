#!/usr/bin/env python3
"""Reference implementation of FormGuard protocol hashing (README.md §2–3) and the site
domain (README.md §4.1, protocol v2).

Run `python3 gen_vectors.py` to regenerate vectors.json. Requires the `idna` package.
"""
import hashlib
import ipaddress
import json
import pathlib
import unicodedata

import idna


def canonical_email(raw: str):
    """Return (domain, canonical) or None when the address is not hashable."""
    s = raw.strip()
    at = s.rfind("@")
    if at <= 0 or at == len(s) - 1:
        return None
    local, domain = s[:at], s[at + 1:]
    domain = domain.lower()
    if domain.endswith("."):
        domain = domain[:-1]
    if not domain or domain.endswith("."):
        return None
    try:
        domain = idna.encode(domain, uts46=True, transitional=False).decode("ascii")
    except (idna.IDNAError, UnicodeError):
        return None
    local = unicodedata.normalize("NFC", local).lower()
    plus = local.find("+")
    if plus > 0:
        local = local[:plus]
    canon_domain = domain
    if domain in ("gmail.com", "googlemail.com"):
        local = local.replace(".", "") or local
        canon_domain = "gmail.com"
    return domain, f"{local}@{canon_domain}"


def email_hash(raw: str):
    c = canonical_email(raw)
    if c is None:
        return None
    return hashlib.sha256(c[1].encode("utf-8")).hexdigest()


def value_hash(raw: str) -> str:
    return hashlib.sha256(raw.strip().encode("utf-8")).hexdigest()


def site_domain(host: str):
    """README §4.1: the site domain of an Origin host (or a configured domain). None when the
    host cannot be converted. IP literals come back in canonical text form (no brackets)."""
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
    try:
        d = idna.encode(d, uts46=True, transitional=False).decode("ascii")
    except (idna.IDNAError, UnicodeError):
        return None
    if d.startswith("www.") and "." in d[4:]:
        d = d[4:]
    return d


SPECIAL_SITE_SUFFIXES = ("localhost", "local", "internal", "lan", "home.arpa", "localdomain",
                         "test", "example", "invalid", "onion", "arpa")


def is_public_site(sd: str) -> bool:
    """README §4.1: may a keyless check create this site (in production)?"""
    try:
        ipaddress.ip_address(sd)
        return False
    except ValueError:
        pass
    if "." not in sd:
        return False
    return not any(sd == x or sd.endswith("." + x) for x in SPECIAL_SITE_SUFFIXES)


EMAILS = [
    "user@example.com",
    "  User@Example.COM  ",
    "user+newsletter@example.com",
    "first.last@gmail.com",
    "First.Last+shop@googlemail.com",
    "f.i.r.s.t@GMAIL.com",
    "first.last@outlook.com",
    "+tag@example.com",
    "user@example.com.",
    "jörg@müller.de",
    "JÖRG@MÜLLER.DE",
    "user@bücher.example",
    "用户@例子.中国",
    "o'brien@example.ie",
    "\"quoted@local\"@example.com",
    "user@sub.domain.co.uk",
    "no-at-sign.example.com",
    "@example.com",
    "user@",
    "user@exa mple.com",
    "",
    "user@example.com..",
    "a@☃.com",
    "a@😀.com",
    "a@under_score.com",
    "a@-lead.com",
    "....@gmail.com",
    "ΣΊΣΥΦΟΣ@example.gr",
]

SITES = [
    "example.com",
    "Example.COM",
    "www.example.com",
    "WWW.Example.com.",
    "www.www.example.com",
    "shop.example.com",
    "www.shop.example.com",
    "www.com",
    "wwwexample.com",
    "müller.de",
    "www.Müller.de",
    "xn--mller-kva.de",
    "bücher.example",
    "例子.中国",
    "localhost",
    "app.localhost",
    "printer.local",
    "intranet",
    "router.home.arpa",
    "site.test",
    "x.internal",
    "127.0.0.1",
    "[::1]",
    "203.0.113.7",
    "under_score.com",
    "",
    "example.com..",
]

VALUES = ["+31 6 12345678", "  06-12345678 ", "https://example.org/a?b=c", "example.org", "ümlaut.example/päth", "",
          "https://user@example.org/", "mailto:info@example.org", "jan@example.org"]


def sendable_value(raw: str) -> bool:
    """README §4: a phone/URL value containing '@' (an address, or URL userinfo) is never sent;
    the API answers it with 400."""
    return "@" not in raw


def main():
    out = {"version": 1, "emails": [], "values": []}
    for raw in EMAILS:
        c = canonical_email(raw)
        out["emails"].append({
            "input": raw,
            "hashable": c is not None,
            "domain": c[0] if c else None,
            "canonical": c[1] if c else None,
            "hash": email_hash(raw),
        })
    for raw in VALUES:
        out["values"].append({"input": raw, "hash": value_hash(raw), "sendable": sendable_value(raw)})
    out["sites"] = []
    for raw in SITES:
        sd = site_domain(raw)
        out["sites"].append({"input": raw, "site_domain": sd,
                             "public": sd is not None and is_public_site(sd)})
    path = pathlib.Path(__file__).with_name("vectors.json")
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {path} ({len(out['emails'])} emails, {len(out['values'])} values, "
          f"{len(out['sites'])} sites)")


if __name__ == "__main__":
    main()

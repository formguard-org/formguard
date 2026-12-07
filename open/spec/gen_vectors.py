#!/usr/bin/env python3
"""Reference implementation of FormGuard protocol v1 hashing (see README.md §2–3).

Run `python3 gen_vectors.py` to regenerate vectors.json. Requires the `idna` package.
"""
import hashlib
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

VALUES = ["+31 6 12345678", "  06-12345678 ", "https://example.org/a?b=c", "example.org", "ümlaut.example/päth", ""]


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
        out["values"].append({"input": raw, "hash": value_hash(raw)})
    path = pathlib.Path(__file__).with_name("vectors.json")
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {path} ({len(out['emails'])} emails, {len(out['values'])} values)")


if __name__ == "__main__":
    main()

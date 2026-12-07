"""Local field checks (protocol v1 §7): no network access.

Ported from open/server-sdk/php/src/Check/EmailCheck.php (check, syntaxValid,
nearestTopDomain, osaDistance), PhoneCheck.php (check, asciiDigits), UrlCheck.php (check,
extractHost) and Result.php. Same reason codes, same decisions. Python's ``re`` has no
``\\p{...}`` classes, so the PCRE character classes are expressed with
``unicodedata.category`` helpers below.
"""
from __future__ import annotations

import ipaddress
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional

from .calling_codes import match_calling_code, regions_for
from .hashing import domain_to_ascii
from .lists import Lists

VALID, INVALID, RISKY = "valid", "invalid", "risky"


@dataclass
class CheckResult:
    """Outcome of a local check. Reason codes are the protocol v1 §5 codes."""

    type: str
    status: str = VALID
    reasons: List[str] = field(default_factory=list)
    suggestion: Optional[str] = None
    """Corrected domain for typo_suspected."""
    details: Dict[str, str] = field(default_factory=dict)
    """e.g. domain, host, calling_code, typo_source ('map' | 'distance')."""

    def add(self, reason: str, status: str) -> None:
        if reason not in self.reasons:
            self.reasons.append(reason)
        if status == INVALID or (status == RISKY and self.status == VALID):
            self.status = status

    def has(self, reason: str) -> bool:
        return reason in self.reasons


def _cat(c: str) -> str:
    return unicodedata.category(c)


def _is_lmn(c: str) -> bool:  # \p{L} \p{M} \p{N}
    return _cat(c)[0] in "LMN"


def _is_lm(c: str) -> bool:  # \p{L} \p{M}
    return _cat(c)[0] in "LM"


def _is_letter(c: str) -> bool:  # \p{L}
    return _cat(c)[0] == "L"


def _is_cc(c: str) -> bool:
    return _cat(c) == "Cc"


# ---------------------------------------------------------------- email

_ATEXT = set("!#$%&'*+/=?^_`{|}~-")
_XN_TLD = re.compile(r"xn--[a-z0-9-]+", re.IGNORECASE)


def _atom_ok(a: str) -> bool:
    return a != "" and all(c in _ATEXT or _is_lmn(c) for c in a)


def _quoted_ok(s: str) -> bool:
    # ^"(?:[^"\\\p{Cc}]|\\[^\p{Cc}])*"$
    if len(s) < 2 or s[0] != '"' or s[-1] != '"':
        return False
    inner, i = s[1:-1], 0
    while i < len(inner):
        c = inner[i]
        if c == "\\":
            if i + 1 >= len(inner) or _is_cc(inner[i + 1]):
                return False
            i += 2
            continue
        if c == '"' or _is_cc(c):
            return False
        i += 1
    return True


def _tld_ok(t: str, allow_upper_xn: bool = True) -> bool:
    # \p{L}[\p{L}\p{M}]+ | xn--[a-z0-9-]+
    if len(t) >= 2 and _is_letter(t[0]) and all(_is_lm(c) for c in t[1:]):
        return True
    if allow_upper_xn:
        return _XN_TLD.fullmatch(t) is not None
    return re.fullmatch(r"xn--[a-z0-9-]+", t) is not None


def _email_label_ok(lab: str) -> bool:
    # [\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?
    return (lab != "" and _is_lmn(lab[0]) and _is_lmn(lab[-1])
            and all(c == "-" or _is_lmn(c) for c in lab))


def email_syntax_valid(s: str) -> bool:
    """Pragmatic address syntax (EmailCheck::syntaxValid in the PHP SDK)."""
    if len(s) > 254 or any(_cat(c) in ("Cc", "Zl", "Zp") for c in s):
        return False
    at = s.rfind("@")
    if at <= 0 or at == len(s) - 1:
        return False
    local, domain = s[:at], s[at + 1:]
    if len(local.encode("utf-8", "surrogatepass")) > 64:
        return False
    if not all(_atom_ok(a) for a in local.split(".")) and not _quoted_ok(local):
        return False
    if domain.endswith("."):
        domain = domain[:-1]
    labels = domain.split(".")
    # At least two labels; the TLD is letters (any script) or a punycode label.
    if len(labels) < 2 or not all(_email_label_ok(lab) for lab in labels[:-1]) or not _tld_ok(labels[-1]):
        return False
    return all(len(lab) <= 63 for lab in labels)


def osa_distance(a: str, b: str) -> int:
    """Optimal string alignment distance (Levenshtein plus adjacent transposition)."""
    la, lb = len(a), len(b)
    d = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        d[i][0] = i
    for j in range(lb + 1):
        d[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
    return d[la][lb]


def _nearest_top_domain(lists: Lists, domain: str) -> Optional[str]:
    top = lists.top_domains()
    if domain in top or len(domain) < 6:
        return None
    for t in top:
        if abs(len(t) - len(domain)) <= 1 and osa_distance(domain, t) == 1:
            return t
    return None


def check_email(raw: str, lists: Optional[Lists] = None) -> CheckResult:
    """Local email checks: syntax, disposable, role account, free provider, typo suggestion.

    Syntax is pragmatic, not RFC 5322 complete: internationalised local parts and domains are
    allowed; comments, IP-literal domains and dotless domains are not."""
    lists = lists if lists is not None else Lists.bundled()
    r = CheckResult("email")
    s = str(raw if raw is not None else "").strip()
    if not s or not email_syntax_valid(s):
        r.add("syntax", INVALID)
        return r
    at = s.rfind("@")
    local = s[:at]
    domain = s[at + 1:].lower()
    if domain.endswith("."):
        domain = domain[:-1]
    ascii_domain = domain_to_ascii(domain)
    if ascii_domain is None:
        r.add("syntax", INVALID)
        return r
    domain = ascii_domain
    r.details["domain"] = domain
    if lists.is_disposable(domain):
        r.add("disposable", RISKY)
    if lists.is_role(local):
        r.add("role_account", RISKY)
    if lists.is_free_provider(domain):
        r.add("free_provider", RISKY)
    typo = lists.typo_map_lookup(domain)
    if typo is not None and typo != domain:
        r.add("typo_suspected", RISKY)
        r.suggestion = typo
        r.details["typo_source"] = "map"
    elif typo is None and not lists.is_free_provider(domain) and not lists.is_disposable(domain):
        # (typo == domain: a pinned real domain, e.g. skype.com, max.com — never "corrected")
        near = _nearest_top_domain(lists, domain)
        if near is not None:
            r.add("typo_suspected", RISKY)
            r.suggestion = near
            r.details["typo_source"] = "distance"
    return r


# ---------------------------------------------------------------- phone

# Shortest valid numbers in libphonenumber metadata: 4 national digits (NU 7012, SH/TA/TK,
# AC/CK/FK 5) and 6 international digits (+43 1110, +49 1640). Same values in the PHP and
# Python SDKs and the widget's checkPhoneBasic.
PHONE_MIN_DIGITS = 4
PHONE_MIN_DIGITS_INTL = 6
PHONE_MAX_DIGITS = 15  # E.164 maximum

# Python's \d and \s on str are Unicode-aware, like PCRE with /u (UCP) in the PHP SDK.
_EXT = re.compile(r"\s*(?:ext\.?|extension|x|#)\s*\d{1,6}\Z", re.IGNORECASE)
_PHONE_CHARS = re.compile(r"\+?[\d\s\-./()‐-― ]+")


def ascii_digits(s: str) -> str:
    """Map decimal digits of any script to ASCII, dropping everything else."""
    return "".join(str(unicodedata.decimal(c)) for c in s if _cat(c) == "Nd")


def check_phone(raw: str, allowed_countries: Optional[Iterable[str]] = None) -> CheckResult:
    """BASIC phone plausibility only — digits and length sanity, plus a coarse calling-code
    rule for allowed countries. NOT libphonenumber: region validity and line type come from the
    API."""
    allowed = [c for c in (str(x).strip().upper() for x in (allowed_countries or []))
               if re.fullmatch(r"[A-Z]{2}", c)]
    r = CheckResult("phone")
    s = str(raw if raw is not None else "").strip()
    if not s:
        r.add("unparseable", INVALID)
        return r
    main = _EXT.sub("", s, count=1)  # "ext. 12", "x12", "#12"
    if not _PHONE_CHARS.fullmatch(main):
        r.add("unparseable", INVALID)
        return r
    digits = ascii_digits(main)
    intl = main[0] == "+"
    if not intl and digits.startswith("00"):
        intl = True
        digits = digits[2:]
    n = len(digits)
    if n == 0:
        r.add("unparseable", INVALID)
        return r
    if n < (PHONE_MIN_DIGITS_INTL if intl else PHONE_MIN_DIGITS):
        r.add("too_short", INVALID)
        return r
    if n > PHONE_MAX_DIGITS:
        r.add("too_long", INVALID)
        return r
    if intl:
        code = match_calling_code(digits)
        if code is None:
            r.add("invalid_for_region", INVALID)
            return r
        r.details["calling_code"] = code
        if allowed and not set(regions_for(code)) & set(allowed):
            r.add("country_not_allowed", INVALID)
    return r


# ---------------------------------------------------------------- url

KNOWN_SCHEMES = ("javascript", "data", "vbscript", "mailto", "tel", "sms", "file", "ftp",
                 "ftps", "sftp", "ssh", "about", "blob", "chrome", "irc", "news", "telnet", "ws", "wss", "git")
"""Schemes recognised even without "//" so that "javascript:..." is not read as a host."""

# Non-public ranges (private, loopback, link-local, CGNAT, documentation, benchmark, multicast,
# reserved). Same table as the Node SDK (open/server-sdk/node/src/checks.ts PRIVATE).
_PRIVATE_NETS = [ipaddress.ip_network(n) for n in (
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
    "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15",
    "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
    "::/128", "::1/128", "100::/64", "2001:db8::/32", "fc00::/7", "fe80::/10", "ff00::/8")]


def _parse_ip(s: str) -> "Optional[ipaddress.IPv4Address | ipaddress.IPv6Address]":
    try:
        return ipaddress.ip_address(s)
    except ValueError:
        return None


def is_private_ip(ip: str) -> bool:
    a = _parse_ip(ip)
    if a is None:
        return False
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped is not None:
        a = a.ipv4_mapped
    return any(a.version == n.version and a in n for n in _PRIVATE_NETS)


def _extract_host(url: str) -> Optional[str]:
    m = re.match(r"[a-z][a-z0-9+.\-]*://([^/?#]*)", url, re.IGNORECASE)
    if not m:
        return None
    authority = m.group(1)
    at = authority.rfind("@")
    if at >= 0:
        authority = authority[at + 1:]
    if not authority:
        return None
    if authority[0] == "[":
        end = authority.find("]")
        if end < 0:
            return None
        rest = authority[end + 1:]
        if rest and not re.fullmatch(r":[0-9]{1,5}", rest):
            return None
        return authority[:end + 1]
    colon = authority.rfind(":")
    if colon >= 0:
        port = authority[colon + 1:]
        if port and not re.fullmatch(r"[0-9]{1,5}", port):
            return None
        authority = authority[:colon]
    return authority or None


def _host_label_ok(lab: str) -> bool:
    # [\p{L}\p{M}\p{N}_](?:[\p{L}\p{M}\p{N}_-]*[\p{L}\p{M}\p{N}])?
    return (lab != "" and (lab[0] == "_" or _is_lmn(lab[0])) and _is_lmn(lab[-1])
            and all(c in "_-" or _is_lmn(c) for c in lab))


_PRIVATE_SUFFIX = re.compile(r"\.(localhost|local|internal|lan|home\.arpa|localdomain)\Z")


def check_url(raw: str) -> CheckResult:
    """Local URL checks: syntax, unsupported scheme, private address. A missing scheme is
    accepted ("example.org/about"). Reachability, parking and DNS are API checks."""
    r = CheckResult("url")
    s = str(raw if raw is not None else "").strip()
    if not s or any(c.isspace() or _is_cc(c) for c in s):
        r.add("syntax", INVALID)
        return r
    m = re.match(r"([a-z][a-z0-9+.\-]*):(//)?", s, re.IGNORECASE)
    if m:
        scheme = m.group(1).lower()
        if m.group(2) or scheme in KNOWN_SCHEMES:
            if scheme not in ("http", "https"):
                r.add("unsupported_scheme", INVALID)
                return r
        else:
            s = "http://" + s  # host:port/path without scheme
    elif s.startswith("//"):
        s = "http:" + s
    else:
        s = "http://" + s
    host = _extract_host(s)
    if host is None:
        r.add("syntax", INVALID)
        return r
    r.details["host"] = host
    ip = host
    if ip[0] == "[":
        ip = ip[1:-1]
        if not isinstance(_parse_ip(ip), ipaddress.IPv6Address) or "%" in ip:
            r.add("syntax", INVALID)
            return r
    if _parse_ip(ip) is not None and "%" not in ip:
        if is_private_ip(ip):
            r.add("private_address", INVALID)
        return r
    h = host.lower()
    if h.endswith("."):
        h = h[:-1]
    if h == "localhost" or _PRIVATE_SUFFIX.search(h):
        r.add("private_address", INVALID)
        return r
    labels = h.split(".")
    if len(labels) < 2 or not all(_host_label_ok(lab) for lab in labels[:-1]) \
            or not _tld_ok(labels[-1], allow_upper_xn=False):
        r.add("syntax", INVALID)
    return r

# Vendored copy of open/spec/syntax.py (the whole module: check(), fallback() and helpers),
# the §2.1 reference, unchanged below the END VENDOR HEADER line; tests/test_syntax.py fails when
# it differs from open/spec/syntax.py. To update: copy the spec file below this header.
# END VENDOR HEADER
"""Reference implementation of FormGuard value syntax (README.md §2.1).

Every client (browser script, WordPress plugin, server SDKs) and the check API decide syntax
exactly like this; `gen_syntax_vectors.py` turns it into `syntax-vectors.json`.

    check(type, value) -> None (passes) or a reason code: "syntax" | "unsupported_scheme"
    fallback(type, value) -> None or "too_short" / "too_long"   (only without an API answer)

Python's `unicodedata` is the judge for character categories (general category L*, M*, N*, Nd,
Z*, C*). Implementations in other languages use their regex Unicode properties (\\p{L} …); the
vectors avoid code points assigned after Unicode 15.0, where versions could differ.
"""
import re
import unicodedata

MAX_LEN = {"email": 254, "phone": 64, "url": 2048}

# RFC 5322 atext (the ASCII characters a dot-atom local part may use).
ATEXT = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&'*+/=?^_`{|}~-")
# Label separators UTS-46 maps to "." (full stop, ideographic, fullwidth, halfwidth ideographic).
DOTS = ".。．｡"
_DOTS_RE = re.compile("[" + DOTS + "]")


# IDNA2008 CONTEXTO/CONTEXTJ code points (RFC 5892 A.1-A.9), valid inside a label in context
# (Catalan "col·legi.cat", Katakana middle dot, Greek keraia, Hebrew geresh, ZWNJ/ZWJ): the shape
# lets them through; IDNA (§2) decides whether the context is right.
HOST_CONTEXT = "\u00b7\u0375\u05f3\u05f4\u30fb\u200c\u200d"


def cat(ch: str) -> str:
    return unicodedata.category(ch)


def host_shape(host: str, trailing_dot: bool) -> bool:
    """§2.1 domain shape (email domain and URL host)."""
    if trailing_dot and host and host[-1] in DOTS:
        host = host[:-1]
    if not host or len(host) > 253:
        return False
    labels = _DOTS_RE.split(host)
    if len(labels) < 2:
        return False
    for lab in labels:
        if not 1 <= len(lab) <= 63:
            return False
        for ch in lab:
            if ch != "-" and ch not in HOST_CONTEXT and cat(ch)[0] not in "LM" and cat(ch) != "Nd":
                return False
        if lab[0] == "-" or lab[-1] == "-" or cat(lab[0])[0] == "M":
            return False
        if lab[2:4] == "--" and lab[:4].lower() != "xn--":
            return False
    tld = labels[-1]
    if tld[:4].lower() == "xn--":
        return len(tld) > 4 and all(c.isascii() and (c.isalnum() or c == "-") for c in tld)
    return len(tld) >= 2 and all(cat(c)[0] in "LM" for c in tld)


def _local_ok(local: str) -> bool:
    if not 1 <= len(local.encode("utf-8")) <= 64:
        return False
    for atom in local.split("."):
        if not atom:
            return False  # leading, trailing or double dot
        for ch in atom:
            if ch in ATEXT:
                continue
            if ch.isascii() or cat(ch)[0] not in "LMN":
                return False
    return True


def email(value: str):
    s = value.strip()
    if len(s) > MAX_LEN["email"]:
        return "syntax"
    at = s.rfind("@")
    if at < 0:
        return "syntax"
    if not _local_ok(s[:at]) or not host_shape(s[at + 1:], trailing_dot=False):
        return "syntax"
    return None


# Extension words: ext, ext., x and # plus those seen after a number on real sites
# (docs/syntax-rules-2026-12-09.md). Written after the number, followed by its digits;
# case-insensitive.
EXT_WORDS = ("ext", "ext.", "ex", "extension", "extensión", "x", "#", "dw", "dw.", "доб", "доб.",
             "вн", "вн.", "poste", "int", "int.", "wew", "wew.", "w.", "ต่อ", "เบอร์ต่อ", "داخلی", "שלוחה")
# Space separators (general category Zs), spelled out so every language uses the same set.
SPACES = "\u0020\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000"
_EXT_RE = re.compile(
    r"^(?P<num>.*?)[" + SPACES + ",;]*(?:"
    + "|".join(re.escape(w) for w in sorted(EXT_WORDS, key=len, reverse=True))
    + r"):?[" + SPACES + r"]*(?P<ext>\d{1,7})$", re.I)
# Allowed phone punctuation: + ( ) - . / plus the dash, minus and fullwidth forms libphonenumber
# also reads as punctuation (real data: "+43 662 661 354 – 301", "+375 (29) 216–68–74").
PLUS = "+\uff0b"
DASHES = "-\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uff0d"
PHONE_PUNCT = frozenset(PLUS + DASHES + "().\uff08\uff09/\uff0f\uff0e")


def _phone_split(s: str):
    """(number part, extension digits or '')."""
    m = _EXT_RE.match(s)
    if m and m.group("num") and any(cat(c) == "Nd" for c in m.group("num")):
        return m.group("num"), m.group("ext")
    return s, ""


def phone(value: str):
    s = value.strip()
    if len(s) > MAX_LEN["phone"]:
        return "syntax"
    num, _ext = _phone_split(s)
    if not any(cat(c) == "Nd" for c in num):
        return "syntax"
    for ch in num:
        # Format characters (Cf: U+200B, U+200E, U+202A-U+202E, U+2066-U+2069, U+FEFF …) are
        # invisible and come with copied numbers (WhatsApp, web pages): ignored, never refused.
        if cat(ch) in ("Nd", "Zs", "Cf") or ch in PHONE_PUNCT:
            continue
        return "syntax"
    plus = [i for i, c in enumerate(num) if c in PLUS]
    if len(plus) > 1:
        return "syntax"
    if plus:
        # `+` only as the first character (also right after an opening `(`: "(+31) 6 …"), or as
        # the last one: right-to-left pages write "966 5…+" so that it shows as "+966 5…".
        head = "".join(c for c in num[:plus[0]] if cat(c) not in ("Zs", "Cf"))
        tail = "".join(c for c in num[plus[0] + 1:] if cat(c) not in ("Zs", "Cf"))
        if head not in ("", "(", "\uff08") and tail:
            return "syntax"
    return None


def phone_digits(value: str):
    num, _ = _phone_split(value.strip())
    return sum(1 for c in num if cat(c) == "Nd"), any(c in PLUS for c in num)


_SCHEME_RE = re.compile(r"^([A-Za-z][A-Za-z0-9+\-]*):")
_HOSTPORT_RE = re.compile(r"^[^/?#:]+:[0-9]{1,5}(?:[/?#]|$)")
URL_BAD = frozenset('<>"`')


def url(value: str):
    s = value.strip()
    if len(s) > MAX_LEN["url"]:
        return "syntax"
    m = _SCHEME_RE.match(s)
    if m and not _HOSTPORT_RE.match(s):
        if m.group(1).lower() not in ("http", "https"):
            return "unsupported_scheme"  # mailto:, javascript:, ftp:, tel: …
        if not s[m.end():].startswith("//"):
            return "syntax"  # http:example.com
        rest = s[m.end() + 2:]
    else:
        rest = s
    i = min([j for j in (rest.find("/"), rest.find("?"), rest.find("#")) if j >= 0], default=len(rest))
    authority, tail = rest[:i], rest[i:]
    if "@" in authority or not authority:
        return "syntax"  # userinfo / an email address / nothing before the path
    host, port = authority, None
    if ":" in authority:
        host, _, port = authority.rpartition(":")
        if not port.isascii() or not port.isdigit() or len(port) > 5 or not 1 <= int(port) <= 65535:
            return "syntax"
    if not host_shape(host, trailing_dot=True):
        return "syntax"  # also IP literals, localhost, `_`, spaces in the host
    for ch in tail:
        if ch in URL_BAD or cat(ch)[0] in "ZC":  # Z: every space; C: controls, format, …
            return "syntax"
    return None


CHECKS = {"email": email, "phone": phone, "url": url}

# Digit bounds, used only when the API gave no answer (down, timeout, 429): §2.1 fallback.
PHONE_DIGITS = {"plus": (6, 17), "national": (4, 17)}


def check(type_: str, value: str):
    return CHECKS[type_](value)


def fallback(type_: str, value: str):
    """§2.1 fallback: the syntax check plus the phone digit bounds."""
    r = check(type_, value)
    if r or type_ != "phone":
        return r
    n, plus = phone_digits(value)
    lo, hi = PHONE_DIGITS["plus" if plus else "national"]
    return "too_short" if n < lo else "too_long" if n > hi else None

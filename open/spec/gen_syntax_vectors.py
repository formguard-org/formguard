#!/usr/bin/env python3
"""Generates syntax-vectors.json from the reference rules in syntax.py (README.md §2.1).

Run `python3 gen_syntax_vectors.py` (`--check`: exit 1 when the file is out of date).

Positive cases include the real formats found in the real-data gate
(docs/syntax-rules-2026-12-09.md): placeholders of real forms (tools/realworld-forms) and the
anonymised patterns of tel:/mailto:/http(s) values written on ~66k real company sites in 92
countries (crawler corpus). Real values are never copied: digits are replaced, domains are
example domains.

Each vector: {"type", "input", "syntax", "fallback", "note"}. `syntax` is null (passes) or the
reason code every client and the API must give; `fallback` is what a client gives when the API
did not answer (syntax plus the phone digit bounds).
"""
import json
import pathlib
import sys

import syntax

OUT = pathlib.Path(__file__).with_name("syntax-vectors.json")
REFUSED = ("--- everything below is refused ---",)

EMAIL = [
    # passes: real placeholders and real formats
    ("jan@example.com", "plain"),
    ("su@email.com", "real placeholder"),
    ("janesmith@gmail.co.uk", "real placeholder"),
    ("voorbeeld@mail.nl", "real placeholder"),
    ("Jan.Jansen@Example.NL", "uppercase"),
    ("jan.jansen+news@example.com", "plus tag"),
    ("o'brien@example.ie", "apostrophe (atext)"),
    ("info-nl_2@sub.example.co.uk", "hyphen, underscore, subdomain"),
    ("a!#$%&'*+/=?^_`{|}~-z@example.com", "every atext character"),
    ("  jan@example.com\t", "trimmed (Python strip)"),
    ("\x1cjan@example.com\x85", "Python strip also removes U+001C and U+0085"),
    ("matti.pitkänen@example.fi", "non-ASCII local part (real format, FI)"),
    ("administración@example.com.ar", "non-ASCII local part (real format, AR)"),
    ("behördenanfragen@example.de", "non-ASCII local part (real format, DE)"),
    ("用户@例子.广告", "CJK local part and IDN domain"),
    ("пример@пример.рф", "Cyrillic"),
    ("ঠিকানা@উদাহরণ.বাংলা", "Bengali: letters with combining marks (Mc/Mn)"),
    ("jan@xn--mller-kva.de", "A-label domain"),
    ("jan@example.xn--p1ai", "A-label TLD"),
    ("jan@müller.de", "U-label domain"),
    ("jan@例え。jp", "ideographic full stop separates labels (UTS-46)"),
    ("jan@123.example.com", "all-digit label"),
    ("jan@col·legi.cat", "Catalan middle dot (IDNA2008 CONTEXTO)"),
    ("jan@ア・イ.jp", "Katakana middle dot (CONTEXTO)"),
    ("jan@ab\u200cc.ir", "ZWNJ in a label (CONTEXTJ: IDNA decides)"),
    ("jan@a-b.example", "inner hyphen"),
    ("jan@xn--ab.example", "xn-- label shape passes (IDNA decides hashability, §2)"),
    ("x@" + "a" * 63 + ".com", "63-character label"),
    ("a" * 64 + "@example.com", "64-byte local part"),
    ("a" * 64 + "@" + ("b" * 60 + ".") * 3 + "c" * 6, "254 characters"),
    ("Jan²@example.com", "superscript digit (category No) is allowed in the local part"),
    REFUSED,
    (">!@#$%^&*().t t@example.com", "the reported case"),
    ("jan", "no @"),
    ("jan@", "empty domain"),
    ("@example.com", "empty local part"),
    ("jan@@example.com", "@ in the local part"),
    ("jan@example.com, piet@example.com", "two addresses"),
    ("jan@example.com piet@example.com", "two addresses (space)"),
    ("a b@example.com", "space in the local part"),
    ('"jan jansen"@example.com', "quoted local part"),
    (".jan@example.com", "leading dot"),
    ("jan.@example.com", "trailing dot"),
    ("jan..jansen@example.com", "double dot"),
    ("jan(comment)@example.com", "comment"),
    ("jan<x>@example.com", "angle brackets"),
    ("jan\\x@example.com", "backslash"),
    ("jan,x@example.com", "comma"),
    ("jan;x@example.com", "semicolon"),
    ("jan:x@example.com", "colon"),
    ("jan[x]@example.com", "square brackets"),
    ("😀@example.com", "emoji in the local part"),
    ("jan😀@example.com", "emoji after letters"),
    ("jan​@example.com", "zero-width space (Cf)"),
    ("​jan@example.com", "leading zero-width space (Python strip keeps it; seen on real pages)"),
    ("jan‮@example.com", "bidi override (Cf)"),
    ("jan­@example.com", "soft hyphen (Cf)"),
    ("﻿jan@example.com", "BOM (not stripped by Python strip)"),
    ("jan＞x@example.com", "fullwidth punctuation (Sm)"),
    ("jan＠example.com", "fullwidth @ is not an @"),
    ("jan€@example.com", "currency symbol (Sc)"),
    ("jan　x@example.com", "ideographic space inside"),
    ("jan\x00@example.com", "NUL"),
    ("a" * 65 + "@example.com", "65-byte local part"),
    ("ä" * 33 + "@example.com", "66 UTF-8 bytes (33 characters)"),
    ("a" * 64 + "@" + ("b" * 60 + ".") * 3 + "c" * 7, "255 characters"),
    ("jan@localhost", "single-label domain"),
    ("jan@example", "single-label domain"),
    ("jan@a.b", "one-letter TLD"),
    ("jan@example.c0m", "digit in the TLD"),
    ("jan@example.123", "numeric TLD"),
    ("jan@1.2.3.4", "IPv4 address"),
    ("jan@[1.2.3.4]", "address literal"),
    ("jan@exa_mple.com", "underscore in the domain"),
    ("jan@-example.com", "leading hyphen"),
    ("jan@example-.com", "trailing hyphen"),
    ("jan@ab--cd.example", "hyphens in positions 3-4 (not xn--)"),
    ("jan@example..com", "empty label"),
    ("jan@.example.com", "empty first label"),
    ("jan@example.com.", "trailing dot"),
    ("jan@exa mple.com", "space in the domain"),
    ("jan@😀.com", "emoji in the domain"),
    ("jan@example.com​", "trailing zero-width space (seen on real pages)"),
    ("jan@" + "a" * 64 + ".com", "64-character label"),
    ("jan@example.xn--", "empty A-label TLD"),
    ("jan@example.c-m", "hyphen in a letter TLD"),
    ("jan@example.com/", "slash in the domain"),
    ("mailto:jan@example.com", "mailto: prefix"),
    ("jan[at]example.com", "obfuscated (real pages)"),
]

PHONE = [
    # passes: real placeholders and real formats (digits replaced)
    ("201-555-0123", "real placeholder (US)"),
    ("(999) 999-9999", "real placeholder (US)"),
    ("0123 4567890", "real placeholder (DE)"),
    ("6 12345678", "real placeholder (NL, after a +31 picker)"),
    ("12 34 56 78 90", "real placeholder (FR)"),
    ("0612345678", "digits only"),
    ("+31612345678", "E.164"),
    ("+31 (0)6 1234 5678", "trunk zero in brackets"),
    ("+44 (0)20 7946 0958", "trunk zero in brackets (GB)"),
    ("(+31) 6 12345678", "+ right after ("),
    ("( +358) 123456789", "space between ( and + (real format)"),
    ("+(372) 123 4567", "+ then ( (real format)"),
    ("0031 6 12345678", "00 prefix"),
    ("030/1234567", "slash (DE)"),
    ("+43/12345/67-8", "slashes and dash (AT, real format)"),
    ("06.12.34.56.78", "dots (FR)"),
    ("+375 (12) 345–67–89", "en dash separators (BY, real format)"),
    ("+43 123 456 789 – 012", "en dash before a direct-dial suffix (AT, real format)"),
    ("+1 555 555 0100 ext. 12", "extension: ext."),
    ("+1 555 555 0100 ext 12", "extension: ext"),
    ("555-555-0100 x12", "extension: x"),
    ("555-555-0100 #12", "extension: #"),
    ("+1 555 555 0100, ext. 12", "comma before the extension"),
    ("+1 555 555 0100 Extension 12", "extension word, case-insensitive"),
    ("0221 1234567 DW 12", "German Durchwahl abbreviation (real data)"),
    ("+7 495 123-45-67 доб. 123", "Russian extension word (real data)"),
    ("01 23 45 67 89 poste 12", "French extension word (real data)"),
    ("02 1234567 int. 12", "Italian extension word (real data)"),
    ("+52 55 1234 5678 extensión 12", "Spanish extension word (real data)"),
    ("+94 12 3 456 789 Ext: 0123", "colon after the extension word (real data, LK)"),
    ("+48 12 345 67 89 wew. 012", "Polish extension word (real data)"),
    ("+7 (123) 456-78-90 вн. 1234", "Russian/Kazakh extension word (real data)"),
    ("02-123-4567 ต่อ 1", "Thai extension word (real data)"),
    ("02 123 4567 เบอร์ต่อ 105", "Thai extension word, long form (real data)"),
    ("07 1234 5678 ex 2", "extension: ex (real data, AU)"),
    ("123456789012+", "trailing + of right-to-left pages (real data: SA, IL, IR)"),
    ("123-45-6789012+", "trailing + with separators (real data)"),
    ("٠٦١٢٣٤٥٦٧٨", "Arabic-Indic digits"),
    ("۰۹۱۲ ۳۴۵ ۶۷۸۹", "Persian digits"),
    ("０６１２３４５６７８", "fullwidth digits"),
    ("＋３１　６　１２３４５６７８", "fullwidth plus and ideographic spaces"),
    ("06 12345678", "no-break space"),
    ("‪+31 6 12345678‬", "bidi embedding marks around a copied number (real data: ignored)"),
    ("+32 2 793 01 91 ‍", "trailing zero-width joiner (real data: ignored)"),
    ("06​12345678", "zero-width space (Cf: ignored)"),
    ("12345", "1-5 digits pass syntax (digit bounds are the fallback only)"),
    ("123", "too short only for the fallback"),
    ("0612345678\t", "tab is trimmed"),
    ("+31 6 1234 5678 9012 3456", "too long only for the fallback (18 digits)"),
    REFUSED,
    ("1-800-FLOWERS", "vanity number: letters are refused"),
    ("091-123-ELLA", "vanity number (real format)"),
    ("abc0612345678", "letters before"),
    ("06l2345678", "letter l for digit 1"),
    ("0612345678!!", "exclamation marks"),
    ("++31612345678", "double plus (real data: refused)"),
    ("+31 6 1234 +5678", "plus inside"),
    ("06 1234+5678", "plus inside"),
    ("+31 6 12345678+", "plus at both ends"),
    ("+31 612345678 / +31 698765432", "two numbers"),
    ("0612345678, 0698765432", "two numbers, comma"),
    ("0612345678; 0698765432", "two numbers, semicolon"),
    ("0612345678 of 0698765432", "two numbers, a word"),
    ("📞0612345678", "emoji"),
    ("☎ 0612345678", "telephone symbol (So)"),
    ("0612345678#", "# without extension digits"),
    ("x12", "extension without a number"),
    ("0612345678 ext", "extension word without digits"),
    ("0612345678 opción 2", "IVR option (not an extension word)"),
    ("Tel: 0612345678", "label in the value"),
    ("+31 6 12345678 (mobile)", "annotation"),
    ("*4000", "star short code"),
    ("jan@example.com", "an email address"),
    ("0612345678@example.com", "@ in a phone value"),
    ("<script>", "markup"),
    ("-", "no digit"),
    ("+", "no digit"),
    ("()", "no digit"),
    ("n/a", "letters"),
    ("06\t12345678", "tab inside"),
    ("0612345678\n0698765432", "line break inside"),
    ("[0612345678]", "square brackets"),
    ("0612345678~", "tilde"),
    ("0" * 65, "65 characters"),
]

URL = [
    # passes
    ("example.org", "bare domain"),
    ("www.example.org", "www"),
    ("https://example.org", "https"),
    ("HTTP://EXAMPLE.ORG/", "uppercase scheme and host"),
    ("http://example.org:8080/path?q=1#top", "port, path, query, fragment"),
    ("example.org/about", "path without scheme"),
    ("example.org:8443", "host and port without scheme"),
    ("https://example.org.", "trailing dot (FQDN)"),
    ("https://müller.de/über", "IDN host and non-ASCII path"),
    ("https://xn--mller-kva.de", "A-label host"),
    ("https://例え.jp/パス", "CJK"),
    ("https://example.org/a%20b", "percent-encoded"),
    ("https://example.org/@handle", "@ in the path passes syntax (never sent: §1)"),
    ("https://example.org/?mail=a@b.c", "@ in the query passes syntax (never sent)"),
    ("https://example.org/a|b{c}^d\\e", "other ASCII punctuation in the path"),
    ("https://example.local", "special-use name: shape passes (the API answers private_address)"),
    ("https://example.org:65535", "highest port"),
    REFUSED,
    ("mailto:jan@example.com", "mailto", "unsupported_scheme"),
    ("javascript:alert(1)", "javascript", "unsupported_scheme"),
    ("ftp://example.org", "ftp", "unsupported_scheme"),
    ("tel:+31612345678", "tel", "unsupported_scheme"),
    ("data:text/html,x", "data", "unsupported_scheme"),
    ("http:example.org", "http without //"),
    ("//example.org", "protocol-relative"),
    ("http://", "no host"),
    ("http:// www.example.org", "space after the scheme (real data)"),
    ("a b.com", "space in the host"),
    ("example.org/a b", "space in the path"),
    ("example.org example.com", "two URLs"),
    ("https://example.org/<x>", "angle brackets"),
    ('https://example.org/"onmouseover=x', "double quote"),
    ("https://example.org/`x`", "backtick"),
    ("example.org/<script>alert(1)</script>", "markup"),
    ("https://example.org/\x00", "NUL"),
    ("https://example.org/‮", "bidi override (Cf)"),
    ("https://example.org/​", "zero-width space (Cf)"),
    ("https://user@example.org", "userinfo"),
    ("jan@example.com", "an email address"),
    ("https://example.org:99999", "port out of range"),
    ("https://example.org:0", "port 0"),
    ("https://example.org:", "empty port"),
    ("www.example.org:", "trailing colon (real data)"),
    ("https://example.org:80a", "non-digit port"),
    ("localhost", "single label"),
    ("http://localhost:3000", "single label with port"),
    ("http://192.168.1.1", "IPv4 address"),
    ("https://8.8.8.8/", "public IPv4 address"),
    ("http://[::1]/", "IPv6 literal"),
    ("https://exa_mple.org", "underscore in the host"),
    ("https://-example.org", "leading hyphen"),
    ("https://example..org", "empty label"),
    ("https://.example.org", "empty first label (real data)"),
    ("https://example.org..", "two trailing dots"),
    ("https://example.c", "one-letter TLD"),
    ("https://3.5", "numbers"),
    ("v1.2", "version number"),
    ("https://%61.com", "percent in the host"),
    ("https://😀.com", "emoji host"),
    ("n/a", "no host shape"),
    ("https://example.org/" + "a" * 2029, "2049 characters"),
]
URL.insert(URL.index(REFUSED), ("https://example.org/" + "a" * 2028, "2048 characters"))


def main() -> int:
    vectors = []
    for typ, rows in (("email", EMAIL), ("phone", PHONE), ("url", URL)):
        refused = False
        for row in rows:
            if row is REFUSED:
                refused = True
                continue
            value, note = row[0], row[1]
            got = syntax.check(typ, value)
            want = (row[2] if len(row) > 2 else "syntax") if refused else None
            if got != want:
                raise SystemExit(f"{typ} {value!r} ({note}): expected {want}, got {got}")
            vectors.append({"type": typ, "input": value, "syntax": got,
                            "fallback": syntax.fallback(typ, value), "note": note})
    doc = {
        "$comment": "Generated by gen_syntax_vectors.py from syntax.py (README.md §2.1). "
                    "Every client and the API must give `syntax` for `input` (null: passes); "
                    "`fallback` is the result without an API answer.",
        "max_length": syntax.MAX_LEN,
        "phone_digits": {k: list(v) for k, v in syntax.PHONE_DIGITS.items()},
        "phone_extension_words": list(syntax.EXT_WORDS),
        "vectors": vectors,
    }
    text = json.dumps(doc, ensure_ascii=False, indent=1) + "\n"
    if "--check" in sys.argv:
        if OUT.read_text(encoding="utf-8") != text:
            print("syntax-vectors.json is out of date", file=sys.stderr)
            return 1
        return 0
    OUT.write_text(text, encoding="utf-8")
    counts = {t: [sum(1 for v in vectors if v["type"] == t and (v["syntax"] is None) == ok)
                  for ok in (True, False)] for t in ("email", "phone", "url")}
    print("wrote", OUT, "pass/refuse per type:", counts)
    return 0


if __name__ == "__main__":
    sys.exit(main())

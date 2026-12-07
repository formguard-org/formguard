#!/usr/bin/env python3
"""Differential corpus for the widget's IDNA/canonicalisation subset (src/idna.ts, src/spec.ts).

Runs the reference implementation (open/spec/gen_vectors.py canonical_email) over hand-picked
edge cases plus seeded random domains, writing test/fixtures/idna_cases.json. The widget test
(test/idna.test.ts) compares and lists any divergence; the known-divergence list there is the
documented subset gap. Usage: python3 test/gen_idna_cases.py
"""
import json, pathlib, random, sys

here = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent.parent / "spec"))
from gen_vectors import canonical_email  # noqa: E402

EDGE = [
    "under_score.com", "-lead.com", "trail-.com", "a--b.com", "ab--cd.com", "a..b.com", "1.2.3.4",
    "0x7f.1", "☃.net", "xn--n3h.net", "example.com.", "EXAMPLE.com", "ex!ample.com", "faß.de",
    "ｅｘａｍｐｌｅ.com", "a" * 63 + ".com", "a" * 64 + ".com", "xn--abc.com", "xn--mller-kva.de",
    "é.com", "exa‍mple.com", "日本。jp", "Ⅻ.com", "x́.com", "́x.com", "col·legi.cat",
    "co·legi.cat", "ex%41mple.com", "例え.テスト", "παράδειγμα.δοκιμή", "пример.рф", "مثال.إختبار",
    "xn--.com", "xn--a-.com", "XN--MLLER-KVA.DE", "ß.de", "ς.gr", "İstanbul.tr", "straße.de",
    "exa mple.com", "exa\tmple.com", "[1.2.3.4]", "localhost", "a.b.c.d.e.f", "😀.com", "xn--i-7iq.ws",
    "mañana.com", "ｍａñａｎａ.com", "x­.com", "a‌b.com", "abـc.com", "١٢٣.com",
    "١۲.com", "a·b.com", "l·l.com", "kK.com", "Ⅷ.com", "x.。", "example.com..",
    ".example.com", "a" * 50 + "." + "b" * 50 + "." + "c" * 50 + "." + "d" * 50 + "." + "e" * 50 + ".com",
    "ab〱.jp", "ア・イ.jp", "a・b.jp", "ゔ.jp", "ꥠ.kr", "가.kr",
]

POOL = list("abcxyz019-._") + ["é", "ü", "ß", "ø", "ı", "İ", "ﬁ", "Ω", "ω", "ж", "中", "ア", "ー", "·", "́",
                               "‍", "‌", "-", "—", "١", "۱", "א", "ب", "😀", "№", "™", "²", "Ａ", "．", "。", "%", "_", "∂"]


def main():
    rnd = random.Random(20261207)
    domains = list(EDGE)
    for _ in range(3000):
        labels = []
        for _ in range(rnd.randint(1, 3)):
            labels.append("".join(rnd.choice(POOL) for _ in range(rnd.randint(1, 8))))
        domains.append(".".join(labels) + rnd.choice([".com", ".de", ".jp", ""]))
    cases = []
    for d in domains:
        raw = "user@" + d
        c = canonical_email(raw)
        cases.append({"input": raw, "domain": c[0] if c else None})
    # local-part normalisation cases
    for local in ["Ａｂｃ", "émile", "ÉMILE", "İnci", "ΣΟΦΙΑ", "straße", "x+y+z", "+", "..", ".a.", "aİ"]:
        for dom in ["example.com", "gmail.com"]:
            raw = local + "@" + dom
            c = canonical_email(raw)
            cases.append({"input": raw, "domain": c[0] if c else None, "canonical": c[1] if c else None})
    out = here / "fixtures" / "idna_cases.json"
    out.write_text(json.dumps(cases, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print(f"wrote {out} ({len(cases)} cases)")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Generate testdata/v2.json: the shared cases every server SDK (PHP, Node, Python) runs.

Contract: open/spec/README.md §6 (token v2: `sd` site domain, optional `sk`, v=2 only), the
site-domain normalisation from §1, and §6 (2026-12-07 review fixes): each email entry carries
`d` = the domain the API checked (spec §2 step 3 form) and the verifier requires it to equal the
step-3 domain of the submitted address (reason `domain_mismatch`); `sd` is compared as-is (it
is already normalised; only the CONFIGURED site is normalised); a submitted email that is not
hashable never binds (binding/reason `unhashable` — the one-call helpers block it as `syntax` when the
token is valid, else fail_mode applies); an
entry binds only a field of exactly its type `t` (binding/reason `type_mismatch`, checked before the hash). The expectations below are
written from the contract, not computed by an SDK; hashes come from the reference implementation
open/spec/gen_vectors.py (so this generator does not depend on an SDK's state).

    python3 open/server-sdk/testdata/gen_v2.py           # write v2.json
    python3 open/server-sdk/testdata/gen_v2.py --check   # exit 1 when v2.json is out of date

The signing key is derived from a fixed seed, so the tokens (Ed25519 is deterministic) and the
file are reproducible. It is a test key: never use it anywhere else.
"""
import base64
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "spec"))

from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402

from gen_vectors import email_hash, value_hash  # noqa: E402

NOW = 1765100100
SEED = hashlib.sha256(b"formguard shared test key k1 - not secret").digest()
OTHER_SEED = hashlib.sha256(b"formguard shared test key - someone else").digest()


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def keypair(seed: bytes):
    k = Ed25519PrivateKey.from_private_bytes(seed)
    raw = k.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return k, b64(raw)


KEY, PUB = keypair(SEED)
OTHER, _ = keypair(OTHER_SEED)


def sign(payload: dict, key=KEY) -> str:
    body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
    return b64(body) + "." + b64(key.sign(body))


EMAIL = "First.Last+news@Gmail.com"
TEL = "+31 6 12345678"
FIELDS = [{"name": "your-email", "type": "email", "value": " firstlast@gmail.com "},
          {"name": "tel", "type": "phone", "value": " " + TEL + " "}]
ENTRIES = [{"n": "your-email", "t": "email", "h": email_hash(EMAIL), "d": "gmail.com", "s": "valid", "r": []},
           {"n": "tel", "t": "phone", "h": value_hash(TEL), "s": "valid", "r": []}]


def payload(**kw) -> dict:
    p = {"v": 2, "kid": "k1", "sd": "example.com", "iat": NOW - 100, "exp": NOW + 1700, "f": ENTRIES}
    for k, v in kw.items():
        if v is None:
            p.pop(k, None)
        else:
            p[k] = v
    return p


def case(name, token, *, site="example.com", site_key=None, fields=FIELDS, accepted=True, reason="ok",
         bindings=None, token_valid=None, now=NOW, accept=None):
    c = {"name": name, "site": site, "site_key": site_key, "now": now, "token": token, "fields": fields,
         "accepted": accepted, "reason": reason,
         "token_valid": accepted if token_valid is None else token_valid}
    if accept is not None:
        c["accept"] = accept
    if bindings is not None:
        c["bindings"] = bindings
    return c


BOTH_BOUND = {"your-email": "bound", "tel": "bound"}
tampered_p, tampered_s = sign(payload()).split(".")
tampered = b64(base64.urlsafe_b64decode(tampered_p + "==").replace(b'"s":"valid"', b'"s":"risky"', 1)) + "." + tampered_s
rejected = [dict(ENTRIES[0], s="invalid", r=["no_mx"]), ENTRIES[1]]
NO_D = {k: v for k, v in ENTRIES[0].items() if k != "d"}
IDN_ENTRY = {"n": "your-email", "t": "email", "h": email_hash("Jörg@Müller.de"), "d": "xn--mller-kva.de",
             "s": "valid", "r": []}

CONTACT_EMAIL = {"n": "contact", "t": "email", "h": email_hash("user@example.com"), "d": "example.com",
                 "s": "valid", "r": []}
URL_ENTRY = {"n": "website", "t": "url", "h": value_hash("https://example.org"), "s": "valid", "r": []}

TOKENS = [
    case("valid v2 token, no key configured", sign(payload()), bindings=BOTH_BOUND),
    case("configured site is normalised (case, one www., trailing dot)", sign(payload()), site=" WWW.Example.COM. "),
    case("token sd is compared as-is (already normalised by the API)", sign(payload(sd="www.EXAMPLE.com")),
         accepted=False, reason="site_mismatch"),
    case("configured site given as a URL", sign(payload()), site="https://www.example.com/contact?x=1"),
    case("subdomain is another site", sign(payload(sd="shop.example.com")), accepted=False, reason="site_mismatch"),
    case("only one leading www. is stripped", sign(payload(sd="www.www.example.com")), accepted=False,
         reason="site_mismatch"),
    case("parent domain is another site", sign(payload()), site="shop.example.com", accepted=False,
         reason="site_mismatch"),
    case("sd missing", sign(payload(sd=None)), accepted=False, reason="site_mismatch"),
    case("sd not a string", sign(payload(sd=["example.com"])), accepted=False, reason="site_mismatch"),
    case("IDN site configured in Unicode matches the A-label sd", sign(payload(sd="xn--mller-kva.de")),
         site="Müller.de"),
    case("token with sk, verifier without a key: accepted", sign(payload(sk="fg_pub_testsite0000000"))),
    case("key configured and equal", sign(payload(sk="fg_pub_testsite0000000")), site_key="fg_pub_testsite0000000"),
    case("key configured, token without sk", sign(payload()), site_key="fg_pub_testsite0000000", accepted=False,
         reason="site_key_mismatch"),
    case("key configured, other sk", sign(payload(sk="fg_pub_someoneelse00000")), site_key="fg_pub_testsite0000000",
         accepted=False, reason="site_key_mismatch"),
    case("site is checked before the key", sign(payload(sd="other.org", sk="fg_pub_someoneelse00000")),
         site_key="fg_pub_testsite0000000", accepted=False, reason="site_mismatch"),
    case("v1 is rejected", sign(payload(v=1, sk="fg_pub_testsite0000000")), accepted=False, reason="bad_version",
         token_valid=False),
    case("v3 is rejected", sign(payload(v=3)), accepted=False, reason="bad_version"),
    case("v as a string is rejected", sign(payload(v="2")), accepted=False, reason="bad_version"),
    case("expired (60 s skew)", sign(payload()), now=NOW + 1700 + 60, accepted=False, reason="expired"),
    case("still valid within the skew", sign(payload()), now=NOW + 1700 + 59),
    case("not yet valid", sign(payload(iat=NOW + 61)), accepted=False, reason="not_yet_valid"),
    case("tampered payload", tampered, accepted=False, reason="bad_signature"),
    case("signed by another key", sign(payload(), OTHER), accepted=False, reason="bad_signature"),
    case("unknown kid", sign(payload(kid="k9")), accepted=False, reason="unknown_kid"),
    case("malformed", "abc.def.ghi", accepted=False, reason="malformed"),
    case("value changed after the check", sign(payload()),
         fields=[dict(FIELDS[0], value="someone.else@gmail.com"), FIELDS[1]], accepted=False,
         reason="hash_mismatch", token_valid=True, bindings={"your-email": "hash_mismatch", "tel": "bound"}),
    case("field not in the token", sign(payload()),
         fields=FIELDS + [{"name": "website", "type": "url", "value": "https://example.org"}], accepted=False,
         reason="field_missing", token_valid=True),
    case("empty field needs no entry", sign(payload()),
         fields=FIELDS + [{"name": "website", "type": "url", "value": "  "}],
         bindings={"your-email": "bound", "tel": "bound", "website": "empty"}),
    case("email entry without d", sign(payload(f=[NO_D, ENTRIES[1]])), accepted=False, reason="domain_mismatch",
         token_valid=True, bindings={"your-email": "domain_mismatch", "tel": "bound"}),
    case("email entry with d not a string", sign(payload(f=[dict(ENTRIES[0], d=["gmail.com"]), ENTRIES[1]])),
         accepted=False, reason="domain_mismatch", token_valid=True),
    case("same hash, other domain checked (googlemail.com vs gmail.com)",
         sign(payload(f=[dict(ENTRIES[0], d="googlemail.com"), ENTRIES[1]])), accepted=False,
         reason="domain_mismatch", token_valid=True, bindings={"your-email": "domain_mismatch", "tel": "bound"}),
    case("API checked a good domain, hash is of an address at another domain",
         sign(payload(f=[dict(ENTRIES[0], h=email_hash("x@mailinator.com")), ENTRIES[1]])),
         fields=[dict(FIELDS[0], value="x@mailinator.com"), FIELDS[1]], accepted=False, reason="domain_mismatch",
         token_valid=True, bindings={"your-email": "domain_mismatch", "tel": "bound"}),
    case("d is compared with the step-3 domain of the submitted address (case, trailing dot)", sign(payload()),
         fields=[dict(FIELDS[0], value=" FirstLast@GMAIL.com. "), FIELDS[1]], bindings=BOTH_BOUND),
    case("IDN: d is the A-label", sign(payload(f=[IDN_ENTRY])),
         fields=[{"name": "your-email", "type": "email", "value": "Jörg@Müller.de"}],
         bindings={"your-email": "bound"}),
    case("hash mismatch wins over domain mismatch", sign(payload(f=[dict(ENTRIES[0], d="googlemail.com"),
                                                                      ENTRIES[1]])),
         fields=[dict(FIELDS[0], value="someone.else@gmail.com"), FIELDS[1]], accepted=False,
         reason="hash_mismatch", token_valid=True, bindings={"your-email": "hash_mismatch", "tel": "bound"}),
    case("submitted email not hashable", sign(payload()),
         fields=[dict(FIELDS[0], value="firstlast@"), FIELDS[1]], accepted=False, reason="unhashable",
         token_valid=True, bindings={"your-email": "unhashable", "tel": "bound"}),
    case("submitted email not hashable, even with an h=\"\" entry (old API)",
         sign(payload(f=[dict(ENTRIES[0], h="", s="invalid", r=["syntax"]), ENTRIES[1]])),
         fields=[dict(FIELDS[0], value="no-at-sign.example.com"), FIELDS[1]], accepted=False,
         reason="unhashable", token_valid=True, bindings={"your-email": "unhashable", "tel": "bound"}),
    # Type binding (spec §6): `t` must be exactly the type the site declares for the field,
    # checked before the hash. The 2026-12-07 Codex repro: a signed email verdict for "contact"
    # was accepted for a phone field of the same name holding the same text.
    case("email verdict submitted as a phone field (same name, same text)", sign(payload(f=[CONTACT_EMAIL])),
         fields=[{"name": "contact", "type": "phone", "value": "user@example.com"}], accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"contact": "type_mismatch"}),
    case("email verdict submitted as a URL field", sign(payload(f=[CONTACT_EMAIL])),
         fields=[{"name": "contact", "type": "url", "value": "user@example.com"}], accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"contact": "type_mismatch"}),
    case("the same email verdict is accepted for the email field it was made for", sign(payload(f=[CONTACT_EMAIL])),
         fields=[{"name": "contact", "type": "email", "value": "user@example.com"}],
         bindings={"contact": "bound"}),
    case("phone verdict submitted as a URL field (phone and URL share the value hash)",
         sign(payload(f=[ENTRIES[0], dict(ENTRIES[1], n="contact")])),
         fields=[FIELDS[0], {"name": "contact", "type": "url", "value": TEL}], accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"your-email": "bound", "contact": "type_mismatch"}),
    case("URL verdict submitted as a phone field", sign(payload(f=[URL_ENTRY])),
         fields=[{"name": "website", "type": "phone", "value": "https://example.org"}], accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"website": "type_mismatch"}),
    case("phone verdict submitted as an email field", sign(payload(f=[ENTRIES[0], dict(ENTRIES[1], n="contact")])),
         fields=[FIELDS[0], {"name": "contact", "type": "email", "value": "x@example.org"}], accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"your-email": "bound", "contact": "type_mismatch"}),
    case("type is checked before the hash", sign(payload(f=[ENTRIES[0], dict(ENTRIES[1], t="url")])),
         fields=[FIELDS[0], dict(FIELDS[1], value="+31 6 99999999")], accepted=False, reason="type_mismatch",
         token_valid=True, bindings={"your-email": "bound", "tel": "type_mismatch"}),
    case("entry without t", sign(payload(f=[ENTRIES[0], {k: v for k, v in ENTRIES[1].items() if k != "t"}])),
         accepted=False, reason="type_mismatch", token_valid=True,
         bindings={"your-email": "bound", "tel": "type_mismatch"}),
    case("t is compared exactly (no case folding, no aliases)",
         sign(payload(f=[dict(ENTRIES[0], t="Email"), dict(ENTRIES[1], t="tel")])), accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"your-email": "type_mismatch", "tel": "type_mismatch"}),
    case("t not a string", sign(payload(f=[ENTRIES[0], dict(ENTRIES[1], t=["phone"])])), accepted=False,
         reason="type_mismatch", token_valid=True, bindings={"your-email": "bound", "tel": "type_mismatch"}),
    case("two entries with the field's name: the one of the declared type binds",
         sign(payload(f=[dict(ENTRIES[1], t="url"), ENTRIES[0], ENTRIES[1]])), bindings=BOTH_BOUND),
    case("two entries with the field's name, neither binds: the furthest step is reported",
         sign(payload(f=[ENTRIES[0], ENTRIES[1], dict(ENTRIES[1], t="url")])),
         fields=[FIELDS[0], dict(FIELDS[1], value="+31 6 99999999")], accepted=False, reason="hash_mismatch",
         token_valid=True, bindings={"your-email": "bound", "tel": "hash_mismatch"}),
    case("API invalid with the default accepted statuses", sign(payload(f=rejected)), accepted=False,
         reason="status_rejected", token_valid=True),
    case("API invalid when the caller accepts every status", sign(payload(f=rejected)),
         accept=["valid", "invalid", "risky", "unknown"]),
]

# Site domain normalisation (configured value and token `sd`): trim, URL -> host, lowercase,
# drop port and one trailing dot, strip ONE leading "www.", IDNA A-label.
SITES = [
    ["example.com", "example.com"],
    ["Example.COM", "example.com"],
    ["www.example.com", "example.com"],
    ["WWW.Example.com.", "example.com"],
    ["www.www.example.com", "www.example.com"],
    ["wwwexample.com", "wwwexample.com"],
    ["www.", "www"],
    [" https://www.example.com/contact?a=b ", "example.com"],
    ["http://user@example.com:8080/", "example.com"],
    ["example.com:8080", "example.com"],
    ["example.com/path", "example.com"],
    ["müller.de", "xn--mller-kva.de"],
    ["www.MÜLLER.de", "xn--mller-kva.de"],
    ["xn--mller-kva.de", "xn--mller-kva.de"],
    ["", ""],
    ["   ", ""],
]

DOC = {
    "$comment": "Generated by gen_v2.py from open/spec/README.md; shared by the PHP, Node and Python SDK tests. Do not edit.",
    "keys": {"v": 1, "alg": "Ed25519", "keys": {"k1": PUB}},
    "now": NOW,
    "tokens": TOKENS,
    "sites": SITES,
}

if __name__ == "__main__":
    out = HERE / "v2.json"
    text = json.dumps(DOC, ensure_ascii=False, indent=1) + "\n"
    if "--check" in sys.argv:
        if not out.exists() or out.read_text("utf-8") != text:
            print("testdata/v2.json is out of date: run python3 open/server-sdk/testdata/gen_v2.py")
            sys.exit(1)
        print("testdata/v2.json is up to date")
    else:
        out.write_text(text, "utf-8")
        print(f"wrote {out}")

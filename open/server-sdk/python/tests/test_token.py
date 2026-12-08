"""Port of open/server-sdk/php/tests/TokenTest.php, plus KeyStore behaviour."""
import json

import pytest

from formguard_verify import KeySet, KeyStore, Verifier, b64url_decode, b64url_encode, email_hash, value_hash

SITE = "example.com"
KEY = "fg_pub_testsite0000000"
NOW = 1765100100


def payload(**override):
    p = {"v": 2, "kid": "k1", "sd": SITE, "iat": NOW - 100, "exp": NOW + 1700, "f": [
        {"n": "your-email", "t": "email", "h": email_hash("First.Last@Gmail.com"), "d": "gmail.com", "s": "valid",
         "r": []},
        {"n": "tel", "t": "phone", "h": value_hash("+31 6 12345678"), "s": "valid", "r": []},
    ]}
    p.update(override)
    return p


@pytest.fixture
def verifier(key):
    return lambda now=NOW: Verifier(KeySet({"k1": key.x}), SITE, clock=lambda: now)


def fields(email="firstlast+x@gmail.com", tel=" +31 6 12345678 "):
    return [{"name": "your-email", "type": "email", "value": email},
            {"name": "tel", "type": "phone", "value": tel}]


def test_valid(key, verifier):
    r = verifier().verify(key.sign(payload()), fields())
    assert r.accepted and r.reason == "ok"
    assert r.field("your-email").binding == "bound"
    assert r.field("tel").status == "valid"


def test_tuple_fields(key, verifier):
    assert verifier().verify(key.sign(payload()), [("your-email", "email", "First.Last@gmail.com")]).accepted


def test_expired(key, verifier):
    tok = key.sign(payload())
    assert verifier(NOW + 1700 + 60).verify(tok, fields()).reason == "expired"
    assert verifier(NOW + 1700 + 59).verify(tok, fields()).accepted


def test_not_yet_valid(key, verifier):
    assert verifier().verify(key.sign(payload(iat=NOW + 61)), fields()).reason == "not_yet_valid"
    assert verifier().verify(key.sign(payload(iat=NOW + 60)), fields()).accepted


def test_wrong_site(key, verifier):
    r = verifier().verify(key.sign(payload(sd="other.example")), fields())
    assert not r.accepted and r.reason == "site_mismatch" and not r.token_valid()
    # sd is already a site domain: compared as-is, only the configured value is normalised
    assert verifier().verify(key.sign(payload(sd="WWW.Example.com")), fields()).reason == "site_mismatch"
    assert Verifier(KeySet({"k1": key.x}), "WWW.Example.com.", clock=lambda: NOW).verify(
        key.sign(payload()), fields()).accepted


def test_site_key_optional(key):
    with_key = Verifier(KeySet({"k1": key.x}), "www.example.com", site_key=KEY, clock=lambda: NOW)
    assert with_key.verify(key.sign(payload(sk=KEY)), fields()).accepted
    r = with_key.verify(key.sign(payload(sk="fg_pub_someoneelse")), fields())
    assert not r.accepted and r.reason == "site_key_mismatch" and not r.token_valid()
    assert with_key.verify(key.sign(payload()), fields()).reason == "site_key_mismatch"
    no_key = Verifier(KeySet({"k1": key.x}), SITE, clock=lambda: NOW)
    assert no_key.verify(key.sign(payload(sk="fg_pub_someoneelse")), fields()).accepted


def test_tampered_payload(key, verifier):
    p, s = key.sign(payload()).split(".")
    js = b64url_decode(p).decode().replace('"s":"valid"', '"s":"risky"', 1)
    assert "risky" in js
    assert verifier().verify(b64url_encode(js.encode()) + "." + s, fields()).reason == "bad_signature"
    other = b64url_encode(json.dumps(payload(exp=NOW + 99999)).encode())
    assert verifier().verify(other + "." + s, fields()).reason == "bad_signature"


def test_tampered_signature(key, verifier):
    p, s = key.sign(payload()).split(".")
    sig = bytearray(b64url_decode(s))
    sig[10] ^= 1
    assert verifier().verify(p + "." + b64url_encode(bytes(sig)), fields()).reason == "bad_signature"


def test_other_key(new_key, verifier):
    assert verifier().verify(new_key().sign(payload()), fields()).reason == "bad_signature"


def test_hash_mismatch(key, verifier):
    r = verifier().verify(key.sign(payload()), fields("someone.else@gmail.com"))
    assert not r.accepted and r.reason == "hash_mismatch" and r.token_valid()
    assert r.field("your-email").binding == "hash_mismatch"
    assert r.field("tel").binding == "bound"


def test_field_missing(key, verifier):
    f = fields() + [{"name": "website", "type": "url", "value": "https://example.org"}]
    assert verifier().verify(key.sign(payload()), f).reason == "field_missing"


def test_empty_field_needs_no_entry(key, verifier):
    f = fields() + [{"name": "website", "type": "url", "value": "  "}]
    r = verifier().verify(key.sign(payload()), f)
    assert r.accepted, r.reason
    assert r.field("website").binding == "empty"


def test_unknown_kid(key, verifier):
    assert verifier().verify(key.sign(payload(kid="k9")), fields()).reason == "unknown_kid"


def test_status_rules(key, verifier):
    p = payload()
    p["f"][0]["s"], p["f"][0]["r"] = "invalid", ["no_mx"]
    r = verifier().verify(key.sign(p), fields())
    assert not r.accepted and r.reason == "status_rejected"
    assert r.field("your-email").reasons == ["no_mx"]
    p["f"][0]["s"] = "unknown"
    assert verifier().verify(key.sign(p), fields(), ["valid"]).accepted
    p["f"][0]["s"] = "risky"
    assert not verifier().verify(key.sign(p), fields()).accepted
    assert verifier().verify(key.sign(p), fields(), ["valid", "risky"]).accepted


def test_bad_version(key, verifier):
    assert verifier().verify(key.sign(payload(v=1)), fields()).reason == "bad_version"
    assert verifier().verify(key.sign(payload(v=True)), fields()).reason == "bad_version"


def test_malformed(key, verifier):
    v = verifier()
    for tok in ["", "abc", "a.b.c", "!!!.###", b64url_encode(b"{}") + "." + b64url_encode(b"short"),
                b64url_encode(b"not json") + "." + b64url_encode(bytes(64)), "x" * 16385 + ".y"]:
        assert v.verify(tok, fields()).reason == "malformed", tok[:40]
    assert v.verify(key.sign(payload(iat="yesterday")), fields()).reason == "malformed"
    assert v.verify(key.sign(payload(f="nope")), fields()).reason == "malformed"


def test_unhashable_email_never_binds(key, verifier):
    r = verifier().verify(key.sign(payload()), fields("not-an-email"))
    assert r.field("your-email").binding == "unhashable"
    assert not r.accepted and r.reason == "unhashable" and r.token_valid()
    p = payload()
    p["f"][0].update(h="", s="valid")
    assert verifier().verify(key.sign(p), fields("a@")).reason == "unhashable"


def test_idn_email_binds(key, verifier):
    p = payload()
    p["f"][0]["h"], p["f"][0]["d"] = email_hash("jörg@müller.de"), "xn--mller-kva.de"
    assert verifier().verify(key.sign(p), fields("JÖRG@MÜLLER.DE")).field("your-email").binding == "bound"
    p["f"][0]["d"] = "müller.de"
    assert verifier().verify(key.sign(p), fields("JÖRG@MÜLLER.DE")).field("your-email").binding == "domain_mismatch"


def test_email_domain_binding(key, verifier):
    """The token binds the domain the API checked (spec §2 step 3)."""
    # googlemail.com and gmail.com addresses share a hash, but the API checked another domain
    r = verifier().verify(key.sign(payload()), fields("firstlast@googlemail.com"))
    assert (r.accepted, r.reason, r.field("your-email").binding) == (False, "domain_mismatch", "domain_mismatch")
    p = payload()
    del p["f"][0]["d"]
    assert verifier().verify(key.sign(p), fields()).reason == "domain_mismatch"
    p["f"][0]["d"] = None
    assert verifier().verify(key.sign(p), fields()).reason == "domain_mismatch"
    p["f"][0]["d"] = "GMAIL.com"
    assert verifier().verify(key.sign(p), fields()).accepted
    # a valid entry for another address does not help
    assert verifier().verify(key.sign(payload()), fields("x@mailinator.com")).reason == "hash_mismatch"


def test_key_set_document(key):
    doc = {"v": 1, "alg": "Ed25519", "keys": {"k1": key.x, "k2": key.x}}
    s = KeySet.from_json(json.dumps(doc))
    assert s.get("k1") == key.raw and s.get("k2")
    assert KeySet.from_json(json.dumps({"k1": key.x})).is_empty(), "bare map is not the spec shape"
    assert KeySet.from_json(json.dumps({**doc, "v": 2})).is_empty()
    assert KeySet.from_json(json.dumps({**doc, "alg": "RS256"})).is_empty()
    assert KeySet.from_json('{"v":1,"alg":"Ed25519","keys":{"k1":"tooshort"}}').is_empty()
    assert KeySet.from_json("nonsense").is_empty()
    assert KeySet.from_json(s.to_document()).to_dict() == s.to_dict()


class FakeFetch:
    def __init__(self, docs):
        self.docs, self.calls = list(docs), []

    def __call__(self, url, timeout):
        self.calls.append(url)
        d = self.docs.pop(0) if len(self.docs) > 1 else self.docs[0]
        return None if d is None else json.dumps(d)


def test_keystore_cache_and_rate_limit(key, new_key):
    now = [1000.0]
    k2 = new_key()
    doc1 = {"v": 1, "alg": "Ed25519", "keys": {"k1": key.x}}
    doc2 = {"v": 1, "alg": "Ed25519", "keys": {"k1": key.x, "k2": k2.x}}
    f = FakeFetch([doc1, doc2, None, doc2])
    store = KeyStore("https://api.example/", fetch=f, now=lambda: now[0])
    assert store.key_set().get("k1")
    assert f.calls == ["https://api.example/v1/keys.json"]
    store.key_set()
    assert len(f.calls) == 1, "cached"
    assert store.refresh() is None, "rate-limited right after the first fetch"
    now[0] += 600
    assert store.refresh().get("k2")
    now[0] += 86400
    assert store.key_set().get("k2"), "stale + API down: old keys kept"
    assert len(f.calls) == 3
    store.key_set()
    assert len(f.calls) == 3, "failure is rate-limited too"


def test_keystore_external_cache(key):
    doc = {"v": 1, "alg": "Ed25519", "keys": {"k1": key.x}}

    class Cache:
        stored = None

        def get(self):
            return self.stored

        def set(self, text, ttl):
            assert ttl == 86400
            self.stored = text

    c = Cache()
    f = FakeFetch([doc])
    KeyStore(fetch=f, cache=c).key_set()
    assert len(f.calls) == 1 and c.stored
    f2 = FakeFetch([doc])
    assert KeyStore(fetch=f2, cache=c).key_set().get("k1")
    assert f2.calls == []


def test_keystore_network_error_is_swallowed():
    def boom(url, timeout):
        raise OSError("down")
    assert KeyStore(fetch=boom).key_set().is_empty()


def test_phone_country(key, verifier):
    """Token `c` (spec §6, 2026-12-08): the phone number's country, exposed as `country`."""
    p = payload()
    p["f"][1]["c"] = "NL"
    r = verifier().verify(key.sign(p), fields())
    assert r.field("tel").country == "NL" and r.field("your-email").country is None
    # absent (older API) or malformed: None; never on another type
    assert verifier().verify(key.sign(payload()), fields()).field("tel").country is None
    for bad in ("nl", "NLD", 31, None):
        p = payload()
        p["f"][1]["c"] = bad
        assert verifier().verify(key.sign(p), fields()).field("tel").country is None
    p = payload()
    p["f"][0]["c"] = "NL"
    assert verifier().verify(key.sign(p), fields()).field("your-email").country is None

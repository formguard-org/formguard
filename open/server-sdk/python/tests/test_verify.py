"""High-level verify(): local checks + token + Policy + fail_mode (mirrors the WordPress
plugin's Engine::check_field, open/wordpress/formguard/includes/Engine.php), and the Django mixin."""
import json

import pytest

from formguard_verify import KeySet, KeyStore, Lists, check_fields, email_hash, value_hash, verify
from formguard_verify.django import FormGuardMixin

from .conftest import FIXTURE_LISTS

SITE = "fg_pub_testsite0000000"
NOW = 1765100100
LISTS = Lists.from_directory(FIXTURE_LISTS)


@pytest.fixture
def doc(key):
    return {"v": 1, "alg": "Ed25519", "keys": {"k1": key.x}}


@pytest.fixture
def base(doc):
    return {"keys": doc, "lists": LISTS, "clock": lambda: NOW}


def tok(key, entries, **override):
    p = {"v": 1, "kid": "k1", "sk": SITE, "iat": NOW, "exp": NOW + 1800, "f": entries}
    p.update(override)
    return key.sign(p)


def entry(value, status="valid", reasons=(), name="email"):
    return {"n": name, "t": "email", "h": email_hash(value), "s": status, "r": list(reasons)}


def email(v):
    return {"name": "email", "type": "email", "value": v}


def test_bound_valid(key, base):
    d = verify(tok(key, [entry("a@company.org")]), [email("a@company.org")], SITE, **base)
    assert d.accepted and d.token.valid
    assert d.field("email").source == "api" and d.field("email").binding == "bound"


def test_api_invalid(key, base):
    d = verify(tok(key, [entry("a@company.org", "invalid", ["no_mx"])]), [email("a@company.org")], SITE, **base)
    assert not d.accepted
    assert d.reasons == [{"field": "email", "reason": "no_mx"}]
    assert "can’t receive email" in d.field("email").message
    assert "email" in d.errors


def test_site_rules_win(key, base):
    t = tok(key, [entry("a@gmail.com", "risky", ["free_provider"])])
    assert verify(t, [email("a@gmail.com")], SITE, **base).accepted
    d = verify(t, [email("a@gmail.com")], SITE, rules={"block_free": True}, **base)
    assert d.field("email").blocking == ["free_provider"]


def test_unknown_never_blocks(key, base):
    t = tok(key, [entry("a@company.org", "unknown")])
    assert verify(t, [email("a@company.org")], SITE, fail_mode="closed", **base).accepted


def test_no_token_fail_modes(base):
    d = verify("", [email("a@company.org")], SITE, **base)
    assert d.accepted and d.token.reason == "absent"
    d = verify(None, [email("a@company.org")], SITE, fail_mode="closed", **base)
    assert not d.accepted and d.field("email").blocking == ["unverified"]
    assert "submit again" in d.field("email").message
    assert verify("", [email("x@mailinator.com")], SITE, **base).field("email").blocking == ["disposable"]


def test_bad_tokens_fall_back(key, base):
    good = tok(key, [entry("a@company.org")])
    bad = [good[:-2] + ("BA" if good.endswith("AA") else "AA"),
           tok(key, [entry("a@company.org")], exp=NOW - 3600, iat=NOW - 5400),
           tok(key, [entry("a@company.org")], sk="fg_pub_other")]
    for t in bad:
        assert verify(t, [email("a@company.org")], SITE, **base).accepted
        d = verify(t, [email("a@company.org")], SITE, fail_mode="closed", **base)
        assert not d.accepted and not d.token.valid


def test_hash_mismatch_is_unverified(key, base):
    d = verify(tok(key, [entry("a@company.org")]), [email("b@company.org")], SITE, fail_mode="closed", **base)
    assert d.field("email").binding == "hash_mismatch"
    assert d.field("email").blocking == ["unverified"]


def test_unhashable_email(key, base):
    d = verify("", [email("a@under_score.com")], SITE, fail_mode="closed", **base)
    assert d.field("email").blocking == ["syntax"]
    d = verify(tok(key, []), [email("not an email")], SITE, fail_mode="closed", **base)
    assert d.field("email").binding == "unhashable" and d.field("email").blocking == ["syntax"]


def test_typo_first_with_full_suggestion():
    d = check_fields([email("john@gmial.com")], lists=LISTS)
    f = d.field("email")
    assert f.blocking[0] == "typo_suspected" and f.suggestion == "john@gmail.com"
    assert "Did you mean john@gmail.com?" in f.message


def test_empty_fields_pass():
    d = check_fields([email("  "), ("tel", "phone", "")], lists=LISTS)
    assert d.accepted and d.field("tel").source == "empty"


def test_phone_url_binding(key, doc):
    t = tok(key, [{"n": "tel", "t": "phone", "h": value_hash("+31 6 12345678"), "s": "risky", "r": ["voip"]},
                  {"n": "site", "t": "url", "h": value_hash("example.org"), "s": "valid", "r": []}])
    f = [("tel", "phone", " +31 6 12345678"), ("site", "url", "example.org ")]
    keys = KeySet.from_json(doc)
    assert verify(t, f, SITE, keys=keys, lists=LISTS, clock=lambda: NOW).accepted
    d = verify(t, f, SITE, keys=keys, lists=LISTS, clock=lambda: NOW, rules={"block_voip": True})
    assert d.reasons == [{"field": "tel", "reason": "voip"}]


def test_unknown_kid_refetch(key, new_key):
    k2 = new_key()
    calls = []

    def fetch(url, timeout):
        calls.append(url)
        keys = {"k1": key.x} if len(calls) == 1 else {"k1": key.x, "k2": k2.x}
        return json.dumps({"v": 1, "alg": "Ed25519", "keys": keys})

    store = KeyStore(fetch=fetch, refresh_interval=0)
    t = k2.sign({"v": 1, "kid": "k2", "sk": SITE, "iat": NOW, "exp": NOW + 1800, "f": [entry("a@company.org")]})
    d = verify(t, [email("a@company.org")], SITE, keys=store, lists=LISTS, clock=lambda: NOW)
    assert d.token.valid and len(calls) == 2


class FakeBaseForm:
    """Just the parts of django.forms.Form the mixin uses."""

    def __init__(self, data, prefix=None):
        self.data, self.prefix, self.errors = data, prefix, {}

    def add_prefix(self, name):
        return f"{self.prefix}-{name}" if self.prefix else name

    def add_error(self, name, msg):
        self.errors.setdefault(name, []).append(msg)

    def clean(self):
        return {"cleaned": True}


def test_django_mixin(key, doc):
    class ContactForm(FormGuardMixin, FakeBaseForm):
        formguard_fields = {"email": "email", "phone": "phone"}
        formguard_site_key = SITE
        formguard_options = {"keys": doc, "lists": LISTS, "clock": lambda: NOW}

    t = tok(key, [entry("a@company.org")])
    f = ContactForm({"email": "a@company.org", "phone": "", "formguard_token": t})
    assert f.clean() == {"cleaned": True}
    assert f.errors == {} and f.formguard_decision.token.valid

    f = ContactForm({"email": "x@mailinator.com", "phone": "12"})
    f.clean()
    assert set(f.errors) == {"email", "phone"}
    assert "temporary inbox" in f.errors["email"][0]

    class Closed(ContactForm):
        formguard_options = {"keys": doc, "lists": LISTS, "clock": lambda: NOW, "fail_mode": "closed"}

    f = Closed({"p-email": "a@company.org"}, prefix="p")
    f.clean()
    assert f.errors["email"][0].startswith("We couldn’t check this field yet")

"""High-level verify()/verify_form(): §2.1 value syntax first, then token v2 + Policy + fail_mode
(open/spec/README.md §6, §7), the Django mixin, and the shared cases in open/server-sdk/testdata/v2.json
(also run by the PHP and Node SDKs)."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

from formguard_verify import Policy, canonical_email, site_domain
from formguard_verify import KeySet, KeyStore, Verifier, email_hash, normalize_site, value_hash, verify, verify_form
from formguard_verify.django import FormGuardMixin

SITE = "example.com"
NOW = 1765100100
TESTDATA = Path(__file__).resolve().parents[2] / "testdata"
V2 = json.loads((TESTDATA / "v2.json").read_text("utf-8"))
SPEC = json.loads((Path(__file__).resolve().parents[3] / "spec" / "vectors.json").read_text("utf-8"))


@pytest.fixture
def doc(key):
    return {"v": 1, "alg": "Ed25519", "keys": {"k1": key.x}}


@pytest.fixture
def base(doc):
    return {"keys": doc, "clock": lambda: NOW}


def tok(key, entries, **override):
    p = {"v": 2, "kid": "k1", "sd": SITE, "iat": NOW, "exp": NOW + 1800, "f": entries}
    p.update(override)
    return key.sign(p)


def entry(value, status="valid", reasons=(), name="email"):
    return {"n": name, "t": "email", "h": email_hash(value), "d": canonical_email(value).domain, "s": status,
            "r": list(reasons)}


def email(v):
    return {"name": "email", "type": "email", "value": v}


# ------------------------------------------------------------ shared cases


@pytest.mark.parametrize("c", V2["tokens"], ids=lambda c: c["name"])
def test_shared_token(c):
    v = Verifier(KeySet.from_json(V2["keys"]), c["site"], site_key=c["site_key"], clock=lambda: c["now"])
    r = v.verify(c["token"], c["fields"], c.get("accept", ("valid", "unknown")))
    assert (r.accepted, r.reason, r.token_valid()) == (c["accepted"], c["reason"], c["token_valid"])
    for name, binding in (c.get("bindings") or {}).items():
        assert r.field(name).binding == binding


@pytest.mark.parametrize("raw,want", V2["sites"], ids=repr)
def test_shared_site(raw, want):
    assert normalize_site(raw) == want


@pytest.mark.parametrize("v", SPEC["sites"], ids=lambda v: repr(v["input"]))
def test_spec_site(v):
    assert site_domain(v["input"]) == v["site_domain"]
    assert normalize_site(v["input"]) == (v["site_domain"] or "")


def test_shared_file_is_current():
    r = subprocess.run([sys.executable, str(TESTDATA / "gen_v2.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


# ------------------------------------------------------------ verify()


def test_bound_valid(key, base):
    d = verify(tok(key, [entry("a@company.org")]), [email("a@company.org")], SITE, **base)
    assert d.accepted and d.token.valid
    assert d.field("email").source == "api" and d.field("email").binding == "bound"


def test_api_invalid_blocks_with_message(key, base):
    d = verify(tok(key, [entry("a@company.org", "invalid", ["no_mx"])]), [email("a@company.org")], SITE, **base)
    assert d.blocked and d.reasons == [{"field": "email", "reason": "no_mx"}]
    assert "can’t receive email" in d.field("email").message
    assert d.errors == {"email": d.field("email").message}
    d = verify(tok(key, [entry("a@company.org", "invalid", ["no_mx"])]), [email("a@company.org")], SITE,
               lang="nl-BE", **base)
    assert d.field("email").message.startswith("Op dit adres")


def test_site_rules_win(key, base):
    t = tok(key, [entry("a@info.org", "risky", ["parked_domain"])])
    assert verify(t, [email("a@info.org")], SITE, **base).accepted
    d = verify(t, [email("a@info.org")], SITE, rules={"block_parked": True}, **base)
    assert d.field("email").blocking == ["parked_domain"]
    t = tok(key, [entry("a@gmail.com", "valid", ["free_provider"])])
    assert verify(t, [email("a@gmail.com")], SITE, rules={"block_free": True}, **base).accepted
    t = tok(key, [entry("a@mailinator.com", "invalid", ["disposable"])])
    assert verify(t, [email("a@mailinator.com")], SITE, **base).field("email").blocking == ["disposable"]
    t = tok(key, [entry("a@gmial.com", "risky", ["typo_suspected"])])
    assert verify(t, [email("a@gmial.com")], SITE, **base).field("email").blocking == ["typo_suspected"]
    assert verify(t, [email("a@gmial.com")], SITE, rules={"block_typos": False}, **base).accepted


def test_unknown_never_blocks(key, base):
    t = tok(key, [entry("a@company.org", "unknown")])
    assert verify(t, [email("a@company.org")], SITE, fail_mode="closed", **base).accepted


def test_no_token_fail_modes(base):
    d = verify("", [email("a@company.org")], SITE, **base)
    assert d.accepted and d.token.reason == "absent" and d.field("email").source == "none"
    d = verify("", [email("x@mailinator.com")], SITE, **base)
    assert d.accepted, "no local checks: without a token nothing is judged"
    d = verify(None, [email("a@company.org")], SITE, fail_mode="closed", **base)
    assert not d.accepted and d.field("email").blocking == ["unverified"]
    assert "submit again" in d.field("email").message


@pytest.mark.parametrize("override", [{"exp": NOW - 3600, "iat": NOW - 5400}, {"sd": "other.example"}, {"v": 1}])
def test_bad_tokens_fall_back(key, base, override):
    t = tok(key, [entry("a@company.org")], **override)
    assert verify(t, [email("a@company.org")], SITE, **base).accepted
    d = verify(t, [email("a@company.org")], SITE, fail_mode="closed", **base)
    assert not d.accepted and not d.token.valid


def test_hash_mismatch_is_unverified(key, base):
    d = verify(tok(key, [entry("a@company.org")]), [email("b@company.org")], SITE, fail_mode="closed", **base)
    assert d.field("email").binding == "hash_mismatch"
    assert d.field("email").blocking == ["unverified"]


@pytest.mark.parametrize("mode", ["open", "closed"])
def test_unhashable_email_passing_syntax_is_fail_mode(key, base, mode):
    """§2.1 passes, IDNA (§2) fails: no verdict (unhashable), fail_mode decides — never syntax."""
    addr = "jan@xn--zz.com"
    assert email_hash(addr) is None
    for t in (tok(key, []), "", None, "garbage"):
        d = verify(t, [email(addr)], SITE, fail_mode=mode, **base)
        assert d.blocked == (mode == "closed")
        assert d.field("email").blocking == (["unverified"] if mode == "closed" else [])
        assert d.field("email").source == "none"
    # even an (old-API) entry with h="" and status valid does not bind it
    bad = {"n": "email", "t": "email", "h": "", "d": "", "s": "valid", "r": []}
    d = verify(tok(key, [bad]), [email(addr)], SITE, fail_mode=mode, **base)
    assert d.field("email").binding == "unhashable" and d.field("email").source == "none"


# ------------------------------------------------------------ §2.1 value syntax (spec §6 step 3, first)

JUNK = "jan<script>@example.com"  # hashable: the API (domain + hash) would not notice


@pytest.mark.parametrize("mode", ["open", "closed"])
def test_junk_local_part_with_valid_token_blocks_syntax(key, base, mode):
    assert email_hash(JUNK) is not None
    d = verify(tok(key, [entry(JUNK)]), [email(JUNK)], SITE, fail_mode=mode, **base)
    assert d.token.valid and d.field("email").binding == "bound"
    assert d.blocked and d.reasons == [{"field": "email", "reason": "syntax"}]
    assert (d.field("email").source, d.field("email").status) == ("local", "invalid")
    assert d.errors["email"]


def test_junk_local_part_without_token_blocks_syntax(base):
    for t in ("", None, "garbage"):
        d = verify(t, [email(JUNK)], SITE, fail_mode="open", **base)
        assert d.blocked and d.reasons == [{"field": "email", "reason": "syntax"}]
    # verify_form with declared fields and no token at all (direct POST)
    d = verify_form({"email": "a@", "phone": "12", "site": "javascript:alert(1)"}, SITE,
                    fields={"email": "email", "phone": "phone", "site": "url"}, **base)
    assert d.reasons == [{"field": "email", "reason": "syntax"}, {"field": "phone", "reason": "too_short"},
                         {"field": "site", "reason": "unsupported_scheme"}]


def test_valid_address_without_token_passes(base):
    d = verify("", [email("jan@example.com"), {"name": "tel", "type": "phone", "value": "+31 6 1234 5678"}], SITE,
               fail_mode="open", **base)
    assert d.accepted and d.field("email").source == "none"


def test_fallback_bounds_only_without_valid_token(key, base):
    tel = {"name": "tel", "type": "phone", "value": "123"}
    t = tok(key, [{"n": "tel", "t": "phone", "h": value_hash("123"), "s": "valid", "r": []}])
    assert verify(t, [tel], SITE, **base).accepted
    assert verify("", [tel], SITE, **base).reasons == [{"field": "tel", "reason": "too_short"}]


def test_fallback_bounds_per_field_when_token_does_not_bind_it(key, base):
    tel = {"name": "tel", "type": "phone", "value": "123"}
    d = verify(tok(key, [entry("jan@example.com")]), [email("jan@example.com"), tel], SITE, **base)
    assert d.token.valid and d.field("tel").binding == "missing"
    assert d.reasons == [{"field": "tel", "reason": "too_short"}]
    other = tok(key, [{"n": "tel", "t": "phone", "h": value_hash("+31 6 1234 5678"), "s": "valid", "r": []}])
    d = verify(other, [tel], SITE, **base)
    assert d.field("tel").binding == "hash_mismatch"
    assert d.reasons == [{"field": "tel", "reason": "too_short"}]


def test_django_mixin_checks_syntax_without_token(doc):
    class ContactForm(FormGuardMixin, FakeBaseForm):
        formguard_fields = {"email": "email"}
        formguard_site = SITE
        formguard_options = {"keys": doc, "clock": lambda: NOW}

    f = ContactForm({"email": JUNK})
    f.clean()
    assert set(f.errors) == {"email"} and f.formguard_decision.field("email").reasons == ["syntax"]


def test_domain_mismatch_is_unverified(key, base):
    t = tok(key, [dict(entry("firstlast@gmail.com"), d="googlemail.com")])
    d = verify(t, [email("firstlast@gmail.com")], SITE, **base)
    assert d.accepted and d.field("email").binding == "domain_mismatch" and d.field("email").source == "none"
    d = verify(t, [email("firstlast@gmail.com")], SITE, fail_mode="closed", **base)
    assert d.field("email").blocking == ["unverified"]


def test_type_mismatch_is_unverified(key, base):
    """An email verdict must not cover a phone field of the same name (spec §6)."""
    t = tok(key, [entry("firstlast@gmail.com")])
    phone = {"name": "email", "type": "phone", "value": "+31 6 1234 5678"}  # an address would fail §2.1
    d = verify(t, [phone], SITE, **base)
    assert d.field("email").binding == "type_mismatch" and d.field("email").source == "none"
    assert d.field("email").status == "unknown"
    d = verify(t, [phone], SITE, fail_mode="closed", **base)
    assert d.blocked and d.field("email").blocking == ["unverified"]


def test_policy_is_the_spec_table():
    """open/spec/README.md §5: invalid always blocks, risky per rule, valid/unknown never."""
    p = Policy()
    assert p.blocking("email", ["no_mx"], "invalid") == ["no_mx"]
    assert p.blocking("email", [], "invalid") == ["invalid"]
    assert p.blocking("email", ["free_provider"], "invalid") == ["invalid"]
    assert p.blocking("email", ["disposable", "free_provider"], "invalid") == ["disposable"]
    assert p.blocking("url", ["domain_not_found"], "invalid") == ["domain_not_found"]
    assert p.blocking("email", ["something_new"], "invalid") == ["something_new"]
    assert Policy(block_unreachable=False, block_typos=False).blocking("url", ["unreachable"], "invalid") == ["unreachable"]
    for st in ("valid", "unknown"):
        assert p.blocking("email", ["no_mx", "free_provider"], st) == []
    # risky: default on
    assert p.blocking("email", ["typo_suspected"], "risky") == ["typo_suspected"]
    assert p.blocking("phone", ["premium_rate"], "risky") == ["premium_rate"]
    # risky: default off
    for t, r in [("email", "parked_domain"), ("phone", "voip"),
                 ("url", "unreachable"), ("url", "parked_domain"), ("email", "something_new"),
                 ("email", "free_provider"), ("email", "disposable")]:
        assert p.blocking(t, [r], "risky") == [], (t, r)
    assert Policy(block_typos=False).blocking("email", ["typo_suspected"], "risky") == []
    assert Policy({"blockTypo": False}).blocking("email", ["typo_suspected"], "risky") == []
    assert Policy({"block_typo": False}).blocking("email", ["typo_suspected"], "risky") == []  # spec §5 name
    # v1 options (block_role, block_gibberish) are accepted and ignored; their reasons are gone (L3)
    assert Policy({"blockRole": True, "block_gibberish": True}).rules == Policy().rules
    assert Policy({"blockRole": True}).blocking("email", ["role_account", "free_provider"], "risky") == []
    assert Policy(block_parked=True).blocking("url", ["parked_domain"], "risky") == ["parked_domain"]
    assert Policy(block_risky=True).blocking("email", ["something_new", "free_provider"], "risky") == ["something_new"]
    # "use my address anyway" (spec §5.1): typo_confirmed is informational, never a blocking reason
    assert Policy().blocking("email", ["domain_not_found", "typo_confirmed"], "invalid") == ["domain_not_found"]
    assert Policy().blocking("email", ["typo_confirmed"], "valid") == []
    assert Policy(block_risky=True).blocking("email", ["typo_confirmed"], "risky") == []
    assert Policy(block_risky=True).blocking("phone", ["voip"], "risky") == [], "a listed reason follows its own rule"


# ------------------------------------------------------------ verify_form()


def test_verify_form_uses_token_fields(key, base):
    t = tok(key, [entry("a@company.org", "invalid", ["disposable"], name="your-email")])
    form = {"your-email": "a@company.org", "message": "hi", "formguard_token": t}
    d = verify_form(form, "www.example.com", **base)
    assert d.blocked and d.field("your-email").blocking == ["disposable"]
    assert [f.name for f in d.fields] == ["your-email"]
    d = verify_form(form, SITE, accept_language="de-DE,de;q=0.9", **base)
    assert d.field("your-email").message.startswith("Das sieht")


def test_verify_form_explicit_fields(key, base):
    t = tok(key, [entry("a@company.org", name="email")])
    form = {"email": "a@company.org", "phone": "+31 6 12345678", "formguard_token": t}
    d = verify_form(form, SITE, fields={"email": "email", "phone": "phone"}, fail_mode="closed", **base)
    assert d.field("email").accepted and d.field("phone").blocking == ["unverified"]
    assert verify_form(form, SITE, fields={"email": "email", "phone": "phone"}, **base).accepted


def test_verify_form_without_token(base):
    form = {"email": "a@company.org"}
    d = verify_form(form, SITE, **base)
    assert d.accepted and d.fields == [] and d.token.reason == "absent"
    d = verify_form(form, SITE, fail_mode="closed", **base)
    assert d.blocked and d.reasons == [{"field": "", "reason": "unverified"}] and "submit again" in d.message


def test_verify_form_needs_site():
    with pytest.raises(ValueError):
        verify_form({}, "")


# ------------------------------------------------------------ Django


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
        formguard_site = SITE
        formguard_options = {"keys": doc, "clock": lambda: NOW}

    t = tok(key, [entry("a@company.org")])
    f = ContactForm({"email": "a@company.org", "phone": "", "formguard_token": t})
    assert f.clean() == {"cleaned": True}
    assert f.errors == {} and f.formguard_decision.token.valid

    f = ContactForm({"email": "x@mailinator.com", "formguard_token": tok(key, [entry("x@mailinator.com", "invalid",
                                                                                      ["disposable"])])})
    f.clean()
    assert set(f.errors) == {"email"} and "temporary inbox" in f.errors["email"][0]

    class Closed(ContactForm):
        formguard_options = {"keys": doc, "clock": lambda: NOW, "fail_mode": "closed"}

    f = Closed({"p-email": "a@company.org"}, prefix="p")
    f.clean()
    assert f.errors["email"][0].startswith("We couldn’t check this field yet")

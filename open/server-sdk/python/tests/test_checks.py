"""Port of open/server-sdk/php/tests/ChecksTest.php (same cases, same expectations)."""
import pytest

from formguard_verify import Lists, Policy, ascii_digits, check_email, check_phone, check_url

from .conftest import FIXTURE_LISTS


@pytest.fixture
def lists():
    return Lists.from_directory(FIXTURE_LISTS)


VALID = ["user@example.com", "first.last@example.co.uk", "o'brien@example.ie", "user+tag@example.org",
         '"quoted@local"@example.com', "jörg@müller.de", "用户@例子.中国", "δοκιμή@παράδειγμα.δοκιμή",
         "user@xn--mller-kva.de", "user@example.com.", "пользователь@пример.рф", "मेल@उदाहरण.भारत"]
INVALID = ["", "plainaddress", "@example.com", "user@", "user@exa mple.com", "user@localhost", "a..b@example.com",
           ".a@example.com", "a.@example.com", "user@-example.com", "user@example", "user@[127.0.0.1]",
           "us er@example.com", "user\n@example.com", "a" * 65 + "@example.com", "user@exa_mple.com",
           "user@example.c0m", "user@@example.com"]


@pytest.mark.parametrize("e", VALID)
def test_valid_email_syntax(e, lists):
    assert "syntax" not in check_email(e, lists).reasons


@pytest.mark.parametrize("e", INVALID)
def test_invalid_email_syntax(e, lists):
    r = check_email(e, lists)
    assert r.reasons == ["syntax"] and r.status == "invalid"


def test_disposable(lists):
    assert check_email("x@mailinator.com", lists).has("disposable")
    assert check_email("x@foo.mailinator.com", lists).has("disposable")
    assert not check_email("x@notmailinator.com", lists).has("disposable")
    assert check_email("x@mailinator.com", lists).status == "risky"


def test_role(lists):
    assert check_email("Info@example.com", lists).has("role_account")
    assert check_email("no-reply@example.com", lists).has("role_account")
    assert check_email("sales+eu@example.com", lists).has("role_account")
    assert not check_email("information.desk@example.com", lists).has("role_account")


def test_free_provider(lists):
    assert check_email("a@GMX.de", lists).has("free_provider")
    assert not check_email("a@company.de", lists).has("free_provider")


def test_typo_map_and_distance(lists):
    r = check_email("john@gmial.com", lists)
    assert r.has("typo_suspected") and r.suggestion == "gmail.com" and r.details["typo_source"] == "map"
    r = check_email("john@hotmial.com", lists)
    assert r.suggestion == "hotmail.com" and r.details["typo_source"] == "distance"
    assert check_email("john@gmail.com", lists).suggestion is None
    assert check_email("john@mail.com", lists).suggestion is None, "listed provider is not a typo"
    assert check_email("john@acme-corp.com", lists).suggestion is None


def test_typo_pin_never_corrected():
    """A typo-map key mapped to itself is a known real domain (benchmark: max.com -> mac.com)."""
    lst = Lists.from_lists([], ["mac.com", "sky.com"], [], {"max.com": "max.com", "mxa.com": "mac.com"},
                           ["mac.com", "sky.com"])
    r = check_email("a@max.com", lst)
    assert r.reasons == [] and r.suggestion is None
    assert check_email("a@mxa.com", lst).suggestion == "mac.com"
    assert check_email("a@mbc.com", lst).suggestion == "mac.com", "distance still runs for others"
    b = Lists.bundled()
    for d in ("max.com", "skype.com"):
        assert check_email("a@" + d, b).suggestion is None, d
    assert check_email("a@gmial.com", b).suggestion == "gmail.com"
    assert check_email("a@hotmial.com", b).suggestion == "hotmail.com"


def test_missing_lists_tolerated():
    lst = Lists.from_directory("/nonexistent/dir")
    assert check_email("x@mailinator.com", lst).status == "valid"
    assert check_email("x@gmai.com", lst).suggestion == "gmail.com"


def test_from_lists():
    lst = Lists.from_lists(["trash.test"], [], ["webmaster"], {"yaho.com": "yahoo.com"})
    assert check_email("a@trash.test", lst).reasons == ["disposable"]
    assert check_email("webmaster@x.org", lst).reasons == ["role_account"]
    assert check_email("a@yaho.com", lst).suggestion == "yahoo.com"


def test_bundled_lists():
    lst = Lists.bundled()
    assert lst.is_disposable("mailinator.com") and lst.is_free_provider("gmail.com")
    assert lst.typo_map_lookup("gmial.com") == "gmail.com"
    assert len(lst.top_domains()) > 50


PHONES = {
    "nl intl": ("+31 6 12345678", []),
    "nl national": ("06-12345678", []),
    "us": ("(212) 555-0123", []),
    "00 prefix": ("0049 30 1234567", []),
    "ext": ("+44 20 7946 0958 ext. 12", []),
    "arabic-indic digits": ("+٩٧١ ٥٠ ١٢٣ ٤٥٦٧", []),
    "devanagari digits": ("+९१ ९८७६५ ४३२१०", []),
    "letters": ("call me", ["unparseable"]),
    "mixed letters": ("+31 6 1234 abc", ["unparseable"]),
    "short": ("123", ["too_short"]),
    # Shortest valid numbers (benchmark rows p00001, p00295, p01135; spec: libphonenumber lengths).
    "short national NU": ("7012", []),
    "short national CK": ("21 234", []),
    "short national AC": ("62889", []),
    "short intl AT": ("+43 1110", []),
    "short intl too short": ("+43 111", ["too_short"]),
    "ascension intl": ("+247 6 2889", []),
    "tristan da cunha intl": ("+290 8 999", []),
    "intl freephone": ("+800 1234 5678", []),
    "long": ("+1 234 567 890 123 456", ["too_long"]),
    "bad code": ("+999 1234567", ["invalid_for_region"]),
    "empty": ("", ["unparseable"]),
}


@pytest.mark.parametrize("raw,reasons", PHONES.values(), ids=PHONES.keys())
def test_phone(raw, reasons):
    assert check_phone(raw).reasons == reasons


def test_calling_codes_match_libphonenumber():
    """Every region and non-geographic code libphonenumber knows is in the table (benchmark:
    +247 Ascension was missing)."""
    phonenumbers = pytest.importorskip("phonenumbers")
    from formguard_verify.calling_codes import CALLING_CODES, NON_GEOGRAPHIC_CODES
    table = phonenumbers.COUNTRY_CODE_TO_REGION_CODE
    ref = {r: str(cc) for cc, regs in table.items() for r in regs if r != "001"}
    nongeo = sorted(str(cc) for cc, regs in table.items() if regs == ("001",))
    assert CALLING_CODES == ref
    assert sorted(NON_GEOGRAPHIC_CODES) == nongeo


def test_short_regions_have_codes():
    assert check_phone("+247 6 2889").details["calling_code"] == "247"
    assert check_phone("+290 8 999", ["TA"]).reasons == []
    assert check_phone("+800 1234 5678", ["NL"]).reasons == ["country_not_allowed"]


def test_digit_mapping():
    assert ascii_digits("+٩٧١ ٥٠ ١٢٣ ٤٥٦٧") == "971501234567"
    assert ascii_digits("+९१ ९८७६५ ४३२१०") == "919876543210"
    assert ascii_digits("０１２３４５６７８９") == "0123456789"


def test_phone_allowed_countries():
    c = lambda raw: check_phone(raw, ["nl", "BE"]).reasons  # noqa: E731
    assert c("+31 6 12345678") == []
    assert c("+32 470 12 34 56") == []
    assert c("+49 30 1234567") == ["country_not_allowed"]
    assert c("030 1234567") == [], "national format: region unknown, allowed"
    assert check_phone("+٩٧١ ٥٠ ١٢٣ ٤٥٦٧").details["calling_code"] == "971"


URLS = {
    "https": ("https://example.org/a?b=c", []),
    "no scheme": ("example.org", []),
    "no scheme path": ("example.org/about", []),
    "idn": ("ümlaut.example/päth", []),
    "cyrillic": ("http://пример.рф", []),
    "port": ("example.org:8080/x", []),
    "userinfo": ("https://user:pw@example.org/", []),
    "public ip": ("http://8.8.8.8/", []),
    "javascript": ("javascript:alert(1)", ["unsupported_scheme"]),
    "ftp": ("ftp://example.org/file", ["unsupported_scheme"]),
    "mailto": ("mailto:a@example.org", ["unsupported_scheme"]),
    "localhost": ("http://localhost:3000", ["private_address"]),
    "private ip": ("http://192.168.1.1/admin", ["private_address"]),
    "loopback v6": ("http://[::1]/", ["private_address"]),
    "mapped v6": ("http://[::ffff:127.0.0.1]/", ["private_address"]),
    "public v6": ("http://[2606:4700::1111]/", []),
    "dot local": ("printer.local", ["private_address"]),
    "spaces": ("exa mple.org", ["syntax"]),
    "no tld": ("http://intranet/", ["syntax"]),
    "empty": ("", ["syntax"]),
    "bad port": ("http://example.org:abc/", ["syntax"]),
}


@pytest.mark.parametrize("raw,reasons", URLS.values(), ids=URLS.keys())
def test_url(raw, reasons):
    assert check_url(raw).reasons == reasons


def test_policy():
    p = Policy()
    assert p.blocking("email", ["disposable", "free_provider"]) == ["disposable"]
    assert p.blocking("email", ["role_account"]) == []
    assert Policy(block_role=True).blocking("email", ["role_account"]) == ["role_account"]
    assert Policy({"blockRole": True}).blocking("email", ["role_account"]) == ["role_account"], "camelCase"
    assert p.blocking("email", ["syntax"]) == ["syntax"]
    assert p.blocking("email", ["typo_suspected"], None, {"typo_source": "distance"}) == []
    assert p.blocking("email", ["typo_suspected"], None, {"typo_source": "map"}) == ["typo_suspected"]
    assert p.blocking("email", ["no_mx"], "invalid") == ["no_mx"]
    assert p.blocking("email", ["no_mx"], "unknown") == []
    assert p.blocking("email", ["free_provider"], "invalid") == [], "site rules win over API"
    assert p.blocking("email", ["something_new"], "invalid") == ["something_new"]
    assert p.blocking("phone", ["voip"], "risky") == []
    assert Policy(block_voip=True).blocking("phone", ["voip"], "risky") == ["voip"]
    assert Policy(block_risky=True).blocking("url", ["something_new"], "risky") == ["something_new"]
    assert p.blocking("url", [], "invalid") == ["invalid"]

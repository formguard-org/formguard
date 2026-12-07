# formguard-verify — FormGuard server SDK for Python

Server-side half of [FormGuard protocol v1](../../spec/README.md): offline verification of the
signed verdict token, email canonicalisation and hashing, and the local field checks that run
when no token is available. MIT licence, Python ≥ 3.10, typed (`py.typed`), dependencies
`cryptography` (Ed25519) and `idna` (the reference IDNA implementation — hashing is exact by
construction).

```
pip install formguard-verify
```

The import package is `formguard_verify` (`from formguard_verify import verify`); the
unrelated PyPI project `formguard` owns the top-level `formguard` module.

Same behaviour and test cases as the [PHP SDK](../php/README.md); the
[Node SDK](../node/README.md) has the same API in camelCase.

## Quick start

```python
from formguard_verify import verify

decision = verify(
    request.POST.get("formguard_token"),        # hidden input the widget adds to the form
    [
        {"name": "email", "type": "email", "value": request.POST.get("email", "")},
        ("phone", "phone", request.POST.get("phone", "")),   # tuples work too
    ],
    "fg_pub_yoursitekey",
    fail_mode="open",
    rules={"block_role": True},
)

decision.accepted          # False when any field blocks
decision.reasons           # [{"field": "email", "reason": "disposable"}]
decision.errors            # {"email": "Please use a permanent email address. ..."}
decision.field("email")    # FieldOutcome(accepted, blocking, status, reasons, suggestion, source, binding, message)
decision.token             # TokenInfo(present, valid, reason)
```

`verify()` never raises for bad input or an unreachable API. For each field it:

1. runs the local checks (syntax, disposable, role account, free provider, typo, phone and URL
   plausibility) against the bundled lists;
2. if the token is authentic, current, for your site key and has an entry whose hash matches
   the submitted value (`binding == "bound"`), adds the API verdict (`source == "api"`);
3. applies your site rules (`Policy`) to local and API reasons alike — an API `risky` for
   `free_provider` does not block unless `block_free` is on; API `unknown` never blocks;
4. with no usable verdict for a non-empty field (no token, invalid token, value changed after
   the check, field missing from the token): `fail_mode="open"` (default) lets the local checks
   decide; `"closed"` blocks with reason `unverified` ("please submit again"). An email that
   cannot be hashed (§2, e.g. `a@☃.com`) is never `unverified`: the local syntax check rejects it.

Empty fields pass (required-ness is your form's job). `message` is the visitor message for
`blocking[0]` in English or the `lang=` you pass (`en`, `nl`, `de`, `fr`, `es`; override per key
with `messages=`). Texts, keys and the order of `blocking` (a typo with a suggestion first,
carrying the full suggested address `john@gmail.com`) come from `open/spec/messages.json`,
shared with the browser script and the WordPress plugin.

Keyword options: `keys` (KeyStore, KeySet or keys.json document; default a shared KeyStore for
`api_base`), `api_base` (`https://api.formguard.org`), `fail_mode`, `rules` (`block_disposable`
on, `block_typos` on, `block_premium_rate` on, `block_role`, `block_free`, `block_voip`,
`block_parked`, `block_gibberish`, `block_unreachable`, `block_risky` off; camelCase accepted),
`allowed_countries`, `lists`, `messages`, `lang` (`"en"`), `skew_seconds` (60), `clock`.
`check_fields(fields, ...)` runs the local checks only.

### Keys (`keys.json`)

`KeyStore` fetches `{api_base}/v1/keys.json` (`{"v":1,"alg":"Ed25519","keys":{kid: base64url raw
32-byte key}}`) with `urllib`, caches it 24 h, and on a token with an unknown `kid` refetches
once. Fetch attempts are rate-limited to one per 10 minutes (`refresh_interval`), successful
or not; a failed fetch keeps the old keys. It is thread-safe. Pass `cache=` (any object with
`get()` and `set(json_text, ttl_seconds)`) to share keys between worker processes;
`formguard_verify.django.DjangoKeyCache` uses Django's cache. Custom HTTP: `fetch=lambda url, timeout: body_or_None`.

## Framework examples

### Django (form mixin)

```python
from django import forms
from formguard_verify.django import FormGuardMixin

class ContactForm(FormGuardMixin, forms.Form):
    formguard_fields = {"email": "email", "phone": "phone", "website": "url"}
    email = forms.EmailField()
    phone = forms.CharField(required=False)
    website = forms.CharField(required=False)

# settings.py
FORMGUARD = {
    "SITE_KEY": "fg_pub_yoursitekey",
    "FAIL_MODE": "open",             # or "closed"
    "RULES": {"block_role": True},
    "ALLOWED_COUNTRIES": ["NL", "BE"],
}
```

`clean()` verifies the raw submitted values (`form.data`, honouring the form prefix) against
`formguard_token`, calls `add_error(field, message)` for each blocking field and keeps the full
`Decision` on `form.formguard_decision`. Per-form overrides: `formguard_site_key`,
`formguard_options = {...}` (any `verify()` keyword). Keys are cached in Django's cache.

### Flask

```python
from flask import Flask, request, jsonify
from formguard_verify import verify

app = Flask(__name__)

@app.post("/contact")
def contact():
    d = verify(request.form.get("formguard_token"), [
        ("email", "email", request.form.get("email", "")),
        ("website", "url", request.form.get("website", "")),
    ], app.config["FORMGUARD_SITE_KEY"])
    if not d.accepted:
        return jsonify(errors=d.errors), 422
    ...
    return jsonify(ok=True)
```

### FastAPI

`verify()` is synchronous (the only I/O is the occasional keys.json fetch, at most once per
10 minutes); in `async def` handlers run it in the threadpool:

```python
from fastapi import FastAPI, Form, HTTPException
from fastapi.concurrency import run_in_threadpool
from formguard_verify import verify

app = FastAPI()

@app.post("/signup")
async def signup(email: str = Form(""), phone: str = Form(""), formguard_token: str = Form("")):
    d = await run_in_threadpool(verify, formguard_token,
                                [("email", "email", email), ("phone", "phone", phone)],
                                "fg_pub_yoursitekey", fail_mode="closed")
    if not d.accepted:
        raise HTTPException(422, detail=d.reasons)
    return {"ok": True}
```

## Low-level API (same as the PHP SDK)

```python
from formguard_verify import KeySet, Verifier, canonical_email, email_hash, value_hash, check_email, Lists, Policy

canonical_email("First.Last+shop@googlemail.com")  # CanonicalEmail(domain='googlemail.com', canonical='firstlast@gmail.com')
email_hash("First.Last+shop@googlemail.com")       # sha256 hex, None when not hashable
value_hash(" +31 6 12345678 ")                     # phone / URL: sha256 of the trimmed value

v = Verifier(KeySet.from_json(keys_json), "fg_pub_yoursitekey")  # 60 s skew
r = v.verify(token, fields, ["valid", "unknown"])                 # 'unknown' always accepted
r.accepted, r.reason, r.token_valid()
r.field("email").binding   # bound | missing | hash_mismatch | unhashable | empty

res = check_email("john@gmial.com", Lists.bundled())  # status 'risky', reasons ['typo_suspected'], suggestion 'gmail.com'
Policy(block_role=True).blocking("email", res.reasons, None, res.details)
```

Token-level reasons (token unusable — follow your `fail_mode`): `malformed`, `unknown_kid`,
`bad_signature`, `bad_version`, `not_yet_valid`, `expired`, `site_key_mismatch`.
Field-level reasons: `field_missing`, `hash_mismatch`, `status_rejected`.

Local checks are those of the PHP SDK (email syntax, disposable incl. parent domains, role
account, free provider, typo map + edit-distance suggestion; **phone is basic plausibility
only, not libphonenumber**; URL syntax, `unsupported_scheme`, `private_address`).

## Lists

`scripts/sync_lists.py` copies `open/lists/*.txt|json` into `src/formguard_verify/lists/` (gitignored);
run it before building a wheel. `Lists.bundled()` reads the packaged copy, or `open/lists/`
in a repository checkout, or `$FORMGUARD_LISTS_DIR`. To update: refresh `open/lists/` (see
`open/lists/README.md`), then

```
python scripts/sync_lists.py && python -m build      # new release with the new lists
```

`Lists.from_directory(dir)` reads any directory with the same file names (missing files = empty).

## Differences from the PHP SDK

- **Extra layer:** `verify()`/`check_fields()` (local checks + token + Policy + fail_mode) and a
  keys.json `KeyStore` (24 h cache, rate-limited refetch on unknown kid). In PHP that logic
  lives in the WordPress plugin (`Engine`, `Keys`); the per-field rules are ported from there.
- **No degraded modes:** IDNA, NFC and Ed25519 are always available, so there is no
  `unsupported`/`sodium_missing` state; every vector is hashed, none skipped.
- **`private_address`** uses one explicit range table (shared by the Node and Python SDKs):
  private, loopback, link-local, CGNAT `100.64/10`, documentation, benchmark, multicast,
  reserved, and IPv4-mapped IPv6. PHP's `FILTER_FLAG_NO_PRIV_RANGE|NO_RES_RANGE` (version
  dependent) lets `100.64.0.0/10`, `224.0.0.0/4`, `203.0.113.0/24` and `::ffff:10.0.0.1` through.
- Greek final sigma (`ΣΊΣΥΦΟΣ@example.gr` vector) lowercases as in Python `str.lower()` in all three
  SDKs; the PHP SDK applies the rule itself because `mb_strtolower()` before PHP 8.3 does not.

## Cross-check CLI

```
python -m formguard_verify vectors [open/spec/vectors.json]    # one line per vector, exit 1 on mismatch
python -m formguard_verify token --keys keys.json --site-key fg_pub_x --token T [--now 1765100100] \
    --field email:email:a@b.org --field tel:phone:+31612345678
```

(also installed as `formguard-verify`).

## Development

```
python3 -m venv .venv && .venv/bin/pip install -e '.[test]'
.venv/bin/python scripts/sync_lists.py
.venv/bin/python -m pytest        # vectors, IDNA corpus, tokens, KeyStore, checks, verify, Django mixin
```

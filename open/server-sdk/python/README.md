# formguard-verify: FormGuard verifier for Python

[![PyPI](https://img.shields.io/pypi/v/formguard-verify)](https://pypi.org/project/formguard-verify/)
[![Python versions](https://img.shields.io/pypi/pyversions/formguard-verify)](https://pypi.org/project/formguard-verify/)
[![CI](https://github.com/formguard-org/formguard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/formguard-org/formguard/actions/workflows/ci.yml)
[![licence](https://img.shields.io/pypi/l/formguard-verify)](LICENSE)

Enforce [FormGuard](https://formguard.org/)'s form-field checks on your server. The FormGuard
browser script checks the email, phone and URL fields of your forms and adds a signed result to
the form; this package verifies that result offline, checks that it belongs to the values that
were actually submitted, and tells you which fields to reject, with the visitor message in their
language. Django helper included; Flask's `request.form` or any dict works too. Python ≥ 3.10,
typed, MIT.

<!-- install:python -->
```sh
pip install formguard-verify
```
<!-- /install -->

```python
from formguard_verify import verify_form
d = verify_form(request.POST, "example.com",
                fields={"email": "email", "phone": "phone", "website": "url"},  # always pass your fields
                accept_language=request.headers.get("Accept-Language"))
if d.blocked: return render(request, "form.html", {"errors": d.errors}, status=422)
```

> **Pass `fields`.** Always list your protected fields (`fields={"email": "email", …}`).
> Without it the SDK only looks at the fields the token names, so a field the browser never sent
> to the API (script blocked, a bot posting directly, no token at all) is **never examined — not
> even for syntax**. See [Security notes](#security-notes).

Guide: [server-side verification](https://formguard.org/docs/server-side-verification/) ·
[protocol](https://formguard.org/docs/protocol/) · [reason codes](https://formguard.org/docs/reason-codes/) ·
[formguard.org](https://formguard.org/)

## How it decides

Optional server-side verification of the signed result (`formguard_token`) the FormGuard browser
script adds to your form. Every result comes from the FormGuard API, carried in the token and
verified locally here. The one check the SDK makes itself is **value syntax** (spec §2.1, the
same rules as the browser script, the WordPress plugin and the API): every non-empty field you
declare is checked first, with or without a token, in every fail mode — a malformed email
address (also the part before the `@`, which the API never sees), phone number or web address
blocks with `syntax` (`unsupported_scheme` for `javascript:`, `mailto:` …; for a field the token
holds no bound API answer for, also `too_short` / `too_long` for a phone number). The public keys are downloaded once a day; that
request carries no visitor data. MIT licence, Python ≥ 3.10,
typed, dependencies `cryptography` (Ed25519) and `idna` (the reference IDNA implementation).

The import package is `formguard_verify` (the PyPI project `formguard` is unrelated). Same
behaviour as the [PHP SDK](../php/README.md) and the [Node SDK](../node/README.md).

## What `verify_form()` does

1. Reads `formguard_token` from the form (`request.POST`, `request.form`, a dict) and verifies
   it: signature (keys from `https://api.formguard.org/v1/keys.json`, cached 24 h, refetched once
   on an unknown key id, at most one fetch per 10 min), `v` 2, time window (60 s skew), site
   domain (`sd` must equal your configured domain after spec §4.1 normalisation: lowercased, IDNA
   A-label, one leading `www.` stripped when a dot remains).
2. For each protected, non-empty field, first the value syntax (spec §2.1), in every fail mode
   and whatever the token says: a failure blocks the field with that reason (`syntax`,
   `unsupported_scheme`; unless the token binds an API answer for the field, also a phone
   number's `too_short` / `too_long`, the §2.1 fallback digit bounds), `status` `invalid`, `source` `"local"`. Export
   `syntax_error(type, value)` (and `fallback_error`) to check other inputs the same way.
3. Then checks that the submitted value is the one the API checked (hash binding; for an email
   also the domain the API checked, the token's `d`) and applies the spec's blocking table
   (`open/spec/README.md` §5) to the API's status: `invalid` blocks, `risky` only for reasons
   whose rule is on, `valid` and `unknown` never. An email address that passes §2.1 but cannot be
   hashed (its domain fails IDNA, spec §2) has no result (`unhashable`) and follows the fail mode.
4. A field without a usable result (no token, expired, value changed): `fail_mode="open"`
   (default) lets it pass; `"closed"` blocks it with a "please submit again" message.

```python
d = verify_form(request.form, "example.com",
                fields={"email": "email", "phone": "phone", "website": "url"},  # required in practice: see below
                accept_language=request.headers.get("Accept-Language"),  # visitor's language
                fail_mode="closed", rules={"block_parked": True})
d.accepted, d.blocked
d.errors          # {"email": "This looks like a temporary inbox. ..."}
d.reasons         # [{"field": "email", "reason": "disposable"}]
d.field("email")  # FieldOutcome(accepted, blocking, status, reasons, source=api|local|none|empty, binding, message)
d.message         # form-level message (fail_mode closed, no token, nothing to attach it to)
d.token           # TokenInfo(present, valid, reason)
```

Without `fields`, only the fields named in the authentic token are verified — **pass `fields`**,
so a bot cannot leave one out of the token and a field sent without a token still gets the
syntax check. Messages come from `open/spec/messages.json` (the same
words as the browser script) in `lang` or the first `accept_language` tag; override texts by key
with `messages`. Rules (spec §5; they apply to `risky` results only — `invalid` blocks, a temporary
inbox included; `free_provider` is information only; the browser script's "business addresses
only" and "accept temporary inboxes" settings are not part of the SDK): `block_typo` (on), `block_premium_rate` (on), `block_parked`,
`block_voip`, `block_unreachable`, `block_risky` (off; any risky reason not in the table). The
same rules as the browser script; its camelCase names (`blockTypo`) and the older `block_typos`
are also accepted. Keys: `keys=` a `KeyStore` (e.g. `KeyStore(cache=...)` shared between
processes), a `KeySet` or a keys.json document; `api_base=` for another API.

`verify(token, fields, "example.com", ...)` is the same with explicit `{"name", "type", "value"}`
dicts or `(name, type, value)` tuples.

```python
from formguard_verify import syntax_error, fallback_error
syntax_error("email", "jan<x>@example.com")  # 'syntax' (None when it passes; trimmed first)
syntax_error("url", "javascript:alert(1)")   # 'unsupported_scheme'
fallback_error("phone", "123")               # 'too_short' (§2.1 plus the digit bounds)
```

### Security notes

- **List your fields** (`fields={...}`). Without it the SDK verifies the fields the token names,
  and a token's field names are whatever the browser (or a bot) sent to the API: a bot can get a
  token for a harmless name and submit your real field unchecked. Do not trust token field names.
  Without `fields` and without a token, **no field is examined at all**, not even for syntax.
- **`fail_mode="open"` (the default) gives no protection against scripted clients.** A bot that
  posts the form without a token, or with a broken one, passes. Use `"closed"` if a token must be
  present. Even then a token only proves that the API checked exactly these values for your site
  domain, not that a human used your form (`sd` comes from a header any non-browser client can
  set; spec §6).

### Django

```python
from formguard_verify.django import FormGuardMixin

class ContactForm(FormGuardMixin, forms.Form):
    formguard_fields = {"email": "email", "phone": "phone"}
# settings.FORMGUARD = {"SITE": "example.com", "FAIL_MODE": "open", "RULES": {...}}
```

Every field in `formguard_fields` gets the §2.1 syntax check, also without a token. Blocking
fields get the visitor message (in the active language) via `add_error`; keys are shared
through Django's cache.

## Low level

```python
from formguard_verify import KeySet, Verifier, canonical_email, email_hash, value_hash
r = Verifier(KeySet.from_json(keys_json), "example.com").verify(token, fields)
r.accepted, r.reason, r.token_valid(), r.field("email").binding  # bound | missing | type_mismatch | hash_mismatch | domain_mismatch | unhashable | empty
```

Token reasons: `malformed`, `unknown_kid`, `bad_signature`, `bad_version`, `not_yet_valid`,
`expired`, `site_mismatch`; field reasons: `field_missing`, `type_mismatch`, `hash_mismatch`,
`domain_mismatch`, `unhashable`, `status_rejected`.

**Phone country (`c`, spec §6, since 2026-12-08).** A bound phone field's result exposes the
token's `c` as `r.field("tel").country`: the number's country (ISO 3166-1 alpha-2) whenever the API read a
valid number, else `None` (also in tokens from an earlier API). A site that accepts phone
numbers from some countries only can check it itself: a `r.field("tel").country` not on its list is not allowed,
and a `valid` / `risky` phone result without one should be treated as not allowed too (spec §6;
the WordPress plugin does exactly this). The one-call helpers do not apply a country list:
their policy takes the API's status and reasons only, so check `country` yourself as above.

CLI: `python -m formguard_verify vectors` and
`python -m formguard_verify token --keys keys.json --site example.com --token T [--field n:t:v]`.

## Development

```
pip install -e '.[test]' && pytest
```

Tests: spec vectors, §2.1 syntax vectors (`open/spec/syntax-vectors.json`; the vendored
`syntax.py` must equal `open/spec/syntax.py`), IDNA corpus, tokens, the cases shared with the PHP and Node SDKs
(`open/server-sdk/testdata/v2.json`, generated by `../testdata/gen_v2.py`), `verify()`/
`verify_form()`, the Django mixin, messages.

# formguard-verify: FormGuard verifier for Node.js

[![npm](https://img.shields.io/npm/v/formguard-verify)](https://www.npmjs.com/package/formguard-verify)
[![types](https://img.shields.io/npm/types/formguard-verify)](https://www.npmjs.com/package/formguard-verify)
[![CI](https://github.com/formguard-org/formguard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/formguard-org/formguard/actions/workflows/ci.yml)
[![licence](https://img.shields.io/npm/l/formguard-verify)](LICENSE)

Enforce [FormGuard](https://formguard.org/)'s form-field checks on your server. The FormGuard
browser script checks the email, phone and URL fields of your forms and adds a signed result to
the form; this package verifies that result offline, checks that it belongs to the values that
were actually submitted, and tells you which fields to reject, with the visitor message in their
language. Node ≥ 18, TypeScript types, ESM + CommonJS, zero runtime dependencies, MIT.

<!-- install:node -->
```sh
npm install formguard-verify
```
<!-- /install -->

```js
import { verifyForm } from 'formguard-verify';
const d = await verifyForm(req.body, {
  site: 'example.com',
  fields: { email: 'email', phone: 'phone', website: 'url' }, // always pass your fields
  acceptLanguage: req.headers['accept-language'],
});
if (d.blocked) return res.status(422).json(d.errors);
```

> **Pass `fields`.** Always list your protected fields (`fields: { email: 'email', … }`).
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
request carries no visitor data. MIT licence, Node ≥ 18,
TypeScript types, ESM + CommonJS, zero runtime dependencies (Ed25519 and SHA-256 from
`node:crypto`).


Same behaviour as the [PHP SDK](../php/README.md) and the [Python SDK](../python/README.md)
(same API in snake_case).

## What `verifyForm()` does

1. Reads `formguard_token` from the form (object, `FormData` or `URLSearchParams`) and verifies
   it: signature (keys from `https://api.formguard.org/v1/keys.json`, cached 24 h, refetched
   once on an unknown key id, at most one fetch per 10 min), `v` 2, time window (60 s skew), site
   domain (`sd` must equal your configured domain after spec §4.1 normalisation: lowercased, IDNA
   A-label, one leading `www.` stripped when a dot remains).
2. For each protected, non-empty field, first the value syntax (spec §2.1), in every fail mode
   and whatever the token says: a failure blocks the field with that reason (`syntax`,
   `unsupported_scheme`; unless the token binds an API answer for the field, also a phone
   number's `too_short` / `too_long`, the §2.1 fallback digit bounds), `status` `invalid`, `source` `'local'`. Export
   `syntaxError(type, value)` (and `fallbackError`) to check other inputs the same way.
3. Then checks that the submitted value is the one the API checked (hash binding; for an email
   also the domain the API checked, the token's `d`) and applies the spec's blocking table
   (`open/spec/README.md` §5) to the API's status: `invalid` blocks, `risky` only for reasons
   whose rule is on, `valid` and `unknown` never. An email address that passes §2.1 but cannot be
   hashed (its domain fails IDNA, spec §2) has no result (`unhashable`) and follows the fail mode.
4. A field without a usable result (no token, expired, value changed): `failMode: 'open'`
   (default) lets it pass; `'closed'` blocks it with a "please submit again" message.

```js
const d = await verifyForm(form, {
  site: 'example.com',
  fields: { email: 'email', phone: 'phone', website: 'url' }, // required in practice: see below
  acceptLanguage: req.headers['accept-language'],            // visitor messages in their language
  failMode: 'closed',
  rules: { blockParked: true },
});
d.accepted; d.blocked;
d.errors;          // { email: 'This looks like a temporary inbox. …' }
d.reasons;         // [{ field: 'email', reason: 'disposable' }]
d.field('email');  // { accepted, blocking, status, reasons, source: 'api'|'local'|'none'|'empty', binding, message }
d.message;         // form-level message (failMode closed, no token, nothing to attach it to)
d.token;           // { present, valid, reason }
```

Without `fields`, only the fields named in the authentic token are verified — **pass `fields`**,
so a bot cannot leave one out of the token and a field sent without a token still gets the
syntax check. Messages come from `open/spec/messages.json` (the same
words as the browser script) in `lang` or the first `acceptLanguage` tag; override texts by key
with `messages`.

| Option | Default | |
|---|---|---|
| `site` | required | your domain |
| `fields` | from the token | `{ name: 'email' \| 'phone' \| 'url' }` — **pass it** |
| `failMode` | `'open'` | `'open'` \| `'closed'` |
| `rules` | `DEFAULT_RULES` | spec §5, for `risky` results only (`invalid` blocks, a temporary inbox included; `free_provider` is information only — the browser script's "business addresses only" and "accept temporary inboxes" settings are not part of the SDK): `blockTypo` (on), `blockPremiumRate` (on), `blockParked`, `blockVoip`, `blockUnreachable`, `blockRisky` (off; any risky reason not in the table). The same names as the browser script; snake_case (`block_typo`) and the older `blockTypos` are also accepted |
| `lang`, `acceptLanguage`, `messages` | `en` | |
| `keys` | shared `KeyStore` | `KeyStore`, `KeySet` or a keys.json document; `new KeyStore({ cache })` shares keys between processes |
| `apiBase` | `https://api.formguard.org` | |

`verify(token, fields, site, opts)` is the same with explicit `{ name, type, value }` fields;
`verifySync(token, fields, site, keySet, opts)` never fetches.

```js
import { syntaxError, fallbackError } from 'formguard-verify';
syntaxError('email', 'jan<x>@example.com'); // 'syntax' (null when it passes; trimmed first)
syntaxError('url', 'javascript:alert(1)');  // 'unsupported_scheme'
fallbackError('phone', '123');              // 'too_short' (§2.1 plus the digit bounds)
```

### Security notes

- **List your fields** (`fields: {...}`). Without it the SDK verifies the fields the token names,
  and a token's field names are whatever the browser (or a bot) sent to the API: a bot can get a
  token for a harmless name and submit your real field unchecked. Do not trust token field names.
  Without `fields` and without a token, **no field is examined at all**, not even for syntax.
- **`failMode: 'open'` (the default) gives no protection against scripted clients.** A bot that
  posts the form without a token, or with a broken one, passes. Use `'closed'` if a token must be
  present. Even then a token only proves that the API checked exactly these values for your site
  domain, not that a human used your form (`sd` comes from a header any non-browser client can
  set; spec §6).

### Next.js route handler

```ts
export const runtime = 'nodejs'; // node:crypto
export async function POST(request: Request) {
  const d = await verifyForm(await request.formData(), {
    site: 'example.com', fields: { email: 'email', phone: 'phone' }, acceptLanguage: request.headers.get('accept-language'),
  });
  if (d.blocked) return Response.json({ errors: d.errors }, { status: 422 });
  return Response.json({ ok: true });
}
```

## Low level

```js
import { KeySet, Verifier, canonicalEmail, emailHash, valueHash } from 'formguard-verify';
const r = new Verifier(KeySet.fromJson(keysJson), 'example.com').verify(token, fields);
r.accepted; r.reason; r.tokenValid(); r.field('email').binding; // bound | missing | type_mismatch | hash_mismatch | domain_mismatch | unhashable | empty
```

Token reasons: `malformed`, `unknown_kid`, `bad_signature`, `bad_version`, `not_yet_valid`,
`expired`, `site_mismatch`; field reasons: `field_missing`, `type_mismatch`, `hash_mismatch`,
`domain_mismatch`, `unhashable`, `status_rejected`. Email domains are converted with UTS-46 non-transitional + IDNA2008 rules as
the reference does (`src/idna.ts`, copied from the browser script); all spec vectors and the browser script's
3,089-case IDNA corpus pass.

**Phone country (`c`, spec §6, since 2026-12-08).** A bound phone field's result exposes the
token's `c` as `r.field('tel').country`: the number's country (ISO 3166-1 alpha-2) whenever the API read a
valid number, else `null` (also in tokens from an earlier API). A site that accepts phone
numbers from some countries only can check it itself: a `r.field('tel').country` not on its list is not allowed,
and a `valid` / `risky` phone result without one should be treated as not allowed too (spec §6;
the WordPress plugin does exactly this). The one-call helpers do not apply a country list:
their policy takes the API's status and reasons only, so check `country` yourself as above.

CLI: `npx formguard-verify vectors` and
`npx formguard-verify token --keys keys.json --site example.com --token T [--field n:t:v]`.

## Development

```
npm install && npm test   # build (ESM + CJS) and run node:test
```

Tests: spec vectors, §2.1 syntax vectors (`open/spec/syntax-vectors.json`), IDNA corpus, tokens,
the cases shared with the PHP and Python SDKs
(`open/server-sdk/testdata/v2.json`), `verify()`/`verifyForm()`, messages.

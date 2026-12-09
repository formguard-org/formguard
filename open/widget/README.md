# @formguard-org/formguard: FormGuard browser script

[![npm](https://img.shields.io/npm/v/@formguard-org/formguard)](https://www.npmjs.com/package/@formguard-org/formguard)
[![CI](https://github.com/formguard-org/formguard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/formguard-org/formguard/actions/workflows/ci.yml)
[![licence](https://img.shields.io/npm/l/@formguard-org/formguard)](#licence)

Catch the typo, keep the customer. FormGuard checks the email, phone and URL fields of any form
as the visitor leaves them and shows a short message under the field, with a one-click fix for
typos like `gmial.com`. One script tag, no account, no key, free for commercial sites.
**[Live demo](https://formguard.org/demo/)** · **[Docs](https://formguard.org/docs/)** ·
[formguard.org](https://formguard.org/)

How it works: the script sends each field to the free FormGuard check API, shows the API's
verdict in the visitor's language and blocks the submit when the API says a field is invalid.
Its one check of its own is **value syntax** ([spec §2.1](../spec/README.md)): a malformed email
address (also the part before the `@`, which the API never sees), phone number or web address is
refused in the browser, with or without the API. Every other verdict, reason and suggestion
comes from the API; if the API cannot be reached those fail open: no message, no block. MIT, no
runtime dependencies. It is a data-quality aid for real visitors, not a bot blocker.

**The full email address never leaves the browser.** The check API receives the email domain
and a SHA-256 hash of the normalised address ([protocol](../spec/README.md),
[privacy model](https://formguard.org/docs/privacy-model/)). Message (textarea), password and
payment fields are never read.

## Install: one line

```html
<script src="https://formguard.org/v1/formguard.min.js" defer referrerpolicy="origin"></script>
```

That is a complete install on any site: no key, no sign-up, no backend, no change to your
forms. The widget finds email, phone and web-address fields by itself, checks them with
the free FormGuard API (`https://api.formguard.org`, which recognises your site by the page's
domain), shows messages in the page's language and blocks invalid submits. Verifying the
signed token on your server is an optional extra (`../server-sdk/`, the WordPress plugin); the
server libraries only verify the token, they do not check or report anything themselves.

`referrerpolicy="origin"` keeps the full page address out of the `Referer` header of the script
download (a page address can carry personal data, `/contact?email=…`). The widget itself sends
its API calls and lazy-chunk downloads with referrer policy `origin` whatever the page's policy.

Not sure what FormGuard picked up? Open your page with **`?formguard-debug`** in the address
(`https://example.com/contact?formguard-debug`): every field gets an outline with the type it was
given and why, and a panel lists skipped forms and selector mappings that match nothing.

If a field is missed or should be left alone, map it on the same line, without touching the
form:

```html
<script src="https://formguard.org/v1/formguard.min.js" defer referrerpolicy="origin"
        data-fields="input[name=field_7]=email; #tel=phone; .newsletter=off"
        data-forms="#login-box=off"></script>
```

Three optional site settings (all off by default; spec §5.2) go on the script address itself,
so a copy-paste snippet carries them:

```html
<script src="https://formguard.org/v1/formguard.min.js?country_code=NL,BE&business_email=1&disposable_email=1"
        defer referrerpolicy="origin"></script>
```

| Parameter | Effect |
|---|---|
| `country_code=NL` or `country_code=NL,BE` | phone numbers only from these countries: a number written without a country code is tried in every one of them (the list never locks to its first entry). ISO 3166-1 alpha-2 codes; `UK` is read as `GB`; other values are dropped, and a value with no valid code changes nothing |
| `business_email=1` | only business addresses: a free provider (gmail.com, outlook.com, …) blocks |
| `disposable_email=1` | accept disposable (temporary inbox) addresses |

The same names work as `data-` attributes (`data-country-code="NL,BE"`, `data-business-email="1"`,
`data-disposable-email="1"`). The widget reads them from its own `<script src>` (the ESM build:
from `import.meta.url`), never from the page's address. `0`, `false`, `no`, `off` switch a
setting off. The script address wins over every other source.

**Content Security Policy.** A site with a CSP must allow the script and the API call:
`script-src https://formguard.org` (the core and its lazy chunks load from there) and
`connect-src https://api.formguard.org`. A self-hosted copy needs its own origin in
`script-src` instead, and still `connect-src https://api.formguard.org`. A `<style>` element is
added for the messages; with a strict `style-src` give the script tag a `nonce` (the widget
copies it to its `<style>`).

<!-- install:npm -->
Bundlers:

```sh
npm install @formguard-org/formguard
```
<!-- /install -->

```js
import { init } from '@formguard-org/formguard';
const fg = init();            // same defaults; pass options as below
```

The ESM build loads the chunks with `import()`, so your bundler splits them out.

Self-hosted: copy `dist/formguard*.min.js` (the core, `formguard.debug.min.js` and the language chunks
`formguard.lang-<code>.min.js`) into one directory; the core loads the lazy chunks from the
directory it was loaded from (or `data-chunk-base`; `https://formguard.org/v1/` when the script's
own URL is unknown).

## Configuration

Everything is optional. Sources, later wins: built-in defaults → `data-` attributes on the
`<script>` tag → `window.formguard = {…}` set before the script loads (then replaced by the API
object) → `init({…})` for the ESM build → the query of the script's own address
(`country_code`, `business_email`, `disposable_email`, above). `fields` and `forms` from several
sources are merged.

```js
window.formguard = {
  fields: { 'input[name=field_7]': 'email', '#tel': 'phone', '.newsletter': 'off' }, // email|phone|url|off
  forms: { '#login-box': 'off', '#signup': 'on' },
  lang: 'auto',                        // or a code below to force one language
  mode: 'active',                      // 'monitor': never blocks or shows messages, only reports
                                       // (browser behaviour only: a page cached under one mode
                                       // keeps it until the cache expires; the server decides)
  messages: { nl: { email_disposable: '…' } }, // or a flat { key: text } for every language
  debug: false,                        // true = the ?formguard-debug view
  timeout: 2500,                       // ms; API calls and submit holds never wait longer
  signals: true,                       // send time zone / screen / language hints in client.fp
  api: 'https://api.formguard.org',     // the check API (change only for testing)
  chunkBase: '',                       // where the formguard.*.min.js chunks live
  allow: { domains: [], url: '' },     // the site's allow-list: never blocks, no message (below)
  report: '',                          // same-origin URL told about stopped submits (below)
  rules: {                             // which reasons block (spec §5, §5.2)
    email: { blockTypo: true, blockParked: false,
             blockDisposable: true,    // false = accept disposable addresses (disposable_email=1)
             blockFree: false },       // true = business addresses only (business_email=1)
    phone: { allowedCountries: [],     // ISO 3166-1 alpha-2 (UK = GB, others dropped); sent to the API, so it is in the token
             defaultCountry: '',       // optional: LOCKS every phone field to one country (like data-formguard-country); country_code does not set it
             blockVoip: false, blockPremiumRate: true },
    url:   { blockUnreachable: false, blockParked: false },
    blockRisky: false,                 // a risky reason with no rule of its own (added later)
  },
  on: { result(detail) {}, block(detail) {} },
};
```

| Attribute | Where | Meaning |
|---|---|---|
| `data-fields="sel=type; sel=off"` | `<script>` | field mapping (`email`, `phone`, `url`, `off`); split at the last `=`, so `input[name=e]=email` works |
| `data-forms="sel=off; sel=on"` | `<script>` | form mapping |
| `data-debug` | `<script>` | debug view (same as `?formguard-debug`) |
| `data-lang`, `data-mode`, `data-chunk-base`, `data-api` | `<script>` | as above |
| `data-block="typo premium_rate parked"` | `<script>` | risky rules: each listed word (`typo`, `parked`, `voip`, `premium_rate`, `unreachable`, `risky`) on, every one not listed off; other words are ignored |
| `data-country-code="NL,BE"` | `<script>` | phone countries, as `country_code=` on the script address (no default country) |
| `data-business-email="1"`, `data-disposable-email="1"` | `<script>` | as `business_email=` / `disposable_email=` on the script address |
| `data-allowed-countries="US CA"` | `<script>` | phone allowed countries, no default country (older name). The list goes to the API with the number, so the token carries `country_not_allowed` and a server verifier sees it |
| `data-formguard="email\|phone\|url\|off"` | field | force a field type, or leave it alone |
| `data-formguard="off\|on"` | form | skip a form / force checking (e.g. a login-like form) |
| `data-formguard-country="US"` | field or ancestor | default country for national phone numbers |

**`allow`** — the site owner's exceptions. An allowed field never blocks and shows no message;
it is still sent to the API as usual and its token is unchanged (a server verifier applies its
own allow-list). It only ever un-blocks.

- `allow.domains`: email domains (A-label, lowercase; `example.org` also covers
  `mail.example.org`). Domains are not personal data, so they are listed in the page.
- `allow.url`: a same-origin URL for single allowed values, which must not be listed in the
  page (a hash of an address can be tested against any candidate address). Only when the API's
  verdict for a field would block, and before any message is shown, the widget posts
  `{"hash": "<binding hash>"}` there (spec §2 email hash for email, §3 value hash for phone/URL —
  the same hash the API already receives; never a value) and expects `{"allowed": true|false}`.
  A clear answer is cached per value. Anything else — a network error, a status other than 200
  (a rate limit, a security plugin guarding the REST API), a body without a boolean `allowed`,
  or no answer within `timeout` — is "unknown": the field shows nothing and does not block in
  the browser (fail open; the site's server still applies its allow-list and rules). Unknown
  answers are not cached: the next submit attempt asks again. A submit waits for the answer.
  The WordPress plugin's `formguard/v1/allowed` route answers it (rate-limited per IPv4 address
  or IPv6 /64).
- `allow.hashes`: binding hashes listed inline. They are visible to anyone who reads the page;
  use `allow.url` for values that are personal data.

**`report`** — optional, empty by default. When the widget stops a submit in active mode, that
submit never reaches the site's server, so a server-side log cannot see it. With `report` set to
a same-origin URL, the widget then posts `{"token": "…", "form": "<form id or name>",
"fields": ["<blocked field name>", …]}` there (`navigator.sendBeacon`, else `fetch` with
`keepalive`; fire-and-forget, once per token, never delays the visitor). The token is the one the
form already carries; no value is sent. The receiver must trust nothing but the token: verify its
signature, site and expiry and log only entries whose signed status blocks (the WordPress
plugin's `formguard/v1/report` route does this). Monitor mode sends no reports (the submit goes
through to the server anyway).

Precedence: `data-formguard` on the element > selector mapping (`fields` / `forms`, later
selectors win) > auto-detection. A form that is off (attribute or mapping) wins over its fields;
password, payment, hidden and textarea fields are never read, whatever is mapped. Invalid
selectors are ignored (the debug view lists them).

### Languages

`lang: 'auto'` (default) uses `<html lang>`, then the visitor's browser languages
(`navigator.languages`), then English. Built in: English (in the core) and Dutch, German,
French, Spanish, Italian, Portuguese, Polish, Swedish, Danish, Norwegian Bokmål (`nb`; `no`/`nn`
map to it), Finnish and Czech, each a chunk of under 1 KB gzip loaded at start-up when needed (a
message shown before the chunk arrives is repainted). No chunk is loaded when `messages` already
supplies every text, as the WordPress plugin does. The Italian, Portuguese, Polish, Swedish,
Danish, Norwegian, Finnish and Czech texts have not had a native-speaker review yet; one is
recommended (edit `../spec/messages.json`).

Message keys: `email_syntax`, `email_typo` (`{suggestion}` becomes the fix button; without a
corrected address `email_gibberish` is shown instead), `email_disposable`, `email_domain`,
`phone_invalid`, `phone_country`, `phone_type`, `url_invalid`, `url_private`,
`url_unreachable`, `url_parked`, `retry`, `generic`. Reason codes
are never shown to visitors. The texts, the reason → key map and the order that picks one
message when several reasons apply live in `open/spec/messages.json`, shared with the WordPress
plugin and the server SDKs, so a visitor reads the same words wherever the check ran.

### Debug view

`?formguard-debug` in the page URL, `data-debug` on the script tag or `debug: true` loads a
small extra chunk (`formguard.debug.min.js`, about 2 KB gzip; never loaded otherwise) that:

- outlines every visible input: solid green with `type · reason` for checked fields (e.g.
  `email · type=email`, `phone · label/name`, `email · mapping`), dashed grey with
  `not checked · reason` for the others (e.g. `login form`, `mapping off`, `no
  email/phone/url hint`);
- shows a panel with the API in use, the language, checked fields (inside and outside forms),
  skipped forms with their reason, and mappings that match nothing or are invalid.

It re-draws on DOM changes and sends nothing anywhere.

## Public API and events

```js
formguard.check(formOrField)   // Promise<ResultDetail[]>: run all checks (and the API) now
formguard.scan(root?)          // re-scan; runs automatically on DOM changes
formguard.destroy()            // remove listeners
formguard.emailHash(s), formguard.valueHash(s), formguard.canonicalEmail(s)   // spec §2/§3
formguard.version, formguard.config
```

- `formguard:result` on the field (bubbles): `detail = { field, form, type, verdict }`,
  `verdict = { status, reasons, suggestion, source, blocking }`. Fired when the API answered for
  the field, or when its value fails §2.1. `source` is `'api'`, or **`'local'`** for a §2.1
  failure (`status: 'invalid'`, `reasons[0]` = `syntax`, `unsupported_scheme`, or without an API
  answer `too_short` / `too_long` for a phone; the API's other reasons follow). Before the
  unreleased change below it was always `'api'`: code that relies on that should accept
  `'local'`.
- `formguard:block` on the form (bubbles): `detail = { form, fields, monitor }`. In monitor
  mode it reports what active mode would have blocked; the submit goes through.

## How detection works

A field is checked when it is an `<input>` and, in order:

1. `data-formguard` on the field (`off` or a type), then a `fields` selector mapping — win over
   everything below except rule 2 and a form that is off (`data-formguard="off"` or a `forms`
   mapping);
2. **never touched**: `textarea`, `select`, `type=password|hidden|search|checkbox|…`,
   `autocomplete="cc-*|current-password|new-password|one-time-code"`, names/ids like
   `card`, `cvv`, `iban`, `bic`, `pin`, `ssn`, `passport`, `password`, `otp`; disabled/readonly;
3. the form is skipped when it is off (`data-formguard="off"` or `forms` mapping; `on` forces
   checking), has `role="search"`, or is a **login
   form** (exactly one password field, no `autocomplete="new-password"`, fewer than two email
   fields). Registration forms (password confirm, new-password, email confirm) are checked;
4. `type=email|tel|url`; `autocomplete=email|tel|tel-national|url`;
5. for `type=text`: name, id, placeholder, aria-label and label text in several languages
   (`email`, `e-mail`, `courriel`, `correo`; `phone`, `tel`, `mobile`, `telefoon`, `handy`;
   `website`, `url`, `homepage`, …), with exclusions such as `username`, `subject`, `fax`.
   Each hint must be a whole word: it may follow a common prefix (`useremail`, `homephone`,
   `companywebsite`) and take a suffix such as `number`/`nummer`/`nr` or `address`/`adres`, but a
   hint inside another word does not count (`position`, `acquisition` are not `sitio`;
   `cancellation`, `excellent` are not `cell`; `automobile` is not `mobile`; `iphone`, `headphone`
   are not `phone`).
   A field typed only this way may hold free text ("Phone model", "Web designer"), so its value
   is sent only when it is shaped like the type — phone: only digits, spaces and `+()-./` with
   6–20 digits (any script's digits); URL: no whitespace, a dot, at most 2048 characters, no `@`. Anything else is not
   sent and never blocks. (Fields typed by `type=url`, a mapping or `data-formguard` are sent as
   typed.)
6. **labels in 46 languages**: a text field with none of the hints above on a page that is not
   declared English (or with a non-ASCII label) loads the lazy `formguard.labels.min.js` chunk
   (about 5 KB gzip): label words for phone, email, website and name fields in 46 languages,
   Latin and non-Latin (Cyrillic, Greek, Arabic, Hebrew, Devanagari, Thai, CJK, Korean, …),
   with their own exclusions (a fax number is not a phone, a company name or user name is not a
   name). Sources per language are in `src/lazy/labels.ts`. A name field is recognised only to
   be left alone.

`type=tel` is not trusted blindly: a `tel` field whose label or name says quantity, amount,
age, date/day/month/year, birth, postcode/ZIP, PIN/OTP or fax (whole words, in the main
European languages) and names no phone (also not in the label table, when it is loaded), or
whose `maxlength` is under 6, is not a phone field. A `type=tel` / `autocomplete=tel` field
skips only the quantity / age shape — digits only, fewer than 6 (any script's digits: Arabic-Indic,
Persian, full-width) — so junk such as `asdf` or `n/a` in a real phone field is sent and gets
`unparseable`. A phone field typed only by its label is sent only with the phone shape above.

Only what the API verifies is detected: personal names, company names and other free-text
fields are never detected, read or sent (a `name` or `company` mapping is ignored).

Fields that are not rendered (honeypots, collapsed sections, `aria-hidden`, `hidden`, `inert`)
are never checked or blocked on. Event handling is delegated from `window`/`document` (and each
checked form, in the capture phase, for pages whose scripts swallow window listeners), so forms
added later (SPAs, popups) work without re-initialising; a `MutationObserver` adds the token
input for new forms. Fields outside a `<form>` (SPA widgets) get **the API call** and its
messages (one request for all of them, named by `name`, else `id`,
else their type), but there is no token input and no submit to block.

Phone default country: `data-formguard-country` → an intl-tel-input instance on the field
(`intlTelInput.getInstance` / `intlTelInputGlobals.getInstance`), sent as the field's `country`.
The country selected in the same form is sent as `form_country`: a visible `<select>` marked as
a country field (`autocomplete="country"`/`country-name`, or a name/id such as
`billing_country`, `country`, `land`, `pays`) — its value when that is two letters or `+NN`,
else the selected option's text — or a visible text input with `autocomplete="country"` /
`"country-name"`. A free-text input matched only by its name, a hidden field, or a value that
is not shaped like a country (anything but letters, spaces, `- ' . ( )`, or `+digits`; so never
an `@`) is never sent. The page's `<html lang>`, `og:locale`, `http-equiv content-language`,
the `hreflang` of the alternate link that is this page and the `lang` of the form's nearest
ancestor go as request `hints`; for a form with a phone field also the country calling code of
the site's own phone number (`tel:+…` link or JSON-LD `telephone`; only the code, never the
number) and its JSON-LD `addressCountry` — never of a person: `Person` / `Patient` nodes, nodes
with `givenName` / `familyName` / `birthDate` and person-valued keys (`author`, `founder`,
`employee`, `member`, `review`, …) are skipped; read by the small lazy chunk
`formguard.hints.min.js`, loaded with the first request that carries a phone field. All of it is the site's own
public markup: no hidden field and nothing a visitor typed is read for a hint. The API infers
the country of a national-format number from these, the time zone and languages in
`client.fp`, and the request itself (spec §5); the `<html lang>` region is no longer sent as
`country` (since 0.2.0, which the API recognises by `client.v`).

## Value syntax (spec §2.1, the one local check)

Every detected field's value is checked against the shared rules of
[spec §2.1](../spec/README.md) (vectors: `../spec/syntax-vectors.json`) before anything else:
an email address must be one well-formed address (dot-atom local part of 1–64 bytes in any
script, a domain with at least two labels and a real-looking TLD); a phone number only digits
(any script), spaces, `+ ( ) - . /` with one leading (or, on right-to-left pages, trailing) `+`
and an optional extension (`ext. 12`, `x12`, `#12`, `DW 12`, `доб. 12` …), no letters
(vanity numbers are refused) and no second number; a web address `http(s)://` or no scheme, a
domain-shaped host, an optional port and no spaces, quotes or `<>` in the path. Too long
(email 254, phone 64, URL 2048 characters) is a failure too.

A failure is `invalid` with `source: 'local'`, blocks in active mode with the type's message,
and is not undone by the API's answer or the site's allow-list (which is not asked). The value is
still sent when it can be (the API records every check; the address itself never leaves the
browser). When the API gives no answer (down, timeout, 429) the local check still applies and a
phone number must also have 4–17 digits (6–17 with `+`). The rules live in the lazy chunk
`formguard.syntax.min.js`, loaded with the first scan that finds a checkable field.

Fields typed only by their label, name or placeholder may hold free text, so their value is
checked only when it is meant as the type (email: has an `@`; phone: ≥ 6 digits and more digits
than letters; URL: a scheme or `www.`, or a dot and no space) — `n/a` in a "Website" field or
`iPhone 15` in a "Phone model" field stay unchecked. `type=email|tel|url`, `autocomplete`,
`data-formguard` and mapped fields are always checked. Two fields with the same name (two
unnamed email inputs) are sent as `email` and `email_2`; fields beyond the 10 per request are not
sent but still get the syntax check.

## Verdicts (from the API)

The API (spec §5) checks: email — a domain that cannot exist (`name@gmail`), domain exists,
MX / null MX, parked, disposable, free provider, typo suggestion (the part before the `@` never
leaves the browser; its syntax is the local check above); phone — validity per country, line type
(VoIP), premium rate; URL — syntax, scheme, resolves, reachable, parked, private address.

The widget turns the answer into a decision with the one blocking table of spec §5, driven by
the API's `status` (the widget keeps no list of its own saying which reasons are "hard"):

| API status | Blocks? |
|---|---|
| `invalid` | always (e.g. no MX, disposable, a URL whose domain does not exist) |
| `risky` | only for a reason whose rule is on: `email.blockTypo` (default on), `phone.blockPremiumRate` (on), `email.blockParked`, `url.blockParked`, `phone.blockVoip`, `url.blockUnreachable` (off); any other risky reason with `blockRisky` (off) |
| `valid`, `unknown` | never (`free_provider` is information) |

Optional site settings (spec §5.2): `email.blockFree` makes `free_provider` block (not on
`unknown`); `email.blockDisposable: false` lets `disposable` pass (other reasons of an
`invalid` answer still block). A typo suggestion that does not block is shown as a hint with
the one-click fix. A blocking typo suggestion also gets a **"Use my address anyway"** button
(spec §5.1): it re-checks the same value with `confirmed: true`, the API answers
`typo_confirmed`, and the confirmation holds for that exact value only.
`rules.phone.allowedCountries` goes to the API with the number (`allowed_countries`), never as
its `country`: the API tries every allowed country for a number written without a country code
(spec §5.2), and the token carries `country_not_allowed` plus the number's country (`c`); the
widget also applies the list to the region the API found (`details.region`). Older rule names (`email.blockRole`, `email.blockGibberish`) are accepted
and have no effect: the API never inspects the part before the `@`.

Messages go after the field — after an intl-tel-input wrapper, and out of a one-row flex
container (a newsletter bar), so they never squeeze beside the field — as a `<fg-msg>` element
with its own colours (a background of its own when red text would be unreadable on the site's
background, W3C brightness rule). The field gets `aria-invalid` and `aria-describedby`, put back
if a form plugin removes them while the message is shown; one polite live region per form
announces the message. A field that held a blocked value and is then emptied by page code
without an input event still holds the submit.
No API answer (not sent, timeout, error) → no API verdict; only the local syntax check (above)
can show a message and block.

## API, token and submit

- On blur the field's payload is prepared (email: hash); 300 ms later one
  `POST {api}/v1/check` carries all detected fields of the form (max 10). There is no key:
  the API identifies the site by the request's `Origin` (the browser sets it).
  Results are cached per value hash; the response token (an opaque string; v2 tokens carry the
  site domain, `sd`) is written to `<input type="hidden" name="formguard_token">` in the form.
- The token is bound to the values: editing a field clears the hidden input at once. On submit,
  if anything is not settled (value changed, API still answering), the submit is held,
  re-checked, and released after at most `timeout` (2.5 s). Timeout / network error / non-2xx →
  **fail open** for everything but §2.1 syntax: no API messages, no token (server verifiers then
  apply their `fail_mode`, after their own §2.1 check).
  A failed API call is retried on the next submit attempt, so a fail-closed site's "submit again"
  works once the API is back.
- Submit interception runs in the capture phase on `window` for both `click` on submit buttons
  and `submit`, and calls `stopImmediatePropagation()` only when blocking or holding, so AJAX
  form plugins (Contact Form 7, WPForms, Elementor, …) never see a blocked attempt. A held
  submit is re-dispatched the way it started (`button.click()` or `form.requestSubmit()`), so
  their handlers and native constraint validation run normally. When everything is settled and
  valid the widget does not touch the event.
- While a pointer is down, message changes are queued until after the click: a message appearing
  under the field being left would otherwise move the submit button away from the cursor.

## Privacy rule (enforced by tests)

- Email → `{ name, type, domain, hash }` only. Not hashable (no `@`, no domain, IDNA failure)
  → not sent, no verdict.
- Phone and URL values are sent as typed (spec §1) — except a value containing `@` (an email
  address in the wrong field, `mailto:`, URL userinfo `user@host`): not sent, no verdict, no
  message. Names and other free text are never read.
- Textarea, password, payment-like and hidden fields are never read (`classify()` rejects them
  before `.value` is touched).
- API calls and lazy-chunk downloads use referrer policy `origin`: the `Referer` header carries
  the site's origin only, never the page's path or query, even under a page policy of
  `unsafe-url` (`test/e2e.test.ts`).
- `page` is `location.origin + location.pathname`: the query string and fragment are dropped
  because they can carry personal data (e.g. `?email=…`); a path holding an `@` (or `%40`) is
  sent as `/`; a path is cut so `page` fits the API's 2048 characters.
- One out-of-range field never costs the others their check: a field name is sent without
  control characters and cut to 128 characters, a phone country hint that is not two
  letters is left out, and the form country and page hints are cut to the API's limits (by
  code point, never half a character).
- `test/controller.test.ts` intercepts `fetch` and asserts that no request contains the full
  address, its local part, the textarea, password, card number, hidden field or name, even when
  the address is in the page URL, and that no request body holds anything email-like when an
  address is typed into a phone or URL field. `test/e2e.test.ts` asserts the same in Chromium for
  every request except the site's own form POST.

## Spec §2 implementation notes (IDNA subset)

The hash needs UTS-46 IDNA. The core uses the browser's URL parser (UTS-46 mapping +
Punycode) and re-applies the IDNA2008 rules the reference (`idna.encode(…, uts46=True,
transitional=False)`) enforces and the URL parser does not: LDH-only ASCII labels (no `_`),
hyphen rules, empty-label and length limits, A-label round-trip, PVALID approximated by general
category (Ll Lu Lo Lm Nd Mn Mc minus Default_Ignorable, ignorable blocks, old Hangul jamo and the
RFC 5892 exceptions), CONTEXTO rules, and the RFC 5893 Bidi rule per label (Bidi_Class
approximated by script, since JS regexps have no Bidi_Class). CONTEXTJ (ZWJ/ZWNJ) is left to the
URL parser. Trimming uses Python's `str.strip()` whitespace set, not `String.prototype.trim()`.

Verified: all `../spec/vectors.json` vectors (Node, and Chromium on both the Web Crypto and the
fallback SHA-256 path) and a 3,089-case differential corpus against the Python reference
(`test/gen_idna_cases.py` → `test/fixtures/idna_cases.json`): 0 divergences in Node 20 and in
Chromium 149. Known theoretical gaps: Unicode-version differences between the browser and
Python's tables; browsers whose URL parser applies Bidi domain-wide may reject an all-digit label
next to an RTL label that Python accepts. A domain the subset cannot convert is "not hashable":
it is never sent and gets no verdict — when it passes the §2.1 shape (an IDN domain), it is not
blocked either; an ASCII domain IDNA refuses (`ab--cd.example`, `a_b.com`) fails §2.1.

Web Crypto (`crypto.subtle`) is used for SHA-256 where available. It exists only in secure
contexts, so on plain-HTTP pages a 1 KB FIPS 180-4 implementation (`src/sha256.ts`) is used.

## Sizes (measured, esbuild minified, gzip -9)

<!-- sizes:begin - generated from dist/sizes.json when the public repository is exported; do not edit by hand -->

| File | Raw | Gzip | Loaded when |
|---|---|---|---|
| `formguard.min.js` (core, IIFE) | 38,954 B | **15,342 B** | always (gate: ≤ 15,360 B) |
| `esm/index.js` (core, ESM) | 37,953 B | 15,062 B | always (bundlers) |
| `formguard.labels.min.js` | 16,191 B | 5,507 B | a text field with no hint on a non-English page (47-language label table) |
| `formguard.syntax.min.js` | 3,436 B | 1,701 B | with the first checkable field (value syntax, spec §2.1) |
| `formguard.hints.min.js` | 1,931 B | 1,179 B | with the first request that carries a phone field (the site's own phone markup) |
| `formguard.sha256.min.js` | 1,234 B | 816 B | the page has no Web Crypto (plain `http:`) |
| `formguard.site.min.js` | 900 B | 540 B | the site's allow-list URL or `report` is used |
| `formguard.debug.min.js` | 4,007 B | 2,081 B | `?formguard-debug` / `data-debug` only |
| `formguard.lang-<code>.min.js` | 1,215–1,572 B | 630–755 B | the page is in that language (12 chunks: cs da de es fi fr it nb nl pl pt sv) |

A page with an email and a phone field loads the core only (about 15.0 KB gzip), plus one language
chunk of under 1 KB when the page is not in English.
<!-- sizes:end -->

All files are ASCII-only (non-ASCII characters are `\u` escapes), so a page served in another
charset cannot garble them. Most of the core is the spec §2 email canonicalisation (IDNA subset + SHA-256 fallback),
which keeps the full address in the browser.

## 0.3.1 (2026-12-09)

- Value syntax in the browser (spec §2.1, above): junk before the `@`
  (`>!@#$%^&*().t t@example.com`), addresses without a domain, phone numbers with letters, web
  addresses with spaces or another scheme, and over-long values now get a message and block —
  also when the API is down. `Verdict.source` is now `'api' | 'local'` (public type widened).
- A phone or URL value containing an `@` (an address in the wrong field) gets the syntax message
  instead of silence; it is still never sent.
- Two fields with the same name are both checked (`email`, `email_2`); fields beyond the 10 per
  request get the syntax check.
- New lazy chunk `formguard.syntax.min.js` (about 1.7 KB gzip), loaded with the first checkable
  field.

## Development

```sh
npm install          # dev deps only (esbuild, typescript, vitest, happy-dom, playwright-core)
npm run build        # dist/ + dist/types
npm test             # build + unit tests + size gate + Chromium e2e (test/fixtures/v2.html = the one-line install)
```

The e2e test uses `playwright-core`, which does not bring a browser of its own: install Chromium
once with `npx playwright-core install chromium` (it goes to `~/.cache/ms-playwright`; CI does
the same with `--with-deps`). The test itself downloads nothing and starts no server (pages and
the mock API are served through `page.route`).

## Licence

MIT (`LICENSE`). No third-party code is bundled.

### NOTICE: third-party data

- **Label table** (`src/lazy/labels.ts`, built into the lazy chunk `formguard.labels.min.js`
  and `esm/chunks/labels-*.js`): field-label words in 46 languages, mostly from the English
  Wiktionary translation tables (https://en.wiktionary.org), licensed **CC BY-SA 4.0**
  (https://creativecommons.org/licenses/by-sa/4.0/), normalised and stemmed by FormGuard. The
  table is therefore shared under CC BY-SA 4.0 as well; the attribution is kept in the chunk's
  banner and in a `/*!` comment that minifiers keep. Everything else in this package is MIT.

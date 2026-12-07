# FormGuard widget

Browser snippet that checks email, phone, URL and name fields as the visitor leaves them,
shows an inline message (with a one-click fix for typos like `gmial.com`), and blocks the
submit when a field is invalid. Free, MIT, no runtime dependencies in the core.

**The full email address never leaves the browser.** The check API receives the email domain
and a SHA-256 hash of the normalised address (protocol v1, `../spec/README.md`). Message
(textarea), password and payment fields are never read.

## Install

Snippet (any site):

```html
<script src="https://formguard.org/v1/formguard.min.js" data-site-key="fg_pub_…" async></script>
```

Self-hosted: copy `dist/formguard*.min.js` (the core, `formguard.email.min.js`,
`formguard.phone.min.js` and the language chunks `formguard.lang-{nl,de,fr,es}.min.js`) into one
directory; the core loads the lazy chunks from the directory it was loaded from (or
`data-chunk-base`).

npm / bundlers:

```js
import { init } from 'formguard';
const fg = init({ siteKey: 'fg_pub_…' });
```

The ESM build loads the chunks with `import()`, so your bundler splits them out.

Without a site key (or with `api: ''`) the widget runs **local checks only**: no requests, no
token.

## Configuration

Sources, later wins: built-in defaults → `data-` attributes on the `<script>` tag →
`window.formguard = {…}` set before the script loads (then replaced by the API object) →
`init({…})` for the ESM build.

```js
window.formguard = {
  siteKey: 'fg_pub_…',
  api: 'https://api.formguard.org',   // '' = local checks only
  mode: 'active',                      // 'monitor': never blocks or shows messages, only reports
  lang: '',                            // en | nl | de | fr | es; default from <html lang>
  messages: { nl: { email_free: '…' } }, // or a flat { key: text } for every language
  timeout: 2500,                       // ms; API calls and submit holds never wait longer
  signals: true,                       // send time zone / screen / language hints in client.fp
  chunkBase: '',                       // where the formguard.*.min.js chunks live
  rules: {
    email: { blockDisposable: true, blockRole: false, blockFree: false, blockGibberish: false, blockTypo: false },
    phone: { allowedCountries: [], blockVoip: false },   // ISO 3166-1 alpha-2
    url:   { blockUnreachable: false },
    name:  { blockUrl: true, blockProfanity: false, blockGibberish: false, blockTooShort: false },
  },
  on: { result(detail) {}, block(detail) {} },
};
```

| Attribute | Where | Meaning |
|---|---|---|
| `data-site-key`, `data-api`, `data-mode`, `data-lang`, `data-chunk-base` | `<script>` | as above |
| `data-block="disposable role free"` | `<script>` | email blocking rules (listed = blocked) |
| `data-allowed-countries="NL BE"` | `<script>` | phone allowed countries |
| `data-formguard="email\|phone\|url\|name\|off"` | field | force a field type, or leave it alone |
| `data-formguard="off\|on"` | form | skip a form / force checking (e.g. a login-like form) |
| `data-formguard-country="NL"` | field or ancestor | default country for national phone numbers |

Message keys: `email_syntax`, `email_typo` (`{suggestion}` becomes the fix button),
`email_disposable`, `email_role`, `email_free`, `email_gibberish`, `email_domain`,
`email_blocked`, `phone_invalid`, `phone_country`, `phone_type`, `url_invalid`, `url_private`,
`url_unreachable`, `url_parked`, `name_invalid`, `name_url`, `retry`, `generic`. Reason codes
are never shown to visitors. The texts, the reason → key map and the order that picks one
message when several reasons apply live in `open/spec/messages.json`, shared with the WordPress
plugin and the server SDKs, so a visitor reads the same words wherever the check ran.

English is built into the core; Dutch, German, French and Spanish are ~0.7–0.8 KB gzip chunks
loaded at start-up for a page in that language (a message shown before the chunk arrives is
repainted). No chunk is loaded when `messages` already supplies every text, as the WordPress
plugin does.

## Public API and events

```js
formguard.check(formOrField)   // Promise<ResultDetail[]>: run all checks (and the API) now
formguard.scan(root?)          // re-scan; runs automatically on DOM changes
formguard.destroy()            // remove listeners
formguard.emailHash(s), formguard.valueHash(s), formguard.canonicalEmail(s)   // spec §2/§3
formguard.version, formguard.config
```

- `formguard:result` on the field (bubbles): `detail = { field, form, type, verdict }`,
  `verdict = { status, reasons, suggestion, source: 'local'|'api', blocking }`.
- `formguard:block` on the form (bubbles): `detail = { form, fields, monitor }`. In monitor
  mode it reports what active mode would have blocked; the submit goes through.

## How detection works

A field is checked when it is an `<input>` and, in order:

1. `data-formguard` on the field (`off` or a type) — wins over everything below except rule 2
   and `data-formguard="off"` on the form;
2. **never touched**: `textarea`, `select`, `type=password|hidden|search|checkbox|…`,
   `autocomplete="cc-*|current-password|new-password|one-time-code"`, names/ids like
   `card`, `cvv`, `iban`, `bic`, `pin`, `ssn`, `passport`, `password`, `otp`; disabled/readonly;
3. the form is skipped when it has `data-formguard="off"`, `role="search"`, or is a **login
   form** (exactly one password field, no `autocomplete="new-password"`, fewer than two email
   fields). Registration forms (password confirm, new-password, email confirm) are checked;
4. `type=email|tel|url`; `autocomplete=email|tel|tel-national|url|name|given-name|family-name|additional-name`;
5. for `type=text`: name, id, placeholder, aria-label and label text in several languages
   (`email`, `e-mail`, `courriel`, `correo`; `phone`, `tel`, `mobile`, `telefoon`, `handy`;
   `website`, `url`, `homepage`; `name`, `first_name`, `voornaam`, `nachname`, `nom`, …), with
   exclusions such as `username`, `company_name`, `subject`.

Fields that are not rendered (honeypots, collapsed sections, `aria-hidden`, `hidden`, `inert`)
are never checked or blocked on. Event handling is delegated from `window`/`document`, so forms
added later (SPAs, popups) work without re-initialising; a `MutationObserver` adds the token
input and preloads chunks for new forms. Fields outside a `<form>` get local checks and
messages, but no API call, token or submit blocking.

Phone default country: `data-formguard-country` → an intl-tel-input instance on the field
(`intlTelInput.getInstance` / `intlTelInputGlobals.getInstance`) → the region of `<html lang>`
(`nl-NL` → NL; plain `nl` → none). Without a country, national-format numbers get only the
basic check; `+`/`00` numbers are validated per country.

## Checks

| Type | Local (instant) | API (spec §5) |
|---|---|---|
| email | syntax (pragmatic, accepts internationalised addresses), typo suggestion (typo map + edit distance to top domains), role account, free provider, gibberish local part, disposable (probable) | domain exists, MX / null MX, parked, disposable (fresh list) |
| phone | characters/length; per-country length + leading digits (libphonenumber-js `min`), allowed countries | full libphonenumber validity, line type (VoIP), premium rate |
| url | syntax (bare `example.org` → `https://`), scheme (`javascript:`, `ftp:` … rejected), special-use / internal names (`localhost`, `.local`, `.internal`, `.lan`, `.home.arpa`, `.localdomain` → `private_address`) | resolves, reachable, parked, private IP address |
| name | contains URL, too short (1 letter), small whole-word profanity list, gibberish | — (names are never sent) |

Default severity: `syntax`, phone `unparseable`/`invalid_for_region`/`too_short`/`too_long`/
`country_not_allowed`, URL `syntax`/`unsupported_scheme`/`private_address`, name `contains_url` → **invalid**
(blocks). `role_account`, `free_provider`, `gibberish`, `typo_suspected`, name `profanity`/
`too_short` → **risky** (shown only as a typo hint; blocks only if a rule says so). API
`invalid` blocks; `unknown` never blocks.

**Disposable is probabilistic locally.** The disposable list ships as a Golomb-coded set
(false-positive rate 2^-14 ≈ 0.006 % per lookup, measured 0.0055 %; see `../lists/README.md`).
A local hit is "risky" and never blocks on its own; it blocks only when the API confirms it
(and `blockDisposable` is on). When the API is unreachable, a local disposable hit stays risky.

The gibberish heuristic is deliberately conservative: only Latin-script strings of ≥ 6 letters
are judged (keyboard runs, 4× repeated letters, no vowels in ≥ 8 letters, 9+ consonants in a
row, repeated 2–3-letter chunks). Non-Latin scripts and short names are never flagged.

## API, token and submit

- On blur, local checks run immediately; 300 ms later one `POST {api}/v1/check` carries all
  checked fields of the form (max 10). Results are cached per value hash; the response token is
  written to `<input type="hidden" name="formguard_token">` in the form.
- The token is bound to the values: editing a field clears the hidden input at once. On submit,
  if anything is not settled (value changed, chunk or API still loading), the submit is held,
  re-checked, and released after at most `timeout` (2.5 s). Timeout / network error / non-2xx →
  **fail open**: local verdicts only, no token (server verifiers then apply their `fail_mode`).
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

- Email → `{ name, type, domain, hash, flags }` only. Not hashable or syntax-invalid → not sent.
- Phone and URL values are sent in full (spec §1). Names are never sent.
- Textarea, password, payment-like and hidden fields are never read (`classify()` rejects them
  before `.value` is touched).
- `page` is `location.origin + location.pathname`: the query string and fragment are dropped
  because they can carry personal data (e.g. `?email=…`).
- `test/controller.test.ts` intercepts `fetch` and asserts that no request contains the full
  address, its local part, the textarea, password, card number, hidden field or name, even when
  the address is in the page URL. `test/e2e.test.ts` asserts the same in Chromium for every
  request except the site's own form POST.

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
it is checked locally, never sent, and not reported as a syntax error.

Web Crypto (`crypto.subtle`) is used for SHA-256 where available. It exists only in secure
contexts, so on plain-HTTP pages a 1 KB FIPS 180-4 implementation (`src/sha256.ts`) is used.

## Sizes (measured, esbuild minified, gzip -9)

| File | Raw | Gzip | Loaded when |
|---|---|---|---|
| `formguard.min.js` (core, IIFE) | 34,685 B | **13,763 B** | always (gate: ≤ 15,360 B) |
| `esm/index.js` (core, ESM) | 33,691 B | 13,484 B | always |
| `formguard.email.min.js` | 41,402 B | 26,772 B | the page has an email field |
| `formguard.phone.min.js` | 123,333 B | 29,727 B | the page has a phone field |
| `formguard.lang-nl.min.js` | 1,473 B | 715 B | the page is in that language |
| `formguard.lang-de.min.js` | 1,740 B | 798 B | the page is in that language |
| `formguard.lang-fr.min.js` | 1,852 B | 797 B | the page is in that language |
| `formguard.lang-es.min.js` | 1,653 B | 784 B | the page is in that language |

Phone metadata: `min` was chosen (per-country length + leading digits). For comparison the
phone chunk is 34.3 KB gzip with `mobile` and 49.9 KB with `max` metadata; the API runs full
metadata and is authoritative for validity and line type. When the API has checked a number,
a local `invalid_for_region` / `too_short` / `too_long` that the API did not report is dropped
(the two metadata releases can differ for a while, e.g. Zimbabwe's 2026 renumbering); if the
API could not check (`unknown`) or was not reached, the local verdict stands. Keep the
libphonenumber-js version and the API's `phonenumbers` pin on the same metadata release
(libphonenumber-js 1.13.18 = metadata 9.0.45 = `phonenumbers==9.0.45`). The core pre-check
accepts 4-digit national and 6-digit international numbers (the shortest valid ones in the
metadata, e.g. Niue `7012`, `+43 1110`), like the server SDKs.

## Development

```sh
npm install          # dev deps only (esbuild, typescript, vitest, happy-dom, libphonenumber-js, playwright-core)
npm run lists        # regenerate src/generated/* from ../lists
npm run build        # dist/ + dist/types
npm test             # build + unit tests + size gate + Chromium e2e
```

The e2e test uses `playwright-core` with an already installed Chromium
(`~/.cache/ms-playwright`); it never downloads browsers and starts no server (pages and the
mock API are served through `page.route`).

## Licence

MIT (`LICENSE`). Bundled: libphonenumber-js (MIT; its metadata derives from Google libphonenumber, Apache-2.0) in the phone chunk; cyrb53 (public domain) in the email
chunk; the disposable list is CC0.

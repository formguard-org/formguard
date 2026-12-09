# FormGuard

**Catch the typo, keep the customer.** Free email, phone and URL checks for every form: one
script tag, no account, no key.

[![npm @formguard-org/formguard](https://img.shields.io/npm/v/@formguard-org/formguard?label=npm%20%40formguard-org%2Fformguard)](https://www.npmjs.com/package/@formguard-org/formguard)
[![npm formguard-verify](https://img.shields.io/npm/v/formguard-verify?label=npm%20formguard-verify)](https://www.npmjs.com/package/formguard-verify)
[![PyPI formguard-verify](https://img.shields.io/pypi/v/formguard-verify?label=PyPI%20formguard-verify)](https://pypi.org/project/formguard-verify/)
[![Packagist formguard/server-sdk](https://img.shields.io/packagist/v/formguard/server-sdk?label=Packagist%20formguard%2Fserver-sdk)](https://packagist.org/packages/formguard/server-sdk)
[![CI](https://github.com/formguard-org/formguard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/formguard-org/formguard/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/github/license/formguard-org/formguard)](#licences)

[![A visitor types john@gmial.com; FormGuard asks "Did you mean john@gmail.com?" and one click fixes it](.github/assets/formguard-demo.gif)](https://formguard.org/demo/)

```html
<script src="https://formguard.org/v1/formguard.min.js" defer referrerpolicy="origin"></script>
```

That line is the whole install, on any site. **[Try the live demo](https://formguard.org/demo/)** ·
[Install options](https://formguard.org/install/) · [Docs](https://formguard.org/docs/) ·
[WordPress plugin](https://formguard.org/wordpress/) · [formguard.org](https://formguard.org/)

## Why FormGuard

Most bad form entries are honest mistakes: `gmial.com`, `hotmial.com`, `yourcompany.con`, a phone
number with a digit missing. Each one is a confirmation email that bounces or a lead you cannot
call back. FormGuard checks the email, phone and web-address fields as the visitor leaves them and
shows a short message under the field, with a one-click fix for typos.

- **Catches** provider typos (with the suggested fix), disposable inboxes, domains that cannot
  receive mail, phone numbers that cannot exist in their country (or are outside the countries you
  serve), and links that do not resolve.
- **Free for every site, commercial ones included.** No account, no key, no trial, no credits.
  The script finds the fields by itself; your forms stay as they are.
- **Private by design.** The readable email address never leaves the browser: the check API
  receives the domain and a one-way hash of the address. Message, password and payment fields are
  never read. Details: [privacy model](https://formguard.org/docs/privacy-model/),
  [what data is processed](https://formguard.org/data/).
- **Small and safe.** About 15 KB gzip core, no runtime dependencies, messages in 13 languages.
  If the API cannot be reached the form works as usual (fail open).
- **Verifiable.** Every result is signed (Ed25519). Your server can confirm it offline with the
  verifier for Node, Python or PHP, bound to the values that were actually submitted.
- **Open source.** The script, the WordPress plugin, the verifiers, the protocol with its test
  vectors and the lists the API checks against are all in this repository.

**What it is not.** FormGuard is a data-quality aid for real visitors, not a bot blocker or a spam
filter: it does not stop a determined bot, and it cannot know that a valid address belongs to
someone else. Checks in the browser can be bypassed, so enforce them on your server with a verifier
if it matters.

## Install

| Where | How |
|---|---|
| Any website | the `<script>` line above ([quick start](https://formguard.org/docs/quick-start/)) |
| WordPress | the plugin from [formguard.org/wordpress](https://formguard.org/wordpress/): Contact Form 7, WPForms, Elementor, Gravity Forms, Fluent Forms, Forminator, Ninja Forms, Formidable, WooCommerce, comments |
| Bundlers (React, Vue, Next.js, …) | `npm install @formguard-org/formguard` ([React / Next.js guide](https://formguard.org/docs/react-nextjs/)) |
| Google Tag Manager | the [tag template](https://github.com/formguard-org/gtm-template) ([guide](https://formguard.org/docs/google-tag-manager/)) |
| Site builders | [Webflow](https://formguard.org/docs/webflow/), [Wix](https://formguard.org/docs/wix/), [Shopify](https://formguard.org/docs/shopify/), [Squarespace](https://formguard.org/docs/squarespace/), [Framer](https://formguard.org/docs/framer/), [HubSpot](https://formguard.org/docs/hubspot/) |

With a bundler:

```js
import { init } from '@formguard-org/formguard';
init(); // same defaults as the script tag; options in open/widget/README.md
```

Optionally verify the signed result on your server
([server-side verification](https://formguard.org/docs/server-side-verification/)):

```sh
npm install formguard-verify           # Node
pip install formguard-verify           # Python (import formguard_verify)
composer require formguard/server-sdk  # PHP
```

## Packages

| Directory | What | Install | Licence |
|---|---|---|---|
| [`open/widget/`](open/widget/) | Browser script (TypeScript, no runtime dependencies), about 15 KB gzip core | the `<script>` line, or `npm install @formguard-org/formguard` | MIT |
| [`open/wordpress/`](open/wordpress/) | WordPress plugin (the form plugins listed above) | zip from [formguard.org/wordpress](https://formguard.org/wordpress/) | GPL-2.0-or-later |
| [`open/server-sdk/node/`](open/server-sdk/node/) | Node verifier: offline Ed25519 token verification, TypeScript types | `npm install formguard-verify` | MIT |
| [`open/server-sdk/python/`](open/server-sdk/python/) | Python verifier (import `formguard_verify`), Django helper | `pip install formguard-verify` | MIT |
| [`open/server-sdk/php/`](open/server-sdk/php/) | PHP verifier ([mirror for Composer](https://github.com/formguard-org/server-sdk-php)) | `composer require formguard/server-sdk` | MIT |
| [`open/gtm-template/`](open/gtm-template/) | Google Tag Manager tag template ([mirror for the gallery](https://github.com/formguard-org/gtm-template)) | import `template.tpl` in Tag Manager | Apache-2.0 (the template only) |
| [`open/spec/`](open/spec/) | Protocol v2, reference hashing, test vectors, visitor messages | — | MIT |
| [`open/lists/`](open/lists/) | The lists the API checks against: disposable domains, relays that are never disposable, free-mail providers, role prefixes, typo map and typo endings, TLDs | — | MIT; `disposable_domains.txt` CC0 1.0 (upstream); Mailcheck lists MIT (Received Inc) |

## How it works

1. The script finds the email, phone and URL fields and, when the visitor leaves one, asks the
   free check API at `api.formguard.org`. For an email it sends the domain and a SHA-256 hash of
   the normalised address, never the address itself.
2. The API answers with a status, a reason and, for typos, a suggestion, signed with Ed25519. The
   script shows the message in the visitor's language and holds the submit when a field is
   invalid (or risky under a rule you switched on). Every check is answered by the API; the script, the plugin and the verifiers do no
   checking of their own.
3. The signed result travels with the form as `formguard_token`. A verifier on your server checks
   the signature and that the submitted values are the ones that were checked.

The check API is a hosted service and is not part of this repository. More:
[how it works](https://formguard.org/how-it-works/), [protocol](https://formguard.org/docs/protocol/),
[API reference](https://formguard.org/docs/api/), [reason codes](https://formguard.org/docs/reason-codes/).

## Docs, guides and free tools

- **Docs** ([all](https://formguard.org/docs/)): [quick start](https://formguard.org/docs/quick-start/) ·
  [configuration](https://formguard.org/docs/configuration/) ·
  [form plugins](https://formguard.org/docs/form-plugins/) ·
  [self-hosting the script](https://formguard.org/docs/self-hosting/) ·
  [troubleshooting](https://formguard.org/docs/troubleshooting/)
- **Guides** ([all](https://formguard.org/guides/)): [email typo correction](https://formguard.org/guides/email-typo-correction/) ·
  [block disposable email addresses](https://formguard.org/guides/block-disposable-email-addresses/) ·
  [international phone number validation](https://formguard.org/guides/international-phone-number-validation/) ·
  [server-side form validation](https://formguard.org/guides/server-side-form-validation/) ·
  [WooCommerce checkout](https://formguard.org/guides/woocommerce-checkout-email-validation/)
- **Free tools** ([all](https://formguard.org/tools/)): [disposable email checker](https://formguard.org/tools/disposable-email-checker/) ·
  [email domain checker](https://formguard.org/tools/email-domain-checker/) ·
  [phone number validator](https://formguard.org/tools/phone-number-validator/) ·
  [URL checker](https://formguard.org/tools/url-checker/)

If FormGuard saves you a bounced email, a star on this repository helps other developers find it.

## Licences

Each directory carries its own `LICENSE` file; the table above is a summary.

- **MIT**: `open/widget/`, `open/server-sdk/*`, `open/spec/`, `open/lists/` (except as below),
  and anything else not listed here (root `LICENSE`).
- **CC0 1.0**: `open/lists/disposable_domains.txt`, taken from
  [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)
  (see `open/lists/LICENSE-CC0-1.0.txt`).
- **MIT, © 2012 Received Inc**: the `mailcheck_*` lists in `open/lists/typo_endings.json`,
  taken from [Mailcheck](https://github.com/mailcheck/mailcheck) (notice in `open/lists/LICENSE`).
  `open/lists/tlds.txt` is the IANA list of top-level domains.
- **GPL-2.0-or-later**: `open/wordpress/`, as the wordpress.org plugin directory requires. The
  plugin bundles the MIT PHP verifier, which is compatible.
- **Apache-2.0**: `open/gtm-template/` only, because Google's Community Template Gallery
  requires it. It contains the tag template, not the browser script, which stays MIT.

## Layout

The paths keep their `open/` prefix so that generators, build scripts and package metadata work
unchanged. Each package builds on its own; see its README.

```
open/spec/         protocol v2 (README.md), vectors.json, messages.json (+ gen_messages.mjs)
open/lists/        lists + build.mjs (validates them)
open/widget/       npm test   (build, unit tests, bundle-size gate)
open/server-sdk/   node: npm test · python: pytest · php: composer test
open/wordpress/    build.sh assembles the plugin; composer test / composer lint
open/gtm-template/ template.tpl, metadata.yaml, tests/check.mjs
```

Every push runs the tests of every package in GitHub Actions (`.github/workflows/ci.yml`).

## Contributing and security

- How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md)
- Reporting a vulnerability: [SECURITY.md](SECURITY.md); please do not open a public issue
- Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Questions and ideas: [issues](https://github.com/formguard-org/formguard/issues) ·
  website: [formguard.org](https://formguard.org/)

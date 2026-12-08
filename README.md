# FormGuard

Free form-field checks for email, phone and URL fields, answered by the free FormGuard check API.
One line installs it — no account, no key. Visitors see a short message under the field and can
fix a typo like `gmial.com` in one click; your server can verify the API's signed verdict when
the form is submitted.

**The full email address never leaves the browser.** The FormGuard check API receives the email
domain and a one-way hash of the normalised address. Message, password and payment fields are
never read.

This repository holds everything that runs on your site or your server: the browser script, the
WordPress plugin, the server-side verifiers, the protocol and the lists the API checks against.
The check API itself (`api.formguard.org`) is a hosted service and is not part of this
repository; it answers every check — the script, the plugin and the verifiers do no checking of
their own, and if the API cannot be reached the form works as usual.

Website and documentation: https://formguard.org

- Quick start: https://formguard.org/docs/quick-start
- Configuration: https://formguard.org/docs/configuration
- Server-side verification: https://formguard.org/docs/server-side-verification
- Form plugins: https://formguard.org/docs/form-plugins
- Self-hosting the script: https://formguard.org/docs/self-hosting
- Privacy model: https://formguard.org/docs/privacy-model

## Packages

| Directory | What | Install | Licence |
|---|---|---|---|
| [`open/widget/`](open/widget/) | Browser script (TypeScript, no runtime dependencies), about 15 KB gzip core | the `<script>` snippet, or build it here (`npm run build && npm pack`, see its README) | MIT |
| [`open/wordpress/`](open/wordpress/) | WordPress plugin (Contact Form 7, WPForms, Elementor, Gravity Forms, Fluent Forms, Forminator, Ninja Forms, Formidable, WooCommerce, comments) | zip from [formguard.org/wordpress](https://formguard.org/wordpress/) | GPL-2.0-or-later |
| [`open/server-sdk/node/`](open/server-sdk/node/) | Node verifier: offline Ed25519 token verification and email hashing | build it here (`npm install && npm pack`, see its README) | MIT |
| [`open/server-sdk/python/`](open/server-sdk/python/) | Python verifier (import `formguard_verify`), Django helper | `pip install "git+https://github.com/formguard-org/formguard#subdirectory=open/server-sdk/python"` | MIT |
| [`open/server-sdk/php/`](open/server-sdk/php/) | PHP verifier | Composer, from [formguard-org/server-sdk-php](https://github.com/formguard-org/server-sdk-php) (see its README) | MIT |
| [`open/spec/`](open/spec/) | Protocol v2, reference hashing, test vectors, visitor messages | — | MIT |
| [`open/lists/`](open/lists/) | The lists the API checks against: disposable domains, relays that are never disposable, free-mail providers, role prefixes, typo map and typo endings, TLDs | — | MIT; `disposable_domains.txt` CC0 1.0 (upstream); Mailcheck lists MIT (Received Inc) |
| [`open/gtm-template/`](open/gtm-template/) | Google Tag Manager tag template | import `template.tpl` in Tag Manager (see its README) | Apache-2.0 (the template only) |

## Licences

Each directory carries its own `LICENSE` file; the table above is a summary.

- **MIT** — `open/widget/`, `open/server-sdk/*`, `open/spec/`, `open/lists/` (except as below),
  and anything else not listed here (root `LICENSE`).
- **CC0 1.0** — `open/lists/disposable_domains.txt`, taken from
  [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)
  (see `open/lists/LICENSE-CC0-1.0.txt`).
- **MIT, © 2012 Received Inc** — the `mailcheck_*` lists in `open/lists/typo_endings.json`,
  taken from [Mailcheck](https://github.com/mailcheck/mailcheck) (notice in `open/lists/LICENSE`).
  `open/lists/tlds.txt` is the IANA list of top-level domains.
- **GPL-2.0-or-later** — `open/wordpress/`, as the wordpress.org plugin directory requires. The
  plugin bundles the MIT PHP verifier, which is compatible.
- **Apache-2.0** — `open/gtm-template/` only, because Google's Community Template Gallery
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
- Reporting a vulnerability: [SECURITY.md](SECURITY.md) — please do not open a public issue
- Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

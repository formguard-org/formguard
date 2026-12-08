# Contributing to FormGuard

Thank you for helping. Bug reports, list corrections, translations and pull requests are welcome.

## Before you start

- **Security problems**: do not open an issue; follow [SECURITY.md](SECURITY.md).
- **A domain wrongly listed as disposable**: the disposable list comes from
  [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains);
  please also report it there. Free-mail providers, role prefixes and the typo map are ours —
  open an issue or a pull request against `open/lists/`.
- **Larger changes** (new protocol fields, new integrations): open an issue first so
  we can agree on the approach before you spend time on it.

## Ground rules

- **Privacy rule.** The full email address never leaves the browser; the API receives the
  domain and a hash (`open/spec/README.md`). Message, password and payment fields are never read.
  Tests enforce this; a change that weakens it will not be merged.
- **One source for shared data.** Visitor messages live in `open/spec/messages.json`; run
  `node open/spec/gen_messages.mjs` after editing it and commit the generated files. Lists live
  in `open/lists/` (only the hosted API reads them); run `node open/lists/build.mjs` after
  editing them.
- **No local checks.** Every check is answered by the API; the widget, the plugin and the
  verifiers do not check values themselves (protocol `open/spec/README.md` §7).
- **Protocol changes** need updated vectors (`open/spec/gen_vectors.py`) and must pass in every
  SDK.
- **Bundle size.** The widget core must stay within the size gate (`open/widget/test/size.test.ts`).
- Keep dependencies at zero at runtime where they are zero today.

## Running the tests

| Package | Commands |
|---|---|
| `open/widget` | `npm ci && npx playwright-core install chromium && npm test` (build, unit tests, size gate, e2e test; playwright-core brings no browser of its own, so the second command fetches Chromium once) |
| `open/server-sdk/node` | `npm ci && npm test` |
| `open/server-sdk/python` | `pip install -e '.[test]' && pytest` |
| `open/server-sdk/php` | `composer install && composer test` |
| `open/wordpress` | **Build the widget first** (`cd ../widget && npm ci && npm run build`): the plugin ships `open/widget/dist/formguard*.min.js`, and without it the build has only a placeholder script. Then `./build.sh && composer install && composer test && composer lint`; `./build.sh --zip` makes `dist/formguard-<version>.zip` |
| `open/spec` | `pip install idna cryptography` (the reference implementation's only dependencies), then `node gen_messages.mjs --check`; `python gen_vectors.py` (no diff in `vectors.json`); `python ../server-sdk/testdata/gen_v2.py --check` |
| `open/lists` | `node build.mjs` |
| `open/gtm-template` | `node tests/check.mjs` |

CI runs all of these on every push and pull request (`.github/workflows/ci.yml`).

The PHP verifier is also published as the single-package repository
[formguard-org/server-sdk-php](https://github.com/formguard-org/server-sdk-php) (for Composer) and
the tag template as [formguard-org/gtm-template](https://github.com/formguard-org/gtm-template)
(for the Tag Manager gallery). Both are generated from this repository: send pull requests here.

## Pull requests

- One topic per pull request; include tests for behaviour changes.
- Describe what changed and why; link the issue if there is one.
- By submitting a contribution you agree that it is licensed under the licence of the directory
  you change (see the table in [README.md](README.md)).

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

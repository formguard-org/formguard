# FormGuard plugin — end-to-end tests

Playwright scripts (plain Node, no test runner) against a throw-away WordPress.

```bash
export DIR=/path/to/scratch            # never inside the repo
eval "$(tests/e2e/setup-wp.sh | tail -1)"   # sets BASE
export WP="$DIR/bin/wp --path=$DIR/wp"
export NODE_PATH=open/widget/node_modules     # playwright-core (never `playwright install`)
node tests/e2e/cf7.e2e.js
# WPForms / WooCommerce: activate them, create a WPForms form page, a product and a page
# with [woocommerce_checkout] (see the commands in the 2026-12-07 build report), then
WPF_PAGE=<page id> PRODUCT=<id> CHECKOUT_PAGE=<page id> node tests/e2e/wpforms-woo.e2e.js
# Fluent Forms, Forminator, Ninja Forms, Formidable (free versions from wordpress.org):
eval "$(tests/e2e/setup-formbuilders.sh | tail -1 | tr ' ' '\n' | sed 's/^/export /')"
node tests/e2e/formbuilders.e2e.js
tests/e2e/setup-formbuilders.sh off           # before cf7.e2e.js (Forminator loads external fonts)
tests/e2e/setup-wp.sh stop
```

The browser script is blocked with a regex (`/\/formguard[^/]*\.js(\?.*)?$/`): the core
script is served as `formguard.min.js?ver=…`, which a `'**/formguard*.js'` glob does not match.

`formbuilders.e2e.js` covers, for each of the four: a mistyped address gets the form plugin's
own inline field error with our suggestion (script blocked, so the server path is tested);
a valid submission is accepted; a signed verdict token placed in the form the way the
browser script does reaches the server through that plugin's own submission format and is
applied (Fluent Forms: inside its url-encoded `data`; Ninja Forms: copied into the JSON
`extra` by the bridge script attached to `nf-front-end`); a direct POST with a disposable
address is rejected server-side. Plus the browser script's typo hint on a Fluent form, and
the per-form opt-out (`data-formguard="off"` on the form, no server-side check).

`cf7.e2e.js` covers: script only on form pages; CF7 native inline errors with our messages
(with the browser script blocked, so the server path is what is tested); a valid submission;
the real browser script; direct POSTs without/with forged tokens; monitor mode + log row
(masked address, no full address stored); exactly one notice, dismissible for good; the log
screen and one-click allow; the settings disclosure; signed tokens (scratch key in the key
cache: invalid → blocked, valid → passes, changed value / other site → local, fail closed);
no request to any host but the site.

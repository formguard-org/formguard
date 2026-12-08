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

FormGuard has no checks of its own (v2 contract §5): the server blocks only on a signed API
verdict. The e2e API base is a dead port, so the suites sign verdict tokens with a scratch
Ed25519 key whose public half goes into the plugin's key cache (as keys.json would), and put
them into the form the way the browser script does. Where the real browser script needs an
API answer, Playwright answers its `/v1/check` call itself.

`formbuilders.e2e.js` covers, for each of the four: a "disposable" and an "invalid" verdict get
the form plugin's own inline field error with our message (script blocked, so the server path
is tested; the token travels in that plugin's own submission format — Fluent Forms: inside its
url-encoded `data`; Ninja Forms: copied into the JSON `extra` by the bridge script attached to
`nf-front-end`); a submission without a verdict is accepted (fail open); a direct POST carrying
a verdict token is rejected server-side. Plus the browser script's typo hint on a Fluent form,
and the per-form opt-out (`data-formguard="off"` on the form, no server-side check).

`cf7.e2e.js` covers: the inactive state before the click (no script, nothing checked), the
welcome screen once after a browser activation (not after WP-CLI), the one connect notice and
its 7-day snooze, the real "Switch on free protection" click; then script only on form pages;
no verdict / no token / forged token → accepted (fail open); CF7 native inline errors from
verdicts; token binding (valid passes; changed value, other site, expired → ignored); the real
browser script with a Playwright-answered API (suggestion shown, full address never sent, the
corrected address submits with its token); monitor mode + log row (masked address, no full
address stored); exactly one notice, dismissible for good; the log screen and one-click allow;
Disconnect; no request to any host but the site.

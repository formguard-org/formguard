=== FormGuard ===
Contributors: formguard
Tags: email validation, disposable email, phone validation, contact form 7, form validation
Requires at least: 6.0
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.2.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Catches mistyped and disposable emails, bad phone numbers and URLs in your forms. Visitors get a message they can fix. Free for commercial use.

== Description ==

FormGuard checks the email, phone and URL fields of your forms through the free FormGuard API when the visitor leaves a field. When something is wrong, the visitor sees a short message under the field, in the form's own style, and can fix it right away: "Did you mean john@gmail.com?" When the form is submitted, your server verifies the API's signed result and shows any problem as the form plugin's own field error. Your server also checks the format of every email, phone and URL value itself, so junk such as "a b@example.com" is refused even with JavaScript turned off. A well-formed value without that signed result is accepted, unless you switch on the optional strict setting.

FormGuard is a quality aid for real visitors, not bot or spam protection: a script that posts to your form directly is not stopped by default. The optional strict setting refuses submissions that arrive without a valid FormGuard result, but even then FormGuard is not a bot blocker, because a script can ask the API just like a browser does.

**Free for every site, including shops and businesses.** No trial, no credits, no paid tier needed to keep it working.

**One click to start, no sign-up, no key.** FormGuard is a client of the free FormGuard API, so it does nothing until you switch it on: after activation a welcome screen shows what will be sent, and one click on "Switch on free protection" switches protection on. No account, no API key, no email address, no payment: the API recognises your site by its domain. Until you click, FormGuard checks no forms and sends nothing anywhere.

**Visitors are never silently dropped.** A submission is either accepted, or the visitor is shown what to correct. Nothing disappears into a spam folder, and a real customer is never stuck behind a blank "Forbidden" page.

**Email addresses never leave the visitor's browser.** The API receives only the email domain and a one-way hash of the address. Message text is never read or sent. Your server sends no visitor data to the API at all.

**You see every decision, on your own site.** Each check that found something is logged, and so is a submission that arrived with a broken, forged or mismatched FormGuard result (submissions without any result are counted on the settings screen, not logged one by one) in your WordPress database with the reason in plain language, also when the visitor's browser stopped the form before it was sent (the browser script reports that to your own site, never to the API; your server verifies the signed result before logging it). A false positive is fixed with one click ("Allow this address" or "Allow all of example.com"), and the allow-list applies in the browser as well as on your server. Full email addresses are not stored in the log.

**Safe start.** For the first 7 days FormGuard only monitors: it logs what it would have blocked and lets everything through, so you can see it working before it acts.

**No nags.** No review requests, no upsell banners, no dashboard widgets, no admin-bar counters, no emails. Until you switch it on, one notice on the Dashboard and Plugins screens offers the button (dismiss it and it stays away for 7 days). After you switch it on, one notice explains monitor mode, and one more says so on the day monitor mode ends; dismiss them and they are gone.

= What is checked =

The plugin's one check of its own is the format of each value (the same rules as the browser script and the API): an email address with spaces, brackets or other junk, a phone number with letters or symbols, or a web address that is not one (javascript:, mailto:, an IP address) is refused with the field's message, in every case: with or without JavaScript, on a direct post, and when the API is down (then a phone number also needs 4 to 17 digits). Every other check is answered by the free FormGuard API. If the API cannot be reached, or a form arrives without the browser's signed result (for example with JavaScript turned off), a well-formed value is accepted: nothing else is checked and nothing else is blocked. Only the optional strict setting (off by default) changes this: it refuses such submissions with a "please submit again" message. Its price is that visitors without JavaScript, pages cached before FormGuard was switched on, and every visitor during an API outage can then not send your forms.

* Email: provider typos with a suggested fix (well-known misspellings, then closeness to common domains), disposable providers, malformed domains, whether the domain exists, whether it accepts mail (no mail server, or one that declares it takes no mail), parked domains, and free providers (blocked only if you accept business addresses only). The part before the @ never leaves the browser: its format is checked in the browser and on your server.
* Phone: valid for its country, allowed countries, line type (mobile, landline, VoIP, premium rate).
* URL: syntax, non-web schemes such as javascript:, private and local addresses, whether the site resolves and responds, parked domains.

Name fields are not checked.

FormGuard does not probe mailboxes and does not decide whether a submission is spam by its content.

= Supported forms =

Your server enforces the API's result with the form plugin's own field error:

* Contact Form 7 (email, tel and url fields)
* WPForms Lite and Pro (email, phone and website fields)
* Elementor Pro forms (email, tel and url fields)
* Gravity Forms (email, phone and website fields)
* Fluent Forms (email and URL fields; phone field of Fluent Forms Pro)
* Forminator (email, phone and website fields)
* Ninja Forms (email and phone fields)
* Formidable Forms (email, phone and URL fields)
* WooCommerce classic checkout (any email, tel or url field, error shown at the field) and My Account registration. Checkout block: not supported yet.
* WordPress comments (author email and website)
* WordPress registration

Fields are found by their type, and for plain text fields by their name or label, so there is nothing to set up per form. A field that is not recognised can be mapped by CSS selector (Settings → FormGuard → "Field mapping (browser)"), and single forms can be skipped. Visitor messages come in English, Dutch, German, French, Spanish, Italian, Portuguese, Polish, Swedish, Danish, Norwegian, Finnish and Czech: automatically in the site language, else the visitor's browser language, or one language you choose (then also for the errors your server shows).

= Rules you control =

Values the API rates invalid (a domain that does not exist or cannot receive mail, a malformed value) are always blocked, and disposable addresses unless you choose to accept them. For values it rates risky you choose: provider typos (on by default), premium-rate numbers (on), parked domains, VoIP numbers, unreachable websites, and any other risky value (all off). Optionally only business email addresses (free providers such as gmail.com are then blocked). Plus allowed phone countries (a number written without a country code is tried in each of them; your server holds submissions to the list through the signed result, which names the number's country), your own allow-list of email domains and single values (it only lets values through, it never blocks; it is applied in the browser too: allowed domains are listed in your pages, while for a single value allowed from the log the browser script asks your own site, only when it is about to block that field), and every message text.

= Privacy =

The plugin suggests a paragraph for your privacy policy (Settings → Privacy), and registers a personal data exporter and eraser for its log. Log entries are deleted after 30 days by default (configurable). Log-size limit: the log keeps at most the newest 50,000 entries; older ones are deleted earlier.

= Open source =

The plugin, the browser script, the server SDK and the protocol are open source: https://github.com/formguard-org/formguard . The PHP verifier bundled in `lib/sdk` is MIT licensed.

The minified browser script in `assets/js/formguard*.min.js` is built from the TypeScript sources in `open/widget/src` of that repository: `cd open/widget && npm ci && npm run build` writes `dist/formguard*.min.js`, and `cd open/wordpress && ./build.sh` copies them (and the PHP SDK) into the plugin.

Third-party data: `assets/js/formguard.labels.min.js` contains a field-label word table derived from the English Wiktionary translation tables (https://en.wiktionary.org), licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/), normalised and stemmed by FormGuard; that table is shared under CC BY-SA 4.0 as well, with the attribution kept in the file.

== External services ==

This plugin is a client of the FormGuard check API at https://api.formguard.org, run by the FormGuard project. **Nothing is sent to it until an administrator clicks "Switch on free protection"** (on the welcome screen shown after activation, on Settings → FormGuard, or in the plugin's admin notice). The plugin never switches itself on. Until then it checks no forms, loads no script and sends nothing. The click creates no account or key; the API recognises the site by its domain.

What is sent, and when:

* Your server, when you switch FormGuard on and then once a day in the background: a download of the API's public verification keys from `https://api.formguard.org/v1/keys.json`. This request carries no visitor data and no site address (the plugin sends a neutral user agent).
* The visitor's browser, when a visitor fills in a protected form, to `https://api.formguard.org/v1/check`: for each email field the domain and a SHA-256 hash of the normalised address (never the address itself); phone numbers as typed, with country hints (the field's country picker, the country selected in the same form, your list of allowed phone countries, the page's language settings, and your site's own contact country and phone calling code as published on the page; the visitor's time zone and browser languages are among the browser signals below); web addresses as typed; the name and type of each checked field; the page address (without its query string), the browser script's version and whether the site runs in monitor mode; and basic browser signals (time zone, browser languages, screen size, pixel ratio, number of CPU cores, device memory, touch support; no canvas or audio fingerprinting), which help us tell real browsers from automated scripts (the time zone and languages also help work out which country a phone number written without a country code belongs to; no other check result depends on them) and can be turned off on Settings → FormGuard. Like any web request, it also carries the visitor's IP address and the usual browser headers (such as User-Agent, Accept-Language and Origin; the Referer is limited to the site's address, never the full page address).
* The visitor's browser, when it stops a form in active mode, to your own site only (`/wp-json/formguard/v1/report`): the signed result it already holds, the form's id and the names of the fields it stopped on, so the stop appears in your log. Nothing of this goes to the API.
* The visitor's browser, only when it is about to stop a field, to your own site only (`/wp-json/formguard/v1/allowed`): the one-way hash of that field's value (the same hash the API receives), to learn whether you allowed it from the log. Nothing of this goes to the API. If your site gives no clear answer (for example a security plugin blocks the request), the browser does not stop the field; your server still checks the submission.
* Never sent: names, message text, passwords and payment fields, and nothing at all from your server about your visitors. The API answers with a signed result bound to the site's domain; when the form is submitted, your server verifies it locally with the downloaded keys.

Switching FormGuard off (Switch off on Settings → FormGuard) stops all of the above.

FormGuard terms of service: https://formguard.org/terms
FormGuard privacy policy: https://formguard.org/privacy
What data FormGuard handles: https://formguard.org/data

The browser script, including its language files, is part of this plugin and served from your own site; nothing is loaded from a third-party host.

== Installation ==

1. In your WordPress admin go to Plugins → Add New Plugin. Search for "FormGuard" and click Install Now, then Activate. If the search does not find it yet, download https://formguard.org/download/formguard.zip, click Upload Plugin on the same screen, choose the zip, then Install Now and Activate.
2. The welcome screen lists what is sent to the FormGuard API. Click "Switch on free protection" (or "Not now"; the button is also on Settings → FormGuard). No account or key is needed.
3. That is all: your supported forms are checked from now on, in monitor mode for the first 7 days. Optional: choose the mode and adjust the rules on Settings → FormGuard.

FormGuard needs a site on a public domain name: the API refuses checks from localhost, an IP address or names such as .test and .local, and the settings screen warns you about it.

== Frequently Asked Questions ==

= Does it work without an account? =

There is no account and no key, but FormGuard does need the free FormGuard API: it is off until you click "Switch on free protection". That one click switches the checks on; it asks for no email address, password or payment. Without it, FormGuard checks no forms and does nothing else either. You can switch it off at any time with "Switch off" on Settings → FormGuard.

= Will it block real customers? =

FormGuard never drops a submission silently: the visitor is told what to fix. Every decision is in the log on your site (a form stopped in the visitor's browser too), and one click on "Allow" fixes a false positive, in the browser and on your server. The first 7 days run in monitor mode, so you can review before anything is blocked.

= What happens if the FormGuard API is down? =

Your forms keep working. Without an answer from the API only the format of each value is checked (in the browser and on your server); nothing else is shown or blocked. (With the optional strict setting switched on, submissions are refused until the API answers again.)

= Does it stop bots and spam? =

No. FormGuard helps real visitors fix mistyped addresses and numbers; it does not judge whether a submission is spam. By default a submission without a valid FormGuard result is accepted, so a script that posts to your form directly gets through; such submissions are counted on Settings → FormGuard, and forged or broken results are logged. The optional strict setting refuses them, but a script can still ask the API like a browser, so use a spam plugin for spam.

= I switched from monitor mode to active mode, but some pages do not stop anything in the browser yet. Why? =

The setting is part of each page. A page cache (a caching plugin, your host or a CDN) keeps serving pages saved before the switch until they expire or you clear the cache, and those pages still behave as in monitor mode in the browser. Your server always uses the current mode for the forms it receives. Clear your page cache after changing the mode for the change to show everywhere at once.

= Is the visitor's email address sent anywhere? =

No. Only the domain and a one-way hash are sent to the API, by the visitor's browser. A hash of an address is pseudonymous, not anonymous: someone who already knows the address can compute the same hash.

= Does it slow my site down? =

The script is loaded only on pages that show a supported form. Your server sends no visitor data anywhere: the browser's signed result is verified locally. The public keys are downloaded when you switch FormGuard on and then once a day in the background; that request carries no visitor data, and a form submission never waits for it.

= How do I skip a form? =

Settings → FormGuard → Forms → "Skip these forms", e.g. `cf7:123`, `wpforms:45`, `gravityforms:2`, `fluentforms:3`, `forminator:12`, `ninjaforms:1` or `formidable:4`. Developers can use the `formguard_skip_form` filter. For the browser part, "Skip forms (browser)" takes CSS selectors.

= A field is not recognised. What can I do? =

Add `?formguard-debug` to the page address to see which fields FormGuard detects, then map the field on Settings → FormGuard → "Field mapping (browser)", e.g. `input[name=contact_mail] = email`, or `#newsletter-email = off` to leave one alone.

== Screenshots ==

1. Contact Form 7: a visitor typed "john@gmial.com". FormGuard suggests john@gmail.com under the field; one click accepts it.
2. WooCommerce checkout: a temporary-inbox address is stopped on your server with a message the customer can act on.
3. WPForms: FormGuard's message appears as the form plugin's own inline field error.
4. The FormGuard log: masked values, the reason in plain language, one-click "Allow", and a 30-day count of blocks and "Allow" clicks kept on your site only.
5. Settings: monitor or active mode, the rules you control, and the switch to turn FormGuard on or off.
6. Monitor mode: for the first 7 days FormGuard only logs what it would have blocked, announced by one dismissible notice.

== Changelog ==

= 0.2.0 =
* Three optional settings, all off by default: accept business email addresses only, accept disposable addresses, and accept phone numbers from chosen countries only. Enforced in the browser and again on your server.
* Allowed phone countries: a number written without a country code is tried in every country on the list (it no longer locks to the first one, so a Belgian number on an "NL, BE" site is accepted); country codes are normalised (UK is read as GB, unknown codes are dropped); your server checks the number's country in the signed result itself.
* Junk such as "n/a" in a real phone field is checked again; only quantity and age boxes (fewer than 6 digits) are skipped. Digits in other scripts (Arabic, Persian, full-width) are checked.
* Phone numbers typed without a country code are checked against the most likely country, worked out from your site and the visitor, instead of being rejected.
* Typo suggestions for every email domain, with a "use my address anyway" option; forwarding and privacy relay addresses are never treated as disposable.
* Field recognition in 46 languages; quantity, age and postcode fields are no longer taken for phone numbers.
* Messages stay readable in one-line newsletter forms and dark designs, keep their screen-reader link in Contact Form 7, and submits are also stopped on sites that delay scripts.
* Optional strict setting, off by default: refuse submissions that arrive without a valid FormGuard result. By default such submissions are still accepted; broken, forged or mismatched results are now logged, and submissions without any result are counted on the settings screen.
* The settings screen warns when the site is not on a public host name (localhost, an IP address, .test, .local), where the API checks nothing, says when it cannot download the verification keys instead of "Switched on", and shows when the keys were downloaded and when a result was last verified.
* A form submission never waits on the key download.
* "Messages shown in" now also sets the language of the errors your server shows.
* The business-email message can be edited on the settings screen; passing free-provider addresses are no longer logged.
* After updating: if your pages are cached by a page cache (a caching plugin, your host's cache or a CDN), purge it. Cached pages keep the old inline settings until the cache is purged.

= 0.1.0 =
* First release: client of the free FormGuard API, switched on with one click (no sign-up, no key; nothing is checked or sent before that click). All checks are answered by the API; your server verifies the signed result locally and accepts the form when there is none. Field mapping and form skipping by CSS selector; visitor messages in 13 languages, automatic or fixed. Contact Form 7, WPForms, Elementor Pro, Gravity Forms, Fluent Forms, Forminator, Ninja Forms, Formidable Forms, WooCommerce, comments and registration; local log with one-click allow-list; monitor mode.
* Setting to turn off the browser signals sent with API checks.
* Log page: blocks and "Allow" clicks of the last 30 days, counted on your site only.
* Forms stopped in the visitor's browser are logged too (reported to your own site and verified there), and the allow-list also applies in the browser.
* Field detection by name or label matches whole words only (a "Position" field is no longer taken for a web address).

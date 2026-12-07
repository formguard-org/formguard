=== FormGuard – Email, Phone & URL Field Validation ===
Contributors: formguard
Tags: email validation, disposable email, phone validation, contact form 7, form validation
Requires at least: 6.0
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Catches mistyped and disposable emails, bad phone numbers and URLs in your forms. Visitors get a message they can fix. Free for commercial use.

== Description ==

FormGuard checks the email, phone and URL fields of your forms while the visitor types, and again on your server when the form is submitted. When something is wrong, the visitor sees a short message under the field, in the form's own style, and can fix it right away: "Did you mean jan@gmail.com?"

**Free for every site, including shops and businesses.** No trial, no credits, no paid tier needed to keep it working.

**No account needed to start.** Activate it and the local checks run immediately. Connecting to the free FormGuard API for deeper checks is one click on the settings page, and only happens if you click it.

**Visitors are never silently dropped.** A submission is either accepted, or the visitor is shown what to correct. Nothing disappears into a spam folder, and a real customer is never stuck behind a blank "Forbidden" page.

**Email addresses never leave the visitor's browser.** When the API is used, it receives only the email domain and a one-way hash of the address. Message text is never read or sent.

**You see every decision, on your own site.** Each check that found something is logged in your WordPress database with the reason in plain language. A false positive is fixed with one click ("Allow this address" or "Allow all of example.com"). Full email addresses are not stored in the log.

**Safe start.** For the first 7 days FormGuard only monitors: it logs what it would have blocked and lets everything through, so you can see it working before it acts.

**No nags.** No review requests, no upsell banners, no dashboard widgets, no admin-bar counters, no emails. One notice after activation explains monitor mode; dismiss it and it is gone.

= What is checked =

Always, without an account (in the browser and on your server):

* Email: syntax (international addresses supported), well-known provider typos with a suggested fix, disposable providers, role addresses (info@, sales@ …), free providers.
* Phone: characters and length, country calling code, allowed countries.
* URL: syntax, non-web schemes such as javascript:, private and local addresses.
* Name: a link in a name field is blocked; a single letter, random typing or a swear word is only logged (you can choose to block it). Names in scripts other than Latin are never judged. On your server this covers the name fields of WPForms, Gravity Forms, Fluent Forms, Forminator, Ninja Forms, Formidable and the comment form. Names are never sent to the API.

With the free API (after you click Connect):

* Email: does the domain exist and accept mail (MX, null MX), parked domains, a fresher disposable list.
* Phone: valid for its country, line type (mobile, landline, VoIP).
* URL: does the site resolve and respond, parked domains.

FormGuard does not probe mailboxes and does not decide whether a submission is spam by its content.

= Supported forms =

Server-side enforcement with the form plugin's own field error:

* Contact Form 7 (email, tel and url fields)
* WPForms Lite and Pro (email, phone and website fields)
* Elementor Pro forms (email, tel and url fields)
* Gravity Forms (email, phone and website fields)
* Fluent Forms (email and URL fields; phone field of Fluent Forms Pro)
* Forminator (email, phone and website fields)
* Ninja Forms (email and phone fields)
* Formidable Forms (email, phone and URL fields)
* WooCommerce classic checkout (any email, tel or url field, error shown at the field), the Checkout block (shown as a checkout error), and My Account registration
* WordPress comments (author email and website)
* WordPress registration

Fields are found by their type, so there is nothing to set up per form. Single forms can be skipped in the settings.

= Rules you control =

Block disposable addresses (on by default), provider typos (on), role addresses, free providers, VoIP numbers, values the API rates "risky", allowed phone countries, your own allow-list and block-list of email domains, and every message text.

= External services =

This plugin can connect to the FormGuard check API at https://api.formguard.org, run by the FormGuard project. **Nothing is sent to it until an administrator clicks "Connect" on Settings → FormGuard.** Until then all checks run locally.

* When the administrator clicks Connect: the site's domain name is sent to `https://api.formguard.org/v1/sites` to obtain a public site key.
* Once a day, and when a new signing key appears: the plugin downloads the API's public verification keys from `https://api.formguard.org/v1/keys.json`. No visitor data is sent.
* When a visitor fills in a protected form on a connected site, the visitor's browser sends to `https://api.formguard.org/v1/check`: the domain of the email address and a SHA-256 hash of the normalised address (never the address itself), phone numbers and web addresses entered in the form, the page address, the site key, and basic browser signals (time zone, browser languages, screen size, pixel ratio, number of CPU cores, device memory, touch support; no canvas or audio fingerprinting). The browser signals can be turned off on Settings → FormGuard. The visitor's IP address and browser headers reach the API with the request. Names, message text, passwords and payment fields are never read or sent.
* The API answers with a signed verdict, which your server verifies offline.

FormGuard terms of service: https://formguard.org/terms
FormGuard privacy policy: https://formguard.org/privacy

The browser script is part of this plugin and served from your own site; nothing is loaded from a third-party host.

= Privacy =

The plugin suggests a paragraph for your privacy policy (Settings → Privacy), and registers a personal data exporter and eraser for its log. Log entries are deleted after 30 days by default (configurable).

= Open source =

The plugin, the browser script, the server SDK, the protocol and the lists are open source. The PHP verifier bundled in `lib/sdk` is MIT licensed.

== Installation ==

1. Install and activate FormGuard from Plugins → Add New.
2. That is all: your supported forms are checked from now on, in monitor mode for the first 7 days.
3. Optional: go to Settings → FormGuard and click "Connect (free)" for the API checks, choose the mode, and adjust the rules.

== Frequently Asked Questions ==

= Does it work without an account? =

Yes. Local checks in the browser and on your server work right after activation. The API is optional.

= Will it block real customers? =

FormGuard never drops a submission silently: the visitor is told what to fix. Every decision is in the log on your site, and one click on "Allow" fixes a false positive. The first 7 days run in monitor mode, so you can review before anything is blocked.

= What happens if the FormGuard API is down? =

By default (fail open) your server runs the local checks and accepts the submission. You can choose fail closed instead, which asks the visitor to submit again.

= Is the visitor's email address sent anywhere? =

No. With the API connected, only the domain and a one-way hash are sent. A hash of an address is pseudonymous, not anonymous: someone who already knows the address can compute the same hash.

= Does it slow my site down? =

The script is loaded only on pages that show a supported form. No remote request is made during page loads; the server-side check of a submission happens offline.

= How do I skip a form? =

Settings → FormGuard → Forms → "Skip these forms", e.g. `cf7:123`, `wpforms:45`, `gravityforms:2`, `fluentforms:3`, `forminator:12`, `ninjaforms:1` or `formidable:4`. Developers can use the `formguard_skip_form` filter.

== Screenshots ==

1. Contact Form 7: a visitor typed "jan@gmial.com". FormGuard suggests jan@gmail.com under the field; one click accepts it.
2. WooCommerce checkout: a temporary-inbox address is stopped on your server with a message the customer can act on.
3. WPForms: FormGuard's message appears as the form plugin's own inline field error.
4. The FormGuard log: masked values, the reason in plain language, one-click "Allow", and a 30-day count of blocks and "Allow" clicks kept on your site only.
5. Settings: monitor or active mode, fail open or closed, the rules, and exactly what is sent if you connect the optional API.
6. Monitor mode: for the first 7 days FormGuard only logs what it would have blocked, announced by one dismissible notice.

== Changelog ==

= 0.1.0 =
* First release: Contact Form 7, WPForms, Elementor Pro, Gravity Forms, Fluent Forms, Forminator, Ninja Forms, Formidable Forms, WooCommerce, comments and registration; local log with one-click allow-list; monitor mode; signed verdict tokens.
* Name checks on your server for name fields of WPForms, Gravity Forms, Fluent Forms, Forminator, Ninja Forms, Formidable and comments: links are blocked, other findings are logged unless you choose to block them.
* Setting to turn off the browser signals sent with API checks.
* Log page: blocks and "Allow" clicks of the last 30 days, counted on your site only.
* URL check: private and reserved addresses come from one fixed range table (also carrier-grade NAT, multicast, documentation and benchmarking ranges, and IPv4-mapped IPv6), the same on every PHP version.

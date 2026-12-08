# FormGuard — Google Tag Manager template

Adds FormGuard's email, phone and URL field checks to the forms on your site through Google
Tag Manager. Visitors see a short message under the field and can fix typos like `gmial.com`
in one click.

- Free for every site, including commercial ones. No trial, no credits.
- The full email address never leaves the browser: the FormGuard API receives the domain and a
  one-way hash. Message, password and payment fields are never read.
- No account and no key: FormGuard recognises your site by its address.
- Install options: https://formguard.org/install/ · this guide:
  https://formguard.org/docs/google-tag-manager/
- What data is processed: https://formguard.org/data

> **Status:** not yet in the Community Template Gallery. Until it is, import `template.tpl` by
> hand (below); it works the same.

## Install

From the gallery (once listed):

1. In Google Tag Manager open your container → **Templates** → **Tag Templates** →
   **Search Gallery**, search for **FormGuard** and click **Add to workspace**.
2. **Tags** → **New** → **Tag Configuration** → **FormGuard – form field checks**.
3. Nothing has to be filled in: the defaults work. Change the settings below if you want.
4. **Triggering**: *All Pages*, or only the pages that have forms.
5. **Save**, check it in **Preview**, then **Submit** to publish the container.

By hand (before the gallery listing): download `template.tpl` from this repository, then
**Templates** → **Tag Templates** → **New** → ⋮ menu → **Import**, pick the file, **Save**, and
continue with step 2.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Mode | Active | *Monitor* never blocks or shows messages; it only reports what it would have blocked |
| Language of the messages | Automatic | *Automatic* uses the page language (`<html lang>`), then the visitor's browser languages, then English. Or force one of: en, nl, de, fr, es, it, pt, pl, sv, da, nb, fi, cs |
| Send browser signals | on | Time zone, screen size and language hints; no cookies, no canvas/audio fingerprinting |
| Field mapping | empty (automatic detection) | Rows of *CSS selector* + *type* (Email, Phone, URL, Off), e.g. `input[name=e]` → Email, `.no-check` → Off. Overrides automatic detection for the matching fields |
| Forms | empty (all forms with checkable fields) | Rows of *CSS selector* + *On/Off*, e.g. `#login` → Off to skip a form |
| Block suspected email typos | on | A provider typo such as `gmial.com` blocks until the visitor accepts the suggestion or edits the address. Off: the suggestion is shown as a hint |
| Block parked email domains | off | |
| Allowed phone countries | all | Two-letter codes, e.g. `US, CA`. Sent to the API with the number, so a server that verifies the token sees `country_not_allowed` |
| Block premium-rate numbers | on | |
| Block VoIP numbers | off | |
| Block unreachable websites / parked domains (URL) | off | |
| Block any other risky result | off | A `risky` reason added later that has no rule of its own |

The FormGuard API decides what each field is: an `invalid` result (for example a domain that
does not exist, or a disposable address) always blocks; these rules only say which `risky`
results block too. Free providers such as Gmail are never blocked.

**Which fields were detected?** Open a page with `?formguard-debug` added to its URL (for
example `https://example.com/contact?formguard-debug`). FormGuard then outlines every field it
found with its type and lists the forms it skipped, so you can see what to put in *Field
mapping* or *Forms*. Selectors are trimmed; rows with an empty selector are ignored.

If the page already defines `window.formguard` itself, the tag leaves that configuration alone
and only loads the script.

## What the tag does

It sets `window.formguard` to the settings above (`mode`, `lang`, `signals`, `rules`, and
`fields` / `forms` when you filled in those tables) and loads
`https://formguard.org/v1/formguard.min.js`. Those are the only two permissions it asks for
(*Accesses global variables*: write `formguard`; *Injects scripts*: that one URL). It sets no
cookies, uses no storage and sends no pixels; the FormGuard script itself then talks to the
FormGuard API as described at https://formguard.org/data.

## Enforce the checks on your server

Browser checks can be bypassed by anyone who edits the page. To enforce them, verify the
FormGuard token on your server with one of the SDKs (PHP, Node, Python):
https://formguard.org/docs/server-side-verification

## Licence

Apache 2.0 (this template only, as the Community Template Gallery requires). The FormGuard
script it loads is MIT: https://github.com/formguard-org/formguard

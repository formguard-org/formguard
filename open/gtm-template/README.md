# FormGuard — Google Tag Manager template

Adds FormGuard's email, phone and URL field checks to the forms on your site through Google
Tag Manager. Visitors see a short message under the field and can fix typos like `gmial.com`
in one click.

- Free for every site, including commercial ones. No trial, no credits.
- The full email address never leaves the browser: the FormGuard API receives the domain and a
  one-way hash. Message, password and payment fields are never read.
- Get a site key: https://formguard.org/developers
- What data is processed: https://formguard.org/data

> **Status:** not yet in the Community Template Gallery, and the script URL it loads,
> `https://formguard.org/v1/formguard.min.js`, is not live yet. Until both are, this
> template will not work on a real site.

## Install

From the gallery (once listed):

1. In Google Tag Manager open your container → **Templates** → **Tag Templates** →
   **Search Gallery**, search for **FormGuard** and click **Add to workspace**.
2. **Tags** → **New** → **Tag Configuration** → **FormGuard – form field checks**.
3. Enter your **Site key** (`fg_pub_…`) and choose the settings below.
4. **Triggering**: *All Pages*, or only the pages that have forms.
5. **Save**, check it in **Preview**, then **Submit** to publish the container.

By hand (before the gallery listing): download `template.tpl` from this repository, then
**Templates** → **Tag Templates** → **New** → ⋮ menu → **Import**, pick the file, **Save**, and
continue with step 2.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Site key | — (required) | Your public, domain-bound key from formguard.org |
| Mode | Active | *Monitor* never blocks or shows messages; it only reports what it would have blocked |
| Language | page language | Language of the visitor messages: en, nl, de, fr, es |
| Send browser signals | on | Time zone, screen size and language hints; no cookies, no canvas/audio fingerprinting |
| Block disposable emails | on | Blocks throw-away mailboxes (confirmed by the API) |
| Block role addresses | off | Blocks `info@`, `sales@`, `noreply@` … |
| Block free email providers | off | For forms that need a work address |
| Allowed phone countries | all | Two-letter codes, e.g. `NL, BE` |

If the page already defines `window.formguard` itself, the tag leaves that configuration alone
and only loads the script.

## What the tag does

It sets `window.formguard` to the settings above and loads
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

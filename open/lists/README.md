# FormGuard lists

Plain-text data used by the FormGuard check API (`../spec/README.md` §7). Since protocol v2 the
widget, the WordPress plugin and the server SDKs bundle no list and do no checking of their own
(the one exception: an email without a usable `@domain` blocks as `syntax`); the lists are
published here so anyone can see and reuse what the API checks against. In production the API
also reads private disposable and free-provider lists that cannot be republished here. The file
names and formats below are fixed: the API reads them directly.

| File | Format | Source | Licence |
|---|---|---|---|
| `disposable_domains.txt` | one lowercase ASCII domain per line, `LC_ALL=C sort -u`, no comments | [disposable-email-domains/disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) `disposable_email_blocklist.conf` | CC0 1.0 |
| `free_providers.txt` | one lowercase ASCII domain per line, sorted | original compilation (FormGuard) | MIT |
| `role_prefixes.txt` | one lowercase local part per line, sorted; reference only, not read by the API | original compilation | MIT |
| `domain_typos.json` | JSON object `{"misspelt.domain": "intended.domain"}`, keys sorted | original compilation | MIT |
| `top_domains.txt` | one domain per line, **ordered by popularity** (not sorted), every entry also in `free_providers.txt` | original compilation | MIT |
| `build.mjs` | validates the lists (writes nothing) | | MIT |

Current snapshot (2026-12-07): 10,829 disposable domains (upstream commit `dca9932`,
2026-12-07, downloaded directly from GitHub), 460 free providers, 104 role prefixes,
330 typo mappings plus 27 pins, 107 top domains.

Pins (2026-12-07): the domains of the Tranco top 5,000 (list `8PN5V`) within the API's
edit distance of a top domain and that have a working MX record —
except `home.pl` and `yandex.uz`, which offer no public mailboxes and are likelier slips for
`home.nl` / `yandex.ru`. Domains without MX (`yahoo.net`, `web.dev`, …) are left unpinned: a
suggestion there is useful. Domains ranked after 5,000 were not pinned; that range also holds real
domains that are commonly mistyped (`mail.ru` → `mil.ru`, `gmx.com` → `gmc.com`).

## Rules the build enforces

- every domain is lowercase ASCII (IDNs in A-label form), valid LDH syntax, no duplicates;
- `free_providers.txt` and `disposable_domains.txt` do not overlap;
- every `top_domains.txt` entry is a free provider;
- `domain_typos.json` never maps a domain that is itself a real provider (`free_providers.txt`),
  and every target is a free provider, except pins (a key mapped to itself, see below), which
  must not be on the disposable list. A few keys (`gmial.com`, `hotmial.com`, `hotmai.com`)
  are also on the disposable list — they are typo-squatting domains; the API answers them with
  the suggestion rather than a "disposable" error.

## Meaning and intended use

- **disposable** — throw-away mailbox services. A hit is a strong signal but lists go stale;
  the API also reads a fresher private copy. The API answers a hit (domain or a parent domain)
  as `invalid` with reason `disposable`.
- **free providers** — consumer mailbox services (Gmail, Outlook, GMX, Ziggo, Orange, QQ, …).
  Being on this list is not bad: the API reports it as the informational `free_provider`,
  which never blocks.
- **role prefixes** — shared mailboxes (`info@`, `sales@`, `noreply@`). They need the local part,
  which clients never send, so the API does not read this list; it is kept for reference only
  (`build.mjs` still validates it).
- **typos** — high-confidence misspellings only; used for a one-click "Did you mean …?".
  A key mapped to **itself** is a *pin*: a real, well-known domain that sits within the
  edit-distance threshold of a top domain (`skype.com` ~ `sky.com`, `max.com` ~ `mac.com`) and
  must never be "corrected". The API skips the edit-distance suggestion for a pin. Pins need
  not be free providers and must not be on the disposable list.
- **top domains** — candidates for the API's edit-distance typo suggestion (mailcheck
  approach): only a domain that **cannot receive mail**
  (no such domain, no MX, null MX), is not a free provider, and is not a typo-map key (pins
  included), is compared with the first 500 entries; the
  nearest one within edit distance 2 (any length) is suggested; ties go to the earlier (more
  popular) entry. A domain that receives mail never gets an edit-distance suggestion.

## Updating

```sh
# 1. disposable list (CC0): fetch upstream, normalise, sort
curl -sSf https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf \
  | tr 'A-Z' 'a-z' | sed 's/\r//;s/[[:space:]]//g' | grep -v '^$' | LC_ALL=C sort -u > disposable_domains.txt
# 2. edit the MIT lists by hand (keep them sorted: LC_ALL=C sort -u -o free_providers.txt free_providers.txt)
# 3. validate (the API reloads a changed list file on its own)
node build.mjs
```

Do not merge lists of unknown licence into this directory: everything here is published.

# FormGuard lists

Plain-text data used by the FormGuard widget, the WordPress plugin, the server SDKs and the
check API (protocol v1, `../spec/README.md` §7). The file names and formats below are fixed:
other components read them directly.

| File | Format | Source | Licence |
|---|---|---|---|
| `disposable_domains.txt` | one lowercase ASCII domain per line, `LC_ALL=C sort -u`, no comments | [disposable-email-domains/disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) `disposable_email_blocklist.conf` | CC0 1.0 |
| `free_providers.txt` | one lowercase ASCII domain per line, sorted | original compilation (FormGuard) | MIT |
| `role_prefixes.txt` | one lowercase local part per line, sorted | original compilation | MIT |
| `domain_typos.json` | JSON object `{"misspelt.domain": "intended.domain"}`, keys sorted | original compilation | MIT |
| `top_domains.txt` | one domain per line, **ordered by popularity** (not sorted), every entry also in `free_providers.txt` | original compilation | MIT |
| `build.mjs` | validates the lists and regenerates derived artefacts | | MIT |

Current snapshot (2026-12-07): 10,829 disposable domains (upstream commit `dca9932`,
2026-12-07, downloaded directly from GitHub), 460 free providers, 104 role prefixes,
330 typo mappings plus 27 pins, 107 top domains.

Pins (2026-12-07): the domains of the Tranco top 5,000 (list `8PN5V`) that the widget's or the
SDKs' edit-distance rule would "correct" to a top domain and that have a working MX record —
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
  are also on the disposable list — they are typo-squatting domains; clients show the
  suggestion rather than a "disposable" error for them;
- the disposable set's probabilistic encoding (below) has no false positive on any free
  provider, typo target or `example.com`/`example.org`/`formguard.org`.

## Meaning and intended use

- **disposable** — throw-away mailbox services. A hit is a strong signal but lists go stale;
  the API keeps a fresher copy. The widget ships this list as a Golomb-coded set (see below),
  so a local hit is only "probably disposable" and is confirmed by the API before it blocks.
- **free providers** — consumer mailbox services (Gmail, Outlook, GMX, Ziggo, Orange, QQ, …).
  Being on this list is not bad; it is "risky" only for sites that ask for a work address.
- **role prefixes** — shared mailboxes (`info@`, `sales@`, `noreply@`). Compared against the
  lower-cased local part with any `+tag` removed. Risky, not invalid, by default.
- **typos** — high-confidence misspellings only; used for a one-click "Did you mean …?".
  A key mapped to **itself** is a *pin*: a real, well-known domain that sits within the
  edit-distance threshold of a top domain (`skype.com` ~ `sky.com`, `max.com` ~ `mac.com`) and
  must never be "corrected". Clients that find a pin skip the edit-distance suggestion; clients
  that predate pins treat them as "no map entry" (unchanged behaviour). Pins need not be free
  providers and must not be on the disposable list.
- **top domains** — candidates for the edit-distance typo suggestion (mailcheck approach):
  a domain within distance 1 (length 7–8) or 2 (length ≥ 9) of a top domain gets a
  suggestion; ties go to the earlier (more popular) entry.

## Derived artefacts (`node build.mjs`)

| Output | What |
|---|---|
| `../widget/src/generated/lists.ts` | free providers, role prefixes, typo map (grouped by target), top domains |
| `../widget/src/generated/disposable.ts` | Golomb-coded set of the disposable domains |
| `dist/disposable.gcs.json` | the same set for other clients (`{n, p, salt, hash, data}`; not committed) |

Generated files in the widget are committed so the widget builds without running this script.
`node build.mjs --check` validates and measures without writing anything.

### Disposable set encoding

Each domain is hashed with cyrb53 (public-domain 53-bit hash) of `SALT + domain`, reduced mod
`N · 2^P`; the sorted values are delta-coded with Golomb–Rice coding (parameter `P`), MSB-first,
base64. Lookup: decode once into a sorted array, binary search. The widget also looks up each
parent domain (not the bare TLD), so `x.mailinator.com` matches `mailinator.com`.

With `P = 14`: 21,092 bytes for 10,829 domains (15.6 bits/domain), ~26.6 KB gzip as a JS chunk
including the other lists.

**False-positive rate** (measured by `build.mjs` on 1,000,000 seeded random non-member domains):
55 hits = **0.0055 % per lookup** (theory 2^-14 = 0.0061 %). An address lookup tests the domain
and its parents (usually 1–2 lookups), so ≈ 0.01 % per address — below the 0.1 % target.
Because a false positive would block a real customer, a local hit is never "invalid" on its own:
it stays "risky" until the API confirms it (see `../widget/README.md`).

## Updating

```sh
# 1. disposable list (CC0): fetch upstream, normalise, sort
curl -sSf https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf \
  | tr 'A-Z' 'a-z' | sed 's/\r//;s/[[:space:]]//g' | grep -v '^$' | LC_ALL=C sort -u > disposable_domains.txt
# 2. edit the MIT lists by hand (keep them sorted: LC_ALL=C sort -u -o free_providers.txt free_providers.txt)
# 3. validate + regenerate, then rebuild/test the widget
node build.mjs && (cd ../widget && npm test)
```

Do not merge lists of unknown licence into this directory: everything here is published.

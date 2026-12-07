# formguard-verify — FormGuard server SDK for Node.js

Server-side half of [FormGuard protocol v1](../../spec/README.md): offline verification of the
signed verdict token, email canonicalisation and hashing, and the local field checks that run
when no token is available. MIT licence, Node ≥ 18, TypeScript types, ESM + CommonJS, **zero
runtime dependencies** (Ed25519 and SHA-256 from `node:crypto`, IDNA from Node's URL parser).

```
npm install formguard-verify
```

Same behaviour and test cases as the [PHP SDK](../php/README.md); the
[Python SDK](../python/README.md) has the same API in snake_case.

## Quick start

```js
import { verify } from 'formguard-verify';

const decision = await verify(
  req.body.formguard_token,                  // hidden input the widget adds to the form
  [
    { name: 'email', type: 'email', value: req.body.email },
    { name: 'phone', type: 'phone', value: req.body.phone },
  ],
  'fg_pub_yoursitekey',
  { failMode: 'open', rules: { blockRole: true } },
);

decision.accepted;          // false when any field blocks
decision.reasons;           // [{ field: 'email', reason: 'disposable' }]
decision.field('email');    // { accepted, blocking, status, reasons, suggestion, source, binding, message }
decision.token;             // { present, valid, reason }
```

`verify()` never throws for bad input or an unreachable API. For each field it:

1. runs the local checks (syntax, disposable, role account, free provider, typo, phone and URL
   plausibility) against the bundled lists;
2. if the token is authentic, current, for your site key and has an entry whose hash matches the
   submitted value (`binding: 'bound'`), adds the API verdict (`source: 'api'`);
3. applies your site rules (`Policy`) to local and API reasons alike — an API `risky` for
   `free_provider` does not block unless `blockFree` is on; API `unknown` never blocks;
4. with no usable verdict for a non-empty field (no token, invalid token, value changed after the
   check, field missing from the token): `failMode: 'open'` (default) lets the local checks
   decide; `'closed'` blocks with reason `unverified` ("please submit again"). An email that
   cannot be hashed (§2, e.g. `a@☃.com`) is never `unverified`: the local syntax check rejects it.

Empty fields pass (required-ness is your form's job). `field.message` is the visitor message for
`blocking[0]` in English or the `lang` you pass (override per key with `messages`). Texts, keys
and the order of `blocking` (a typo with a suggestion first, carrying the full suggested address
`john@gmail.com`) come from `open/spec/messages.json`, shared with the browser script and the
WordPress plugin, so visitors read the same words wherever the check ran.

### Options

| Option | Default | |
|---|---|---|
| `keys` | shared `KeyStore` | `KeyStore`, `KeySet`, or a keys.json document (string/object) |
| `apiBase` | `https://api.formguard.org` | for the default KeyStore |
| `failMode` | `'open'` | `'open'` \| `'closed'` |
| `rules` | see `DEFAULT_RULES` | `blockDisposable` (on), `blockTypos` (on), `blockPremiumRate` (on), `blockRole`, `blockFree`, `blockVoip`, `blockParked`, `blockGibberish`, `blockUnreachable`, `blockRisky` (off); snake_case also accepted |
| `allowedCountries` | all | ISO alpha-2 list for the coarse local phone rule |
| `lists` | bundled | `Lists.fromDirectory(dir)` / `Lists.fromArrays(...)` |
| `messages` | built in | overrides by key (`email_typo`, `email_syntax`, … see `MESSAGES`) |
| `lang` | `'en'` | visitor-message language: `en`, `nl`, `de`, `fr`, `es` (`nl-BE` works; others fall back to English) |
| `skewSeconds`, `clock` | 60, `Date.now` | |

`verifySync(token, fields, siteKey, keySet, opts)` does the same with a known `KeySet` (no
fetching); `checkFields(fields, opts)` runs the local checks only (no token, no API).

### Keys (`keys.json`)

`KeyStore` fetches `{apiBase}/v1/keys.json` (`{"v":1,"alg":"Ed25519","keys":{kid: base64url raw
32-byte key}}`), caches it 24 h, and on a token with an unknown `kid` refetches once. Fetch
attempts are rate-limited to one per 10 minutes (`refreshIntervalMs`), successful or not, so
an API outage or a stream of bogus kids never makes every request wait; a failed fetch keeps
the old keys. Pass `cache: { get(), set(json, ttlSeconds) }` to share keys between processes
(Redis, a file). With no keys at all every token is `unknown_kid` and `failMode` applies.

```js
import { KeyStore } from 'formguard-verify';
const keys = new KeyStore({ cache: { get: () => redis.get('fg:keys'), set: (j, t) => redis.set('fg:keys', j, 'EX', t) } });
```

## Framework examples

### Express

```js
import express from 'express';
import { verify } from 'formguard-verify';

const app = express();
app.use(express.urlencoded({ extended: false }));

app.post('/contact', async (req, res) => {
  const d = await verify(req.body.formguard_token, [
    { name: 'email', type: 'email', value: req.body.email ?? '' },
    { name: 'website', type: 'url', value: req.body.website ?? '' },
  ], process.env.FORMGUARD_SITE_KEY, { failMode: 'open' });
  if (!d.accepted) {
    return res.status(422).json({ errors: Object.fromEntries(d.fields.filter((f) => !f.accepted).map((f) => [f.name, f.message])) });
  }
  // ... handle the submission
  res.redirect(303, '/thanks');
});
```

### Fastify

```js
import Fastify from 'fastify';
import formbody from '@fastify/formbody';
import { verify } from 'formguard-verify';

const app = Fastify();
await app.register(formbody);
app.post('/signup', async (req, reply) => {
  const { email = '', phone = '', formguard_token } = req.body;
  const d = await verify(formguard_token, [
    { name: 'email', type: 'email', value: email },
    { name: 'phone', type: 'phone', value: phone },
  ], process.env.FORMGUARD_SITE_KEY, { allowedCountries: ['NL', 'BE'] });
  if (!d.accepted) return reply.code(422).send({ reasons: d.reasons });
  return { ok: true };
});
```

### Next.js (App Router route handler)

```ts
// app/api/contact/route.ts
import { verify } from 'formguard-verify';

export const runtime = 'nodejs'; // node:crypto is needed (not the Edge runtime)

export async function POST(request: Request) {
  const form = await request.formData();
  const d = await verify(String(form.get('formguard_token') ?? ''), [
    { name: 'email', type: 'email', value: String(form.get('email') ?? '') },
  ], process.env.FORMGUARD_SITE_KEY!, { failMode: 'closed' });
  if (!d.accepted) return Response.json({ errors: d.reasons }, { status: 422 });
  return Response.json({ ok: true });
}
```

In a Server Action the same call works with the action's `FormData`.

## Low-level API (same as the PHP SDK)

```js
import { KeySet, Verifier, canonicalEmail, emailHash, valueHash, checkEmail, Lists, Policy } from 'formguard-verify';

canonicalEmail('First.Last+shop@googlemail.com'); // { domain: 'googlemail.com', canonical: 'firstlast@gmail.com' }
emailHash('First.Last+shop@googlemail.com');      // sha256 hex of the canonical address, null when not hashable
valueHash(' +31 6 12345678 ');                    // phone / URL: sha256 of the trimmed value

const verifier = new Verifier(KeySet.fromJson(keysJson), 'fg_pub_yoursitekey'); // 60 s skew
const r = verifier.verify(token, fields, ['valid', 'unknown']); // statuses you accept; 'unknown' always
r.accepted; r.reason; r.tokenValid();
r.field('email').binding; // bound | missing | hash_mismatch | unhashable | empty

const res = checkEmail('john@gmial.com', Lists.bundled()); // { status: 'risky', reasons: ['typo_suspected'], suggestion: 'gmail.com' }
new Policy({ blockRole: true }).blocking('email', res.reasons, null, res.details);
```

Token-level reasons (token unusable — follow your `failMode`): `malformed`, `unknown_kid`,
`bad_signature`, `bad_version`, `not_yet_valid`, `expired`, `site_key_mismatch`.
Field-level reasons (token authentic, a field not covered/accepted): `field_missing`,
`hash_mismatch`, `status_rejected`.

Local checks are those of the PHP SDK: pragmatic email syntax (Unicode allowed; IP literals,
dotless domains, comments rejected), `disposable` (domain or a parent listed), `role_account`,
`free_provider`, `typo_suspected` (typo map hits block under `blockTypos`; edit-distance-1
guesses against the top domains are suggestions only); **phone is basic plausibility only, not
libphonenumber** (characters, 6–15 digits, a known calling code, coarse allowed countries);
URL syntax, `unsupported_scheme`, `private_address`.

## IDNA

Email domains are converted with UTS-46 non-transitional + IDNA2008 rules exactly like the
reference (`idna.encode(d, uts46=True, transitional=False)` in Python). Node has no IDNA2008
tables, so `src/idna.ts` is the widget's implementation (copied from
`open/widget/src/idna.ts`): Node's WHATWG URL parser does the mapping and Punycode, and the
IDNA2008 rules it does not apply (no `_`, symbols or emoji, hyphen rules, CONTEXTO, Bidi) are
re-applied. It matches all 28 email vectors and all 3,089 cases of the widget's differential
corpus generated by the Python reference (`open/widget/test/fixtures/idna_cases.json`), which
the tests run. Residual risk: a future Node with a different Unicode version than Python's
`idna` tables; a mismatch only means the binding falls back to local checks (`hash_mismatch` →
`failMode`), never a wrong accept.

## Lists

The build copies `open/lists/*.txt|json` into `dist/lists/`; `Lists.bundled()` reads them (in a
repository checkout without a build it falls back to `open/lists/`). To update: refresh
`open/lists/` (see `open/lists/README.md`), then `npm run build` and publish a new version.
`FORMGUARD_LISTS_DIR=/path npm run build` bundles another directory; at runtime
`Lists.fromDirectory(dir)` reads any directory with the same file names (missing files = empty).

## Differences from the PHP SDK

- **Extra layer:** `verify()`/`checkFields()` (local checks + token + Policy + fail_mode) and a
  keys.json `KeyStore` (24 h cache, rate-limited refetch on unknown kid). In PHP that logic
  lives in the WordPress plugin (`Engine`, `Keys`); the per-field rules are ported from there.
- **No degraded modes:** IDNA, NFC and Ed25519 are always available, so there is no
  `unsupported`/`sodium_missing` state; every vector is hashed, none skipped.
- **`private_address`** uses one explicit range table (shared by the Node and Python SDKs):
  private, loopback, link-local, CGNAT `100.64/10`, documentation, benchmark, multicast,
  reserved, and IPv4-mapped IPv6. PHP's `FILTER_FLAG_NO_PRIV_RANGE|NO_RES_RANGE` (version
  dependent) lets `100.64.0.0/10`, `224.0.0.0/4`, `203.0.113.0/24` and `::ffff:10.0.0.1` through.
- Greek final sigma (`ΣΊΣΥΦΟΣ@example.gr` vector) lowercases as in Python `str.lower()` in all three
  SDKs; the PHP SDK applies the rule itself because `mb_strtolower()` before PHP 8.3 does not.

## Cross-check CLI

```
npx formguard-verify vectors [open/spec/vectors.json]   # one line per vector, exit 1 on mismatch
npx formguard-verify token --keys keys.json --site-key fg_pub_x --token T [--now 1765100100] \
    --field email:email:a@b.org --field tel:phone:+31612345678
```

## Development

```
npm install          # dev dependencies only: typescript, @types/node
npm test             # build (ESM + CJS + lists) and run node:test (vectors, IDNA corpus, tokens, checks, verify)
npm run vectors
```

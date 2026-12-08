#!/usr/bin/env node
// formguard-verify — cross-check helper.
//
//   formguard-verify vectors [path/to/vectors.json]
//       Run every protocol v1 vector (§2–3) and print one line per vector; exit 1 on a mismatch.
//   formguard-verify token --keys keys.json --site example.com [--site-key K] --token T
//                          [--now unix] [--field name:type:value ...]
//       Verify a token offline and print the low-level result as JSON.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE } from './here.js';
import { canonicalEmail, emailHash, valueHash } from './email.js';
import { KeySet, Verifier, type SubmittedField } from './token.js';

function vectors(path: string): number {
  const d = JSON.parse(readFileSync(path, 'utf8'));
  let fail = 0;
  for (const v of d.emails) {
    const c = canonicalEmail(v.input);
    const got = { hashable: c !== null, domain: c?.domain ?? null, canonical: c?.canonical ?? null, hash: emailHash(v.input) };
    const ok = got.hashable === v.hashable && got.domain === v.domain && got.canonical === v.canonical && got.hash === v.hash;
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} email ${JSON.stringify(v.input)} -> ${got.hash ?? 'not hashable'}`);
  }
  for (const v of d.values) {
    const h = valueHash(v.input);
    if (h !== v.hash) fail++;
    console.log(`${h === v.hash ? 'OK  ' : 'FAIL'} value ${JSON.stringify(v.input)} -> ${h}`);
  }
  console.log(`${d.emails.length + d.values.length - fail}/${d.emails.length + d.values.length} vectors match`);
  return fail ? 1 : 0;
}

function token(args: string[]): number {
  let keys = '', site = '', siteKey = '', tok = '', now: number | undefined;
  const fields: SubmittedField[] = [];
  for (let i = 0; i < args.length; i += 2) {
    const v = args[i + 1] ?? '';
    switch (args[i]) {
      case '--keys': keys = readFileSync(v, 'utf8'); break;
      case '--site': site = v; break;
      case '--site-key': siteKey = v; break;
      case '--token': tok = v; break;
      case '--now': now = Number(v); break;
      case '--field': {
        const [name, type, ...rest] = v.split(':');
        fields.push({ name, type, value: rest.join(':') });
        break;
      }
      default: throw new Error('unknown option ' + args[i]);
    }
  }
  const verifier = new Verifier(KeySet.fromJson(keys), site, { siteKey: siteKey || null, ...(now === undefined ? {} : { clock: () => now! }) });
  const r = verifier.verify(tok, fields);
  const out = { accepted: r.accepted, reason: r.reason, fields: Object.fromEntries(Object.entries(r.fields).map(([k, f]) => [k, f.binding])) };
  console.log(JSON.stringify(out));
  return 0;
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'vectors') {
  // Default: the repository's open/spec/vectors.json (dist/esm|cjs -> open/spec).
  process.exitCode = vectors(rest[0] ?? join(HERE, '..', '..', '..', '..', 'spec', 'vectors.json'));
} else if (cmd === 'token') {
  process.exitCode = token(rest);
} else {
  console.error('usage: formguard-verify vectors [vectors.json] | token --keys F --site D [--site-key K] --token T [--now N] [--field n:t:v]');
  process.exitCode = 2;
}

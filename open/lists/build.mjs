#!/usr/bin/env node
// Validates the lists in this directory (format, sorting, overlaps, typo-map targets).
// Since v2 (docs/v2-keyless.md §5) only the check API reads these lists; the widget, the
// WordPress plugin and the SDKs bundle no list, so nothing is generated any more.
// Usage: node build.mjs [--check]   (both forms only validate; --check is kept for CI)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

function readLines(name) {
  const lines = readFileSync(join(here, name), 'utf8').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function fail(msg) {
  console.error('build.mjs: ' + msg);
  process.exit(1);
}

function checkDomainList(name, lines, { sorted = true } = {}) {
  const seen = new Set();
  lines.forEach((d, i) => {
    if (d !== d.trim().toLowerCase() || !DOMAIN_RE.test(d)) fail(`${name}:${i + 1}: not a lowercase ASCII domain: ${JSON.stringify(d)}`);
    if (seen.has(d)) fail(`${name}:${i + 1}: duplicate ${d}`);
    seen.add(d);
  });
  if (sorted) {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i - 1] >= lines[i]) fail(`${name}:${i + 1}: not sorted (LC_ALL=C sort -u)`);
    }
  }
  return seen;
}

// ---------------------------------------------------------------------------

const disposable = readLines('disposable_domains.txt');
const free = readLines('free_providers.txt');
const roles = readLines('role_prefixes.txt');
const top = readLines('top_domains.txt');
const typos = JSON.parse(readFileSync(join(here, 'domain_typos.json'), 'utf8'));

const dispSet = checkDomainList('disposable_domains.txt', disposable);
const freeSet = checkDomainList('free_providers.txt', free);
checkDomainList('top_domains.txt', top, { sorted: false }); // ordered by popularity
roles.forEach((r, i) => {
  if (!/^[a-z0-9._-]+$/.test(r)) fail(`role_prefixes.txt:${i + 1}: bad local part ${JSON.stringify(r)}`);
});
for (let i = 1; i < roles.length; i++) if (roles[i - 1] >= roles[i]) fail(`role_prefixes.txt:${i + 1}: not sorted`);
for (const d of top) if (!freeSet.has(d)) fail(`top_domains.txt: ${d} is not in free_providers.txt`);
for (const d of free) if (dispSet.has(d)) fail(`free_providers.txt: ${d} is also listed as disposable`);
for (const [bad, good] of Object.entries(typos)) {
  if (!DOMAIN_RE.test(bad) || !DOMAIN_RE.test(good)) fail(`domain_typos.json: bad entry ${bad} -> ${good}`);
  if (freeSet.has(bad)) fail(`domain_typos.json: ${bad} is a real provider (free_providers.txt) and must not be mapped`);
  if (bad === good) {
    // A pin: a real domain near a top domain that must never be "corrected" (skype.com -> sky.com).
    if (dispSet.has(bad)) fail(`domain_typos.json: pinned ${bad} is on the disposable list`);
    continue;
  }
  if (!freeSet.has(good)) fail(`domain_typos.json: target ${good} is not in free_providers.txt`);
}

// IANA root zone TLDs (tlds.txt): lowercase labels, sorted. Used so a real TLD is never
// "corrected" by edit distance, and to check the slip map below.
const tlds = readLines('tlds.txt');
const tldSet = new Set(tlds);
tlds.forEach((t, i) => {
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(t)) fail(`tlds.txt:${i + 1}: bad TLD ${JSON.stringify(t)}`);
  if (i && tlds[i - 1] >= t) fail(`tlds.txt:${i + 1}: not sorted (LC_ALL=C sort -u)`);
});
for (const t of ['com', 'net', 'org', 'nl', 'de', 'uk']) if (!tldSet.has(t)) fail(`tlds.txt: ${t} missing`);

// typo_endings.json: TLD slips (never a real TLD; the target is one) + Mailcheck's lists.
const endings = JSON.parse(readFileSync(join(here, 'typo_endings.json'), 'utf8'));
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const slips = Object.entries(endings.tld_slips || {});
if (!slips.length) fail('typo_endings.json: tld_slips is empty');
for (let i = 1; i < slips.length; i++) if (slips[i - 1][0] >= slips[i][0]) fail(`typo_endings.json: tld_slips keys not sorted at ${slips[i][0]}`);
for (const [bad, good] of slips) {
  if (!LABEL_RE.test(bad)) fail(`typo_endings.json: bad slip ${bad}`);
  if (tldSet.has(bad)) fail(`typo_endings.json: slip ${bad} is a real TLD (tlds.txt) and must never be corrected`);
  if (!tldSet.has(good)) fail(`typo_endings.json: slip target ${good} is not a TLD`);
}
for (const key of ['mailcheck_top_level_domains', 'extra_top_level_domains']) {
  for (const t of endings[key] || []) {
    const parts = t.split('.');
    if (!parts.every((p) => LABEL_RE.test(p)) || !tldSet.has(parts[parts.length - 1])) fail(`typo_endings.json: ${key}: ${t} does not end in a real TLD`);
  }
}
for (const key of ['mailcheck_second_level_domains', 'extra_second_level_domains']) {
  for (const s of endings[key] || []) if (!LABEL_RE.test(s)) fail(`typo_endings.json: ${key}: bad label ${s}`);
}

// not_disposable.txt: relays and privacy forwarders, "domain # source" per line, sorted. They
// always win over the disposable lists in the API; an upstream pull that re-adds one (or a
// subdomain of one) to disposable_domains.txt must be filtered out (README "Updating").
const allow = readLines('not_disposable.txt').map((line, i) => {
  const m = /^(\S+) # (.*https?:\/\/\S+.*)$/.exec(line);
  if (!m) fail(`not_disposable.txt:${i + 1}: expected "domain # source with a URL"`);
  return m[1];
});
const allowSet = checkDomainList('not_disposable.txt', allow);
for (const d of disposable) {
  const parts = d.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts.slice(i).join('.');
    if (allowSet.has(p)) fail(`disposable_domains.txt: ${d} is covered by not_disposable.txt (${p}); filter it out (README "Updating")`);
  }
}

const pins = Object.entries(typos).filter(([b, g]) => b === g).length;
console.log(`disposable: ${disposable.length}, free providers: ${free.length}, role prefixes: ${roles.length}, typos: ${Object.keys(typos).length - pins} (+ ${pins} pinned real domains), top domains: ${top.length}, not disposable: ${allow.length}, TLD slips: ${slips.length}, TLDs: ${tlds.length}`);
console.log('lists OK');

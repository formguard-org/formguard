// Lazy "email" chunk, loaded when the page has an email field: the list data from open/lists
// (free providers, role prefixes, typo map, top domains) and the probabilistic disposable-domain
// lookup (Golomb-coded set, see open/lists/build.mjs). A disposable hit means "probably
// disposable" (false-positive rate 2^-P per lookup); it stays risky until the API confirms it.
import { N, P, SALT, DATA } from '../generated/disposable';
import { FREE, ROLES, TOP, TYPOS } from '../generated/lists';

const words = (s: string) => s.split(' ');

export const freeProviders = new Set(words(FREE));
export const rolePrefixes = new Set(words(ROLES));
/** Ordered by popularity. */
export const topDomains = words(TOP);
export const typoMap = new Map<string, string>();
for (const target in TYPOS) for (const t of words(TYPOS[target])) typoMap.set(t, target);

// cyrb53 — public-domain 53-bit string hash by bryc.
// Source: https://github.com/bryc/code/blob/master/jshash/experimental/cyrb53.js (function cyrb53).
// Must stay identical to open/lists/build.mjs cyrb53().
function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

let values: Float64Array | null = null;

function decode(): Float64Array {
  const bin = atob(DATA);
  const out = new Float64Array(N);
  const m = 2 ** P;
  let bit = 0, prev = 0;
  const read = () => (bin.charCodeAt(bit >> 3) >> (7 - (bit++ & 7))) & 1;
  for (let i = 0; i < N; i++) {
    let q = 0;
    while (read()) q++;
    let r = 0;
    for (let b = 0; b < P; b++) r = r * 2 + read();
    prev += q * m + r;
    out[i] = prev;
  }
  return out;
}

function has(domain: string): boolean {
  values ||= decode();
  const h = cyrb53(SALT + domain) % (N * 2 ** P);
  let lo = 0, hi = values.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] === h) return true;
    if (values[mid] < h) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

/** True when the domain or one of its parent domains (not the bare TLD) is probably listed. */
export function isDisposable(domain: string): boolean {
  const labels = domain.toLowerCase().replace(/\.$/, '').split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    if (has(labels.slice(i).join('.'))) return true;
  }
  return false;
}

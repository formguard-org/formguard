// Local email checks (spec §7): syntax and gibberish in the core; typo suggestion, role
// account, free provider and disposable need the list data from the lazy "email" chunk.
import { canonicalEmail, pyTrim, type Canonical } from '../spec';
import { isGibberish } from './gibberish';

/** The list data the lazy email chunk provides (see lazy/email.ts). */
export interface EmailLists {
  freeProviders: Set<string>;
  rolePrefixes: Set<string>;
  topDomains: string[];
  typoMap: Map<string, string>;
  isDisposable(domain: string): boolean;
}

export interface EmailLocal {
  /** null when syntax is invalid or the address is not hashable (then it is never sent) */
  canon: Canonical | null;
  reasons: string[];
  /** corrected domain for typo_suspected */
  suggestion: string | null;
}

// Unquoted local part: letters/digits/marks of any script (RFC 6531 / EAI) plus RFC 5322 atext.
const LOCAL_ATOM = /^[\p{L}\p{N}\p{M}!#$%&'*+/=?^_`{|}~-]+(?:\.[\p{L}\p{N}\p{M}!#$%&'*+/=?^_`{|}~-]+)*$/u;
// Quoted local part without control characters, e.g. "john doe"@example.com.
const LOCAL_QUOTED = /^"(?:[^"\\\p{Cc}]|\\[^\p{Cc}])+"$/u;

/** Optimal string alignment distance (Damerau–Levenshtein with adjacent transpositions). */
export function osa(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** Suggest a corrected domain, or null. Never "corrects" a known provider. */
export function suggestDomain(domain: string, lists: EmailLists): string | null {
  const mapped = lists.typoMap.get(domain);
  // A key mapped to itself is a pinned real domain (skype.com, max.com): never "corrected".
  if (mapped) return mapped === domain ? null : mapped;
  if (lists.freeProviders.has(domain) || domain.length < 7) return null;
  // Edit distance against the most common mailbox domains (mailcheck-style). Short domains
  // get a tighter threshold so company domains like "abc.com" are not "corrected" to aol.com.
  const max = domain.length < 9 ? 1 : 2;
  let best: string | null = null;
  let bestD = max + 1;
  for (const t of lists.topDomains) {
    const d = osa(domain, t, max);
    if (d > 0 && d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

const DOMAIN_LABEL = /^[\p{L}\p{N}\p{M}](?:[\p{L}\p{N}\p{M}-]{0,61}[\p{L}\p{N}\p{M}])?$/u;

/**
 * Pragmatic syntax check on the typed address (not on its hash form): accepts internationalised
 * addresses, rejects obvious junk. Independent of IDNA: an address that passes here but cannot
 * be converted by the IDNA subset is "not hashable" — checked locally, not sent (spec §2).
 */
export function emailSyntaxOk(raw: string): boolean {
  const s = pyTrim(raw);
  const at = s.lastIndexOf('@');
  if (at <= 0 || at === s.length - 1) return false;
  const local = s.slice(0, at);
  if (new TextEncoder().encode(local).length > 64) return false;
  if (!LOCAL_ATOM.test(local) && !LOCAL_QUOTED.test(local)) return false;
  // Full-width and ideographic dots count as dots (UTS-46 maps them).
  const labels = s.slice(at + 1).replace(/[\u3002\uff0e\uff61]/g, '.').replace(/\.$/, '').split('.');
  if (labels.length < 2 || !labels.every((l) => DOMAIN_LABEL.test(l))) return false;
  const tld = labels[labels.length - 1];
  // TLD: letters only (≥ 2, any script) or an IDN A-label. Rejects IP literals and "user@host".
  return /^(?:\p{L}[\p{L}\p{M}]+|xn--[a-z0-9-]{2,59})$/iu.test(tld);
}

/** Local checks. Without `lists` (chunk not loaded) only syntax and gibberish run. */
export function checkEmailLocal(raw: string, lists?: EmailLists | null): EmailLocal {
  if (!emailSyntaxOk(raw)) return { canon: null, reasons: ['syntax'], suggestion: null };
  const c = canonicalEmail(raw);
  // Syntax fine but not hashable by the IDNA subset: local-only, nothing to look up or send.
  if (!c) return { canon: null, reasons: [], suggestion: null };
  const reasons: string[] = [];
  const domain = c.domain.replace(/\.$/, '');
  const plus = c.local.indexOf('+');
  const base = plus > 0 ? c.local.slice(0, plus) : c.local;
  let suggestion: string | null = null;
  if (lists) {
    suggestion = suggestDomain(domain, lists);
    if (suggestion) reasons.push('typo_suspected');
    if (lists.rolePrefixes.has(base)) reasons.push('role_account');
    if (lists.freeProviders.has(domain)) reasons.push('free_provider');
    // A typo-squatting domain is often also on the disposable list: the suggestion wins.
    if (!suggestion && lists.isDisposable(domain)) reasons.push('disposable');
  }
  if (isGibberish(base)) reasons.push('gibberish');
  return { canon: c, reasons, suggestion };
}

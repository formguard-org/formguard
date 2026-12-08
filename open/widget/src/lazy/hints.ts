// Lazy chunk `hints`: the site's own phone markup for the API's phone default country — the
// calling code of the site's phone number (a `tel:+…` link or JSON-LD `telephone`; only the
// calling code is ever sent, never the number) and its JSON-LD `addressCountry`. Loaded with the
// first scan that finds a phone field (controller.ts scan; ensureToken waits for it ~300 ms at most); moved out of detect.ts
// unchanged except for the rules that skip personal data (core size gate).

/** At most n code points (a copy of detect.ts cut(): a shared module would split the core). */
const cut = (v: string, n: number): string => Array.from(v).slice(0, n).join('');
/** What a country looks like: a copy of detect.ts COUNTRY_SHAPE. */
const COUNTRY_SHAPE = /^(?:(?=.*\p{L})[\p{L}\p{M} .'\u2019()-]+|\+\d{1,4})$/u;

/**
 * Calling code of a phone number written with `+` (`+32 2 …` -> `+32`), '' otherwise. Calling
 * codes are prefix-free (ITU-T E.164): +1 and +7 have one digit, the two-digit ones are listed
 * below, all others have three (checked against libphonenumber's code list in the tests).
 */
const CC2 = '20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98';
export function callingCode(v: string): string {
  const m = /^\s*\+([\d\s().\/-]+)$/.exec(v || '');
  const d = m ? m[1].replace(/\D/g, '') : '';
  if (d.length < 6) return '';
  const n = '17'.includes(d[0]) ? 1 : CC2.includes(d.slice(0, 2)) ? 2 : 3;
  return '+' + d.slice(0, n);
}

/** schema.org keys whose value is a person (or another party), never the site's organisation. */
const PERSON_KEYS = /^(author|creator|contributor|editor|founders?|employees?|members?|alumni|accountablePerson|actors?|director|performers?|attendees?|organizer|funder|sponsor|recipient|customer|patient|spouse|parents?|children|siblings?|colleagues?|knows|follows|reviews?|reviewedBy)$/;

/** The site's own phone calling code and schema.org addressCountry, once per page (cached). */
let site: [string, string, string] | null = null;
export function siteHints(): [string, string] {
  // per page path and markup (a single-page app may change both)
  const p = location.pathname + '|' + document.querySelectorAll('script[type="application/ld+json"],a[href^="tel:+"]').length;
  if (!site || site[0] !== p) {
    let cc = '';
    let ac = '';
    let nodes = 0;
    // JSON-LD of the site's organisation, never a person (no personal data is sent): a Person / Patient node,
    // any node with givenName / familyName / birthDate, and every person-valued key (author,
    // founder, employee, member, review, ...) are skipped whole. contactPoint is kept: it is
    // the organisation's own (a person inside it is skipped by the node rule). At most ~100 KB,
    // at most 500 nodes.
    const walk = (o: unknown, depth: number): void => {
      if (!o || typeof o !== 'object' || depth > 6 || ++nodes > 500) return;
      const r = o as Record<string, unknown>;
      if (/Person|Patient/.test(String(r['@type'])) || 'givenName' in r || 'familyName' in r || 'birthDate' in r) return;
      if (!cc && typeof r.telephone === 'string') cc = callingCode(r.telephone);
      const a = r.address as Record<string, unknown> | undefined;
      if (!ac && a && typeof a === 'object') {
        const c = a.addressCountry as unknown;
        const v = typeof c === 'string' ? c : c && typeof c === 'object' ? (c as { name?: unknown }).name : '';
        if (typeof v === 'string' && COUNTRY_SHAPE.test(v.trim())) ac = cut(v.trim(), 64);
      }
      for (const k in r) if (!PERSON_KEYS.test(k)) walk(r[k], depth + 1);
    };
    let budget = 100000;
    for (const s of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
      const t = s.textContent || '';
      if ((budget -= t.length) < 0) break;
      try {
        walk(JSON.parse(t), 0);
      } catch {
        /* not JSON */
      }
    }
    // else the first tel:+ link on the page (only its calling code is ever sent)
    const tel = document.querySelector('a[href^="tel:+"]');
    if (!cc && tel) cc = callingCode((tel.getAttribute('href') || '').slice(4));
    site = [p, cc, ac];
  }
  return [site[1], site[2]];
}

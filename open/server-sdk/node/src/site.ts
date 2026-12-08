// Site domain (spec §4.1).
//
// siteDomain() is the spec's site domain of a host, ported from open/spec/gen_vectors.py
// site_domain() (and open/server-sdk/python/src/formguard_verify/site.py): trim; an IP literal
// gives its canonical text form; else lowercase, strip one trailing dot, IDNA to ASCII exactly as
// for email domains, and strip ONE leading "www." only when what remains still contains a dot.
// As a convenience for the configured value, normalizeSite() first reduces a URL
// ("https://www.example.com/contact") or "host:port" to its host.
//
// Only the configured domain is normalised: the token's `sd` is already a site domain and is
// compared as-is. Shared cases: open/spec/vectors.json `sites`, open/server-sdk/testdata/v2.json `sites`.
import { isIP } from 'node:net';
import { domainToAscii, pyStrip } from './email.js';

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;

/** Canonical text form of an IP literal (`[::1]` -> `::1`), or null when it is not one. */
function ipLiteral(raw: string): string | null {
  const s = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  const v = isIP(s);
  if (v === 4) return s;
  if (v === 6) {
    try {
      return new URL(`http://[${s}]/`).hostname.slice(1, -1); // RFC 5952 form, as Python's ipaddress
    } catch {
      return null;
    }
  }
  return null;
}

/** Spec §4.1 for a host; null when it is invalid. */
export function siteDomain(host: unknown): string | null {
  if (typeof host !== 'string') return null;
  const raw = pyStrip(host);
  const ip = ipLiteral(raw);
  if (ip !== null) return ip;
  let d = raw.toLowerCase();
  if (d.endsWith('.')) d = d.slice(0, -1);
  if (d === '' || d.endsWith('.')) return null;
  let a = domainToAscii(d);
  if (a === null) return null;
  if (a.startsWith('www.') && a.slice(4).includes('.')) a = a.slice(4);
  return a;
}

/** Host part of a configured value: drops scheme, path/query/fragment, userinfo and port. */
function hostOf(s: string): string {
  if (SCHEME.test(s)) {
    s = s.replace(SCHEME, '').split(/[/?#]/, 1)[0];
    s = s.slice(s.lastIndexOf('@') + 1);
  } else {
    s = s.split(/[/?#]/, 1)[0];
  }
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    return end > 0 ? s.slice(0, end + 1) : s;
  }
  if (s.split(':').length === 2) s = s.split(':')[0];
  return s;
}

/** `" https://www.Example.com/contact "` -> `"example.com"`; `"müller.de"` -> `"xn--mller-kva.de"`. '' when empty or invalid. */
export function normalizeSite(site: unknown): string {
  if (typeof site !== 'string') return '';
  return siteDomain(hostOf(pyStrip(site))) ?? '';
}

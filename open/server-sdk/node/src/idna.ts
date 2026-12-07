// Copied from open/widget/src/idna.ts (toAsciiDomain() and its helpers urlToAscii, hyphenOk,
// contextO, bidiClass, bidiOk, uLabelOk), unchanged except for this header and the import path.
// Node's WHATWG URL parser (ada) provides the UTS-46 mapping + Punycode encoding.
// Judged by open/spec/vectors.json and open/widget/test/fixtures/idna_cases.json.

// Domain -> ASCII (spec §2 step 3: IDNA, UTS-46 non-transitional).
//
// The reference implementation is Python `idna.encode(d, uts46=True, transitional=False)`
// (open/spec/gen_vectors.py). Shipping the UTS-46 + IDNA2008 tables would cost ~40 KB, so
// this module uses the browser's URL parser (WHATWG "domain to ASCII" = UTS-46 ToASCII,
// non-transitional, CheckBidi + CheckJoiners) for the mapping and Punycode encoding, then
// re-applies the IDNA2008 label rules that the reference enforces and the URL parser does not:
//
//   * ASCII labels must be LDH ([a-z0-9-]); no "_" (URL accepts it, IDNA2008 does not)
//   * no leading/trailing "-", no "--" in positions 3-4 (CheckHyphens is off in WHATWG)
//   * no empty labels (except one trailing root label), label <= 63, domain <= 253 octets
//   * "xn--" labels must decode, end without "-", and round-trip through the URL parser
//   * U-label code points approximate IDNA2008 PVALID: general category Ll Lu Lo Lm Nd Mn Mc,
//     minus Default_Ignorable, the "IgnorableBlocks" and old Hangul jamo, minus the RFC 5892
//     exception list; CONTEXTO rules (RFC 5892 appendix A.3-A.9) are implemented; CONTEXTJ
//     (ZWJ/ZWNJ) is delegated to the URL parser's CheckJoiners.
//   * RFC 5893 Bidi rule per label (as Python's check_bidi), with Bidi_Class approximated from
//     script + category because JS regexps have no Bidi_Class property.
//   * percent signs and IPv4-style numeric hosts never reach the URL parser's special cases
//     (a sentinel label is appended so "0x7f.1" is not rewritten to "127.0.0.1").
//
// Known divergences from the reference (documented in README, covered by tests):
//   * Unicode version differences between the browser's ICU and Python's idna tables.
//   * Browsers whose URL parser applies UTS-46 CheckBidi domain-wide (Chromium/ICU) also reject
//     e.g. an all-digit label next to an RTL label, which Python accepts. Node (ada) does not.
//   * CONTEXTJ (ZWJ/ZWNJ) is checked by the URL parser where it implements it (ICU does).
//   * PVALID is approximated by general category (exact tables are derived per code point).
// When conversion fails the address is "not hashable": nothing is sent to the API for it,
// but local checks still run (spec §2).
import { punyDecode } from './punycode.js';

const LDH = /^[a-z0-9-]+$/;
// Characters IDNA2008 marks DISALLOWED although their category would allow them (RFC 5892 §2.6).
const EXC_DISALLOWED = /[ـߺ〮〯〱-〵〻]/u;
// PVALID exceptions outside the LetterDigits categories.
const EXC_PVALID = /[ßς۽۾་〇]/u;
const LETTER_DIGIT = /[\p{Ll}\p{Lu}\p{Lo}\p{Lm}\p{Nd}\p{Mn}\p{Mc}]/u;
const IGNORABLE = /[\p{Default_Ignorable_Code_Point}⃐-⃿\u{1d100}-\u{1d24f}ᄀ-ᇿꥠ-꥿ힰ-퟿]/u;
const GREEK = /\p{Script=Greek}/u;
const HEBREW = /\p{Script=Hebrew}/u;
const KANA_HAN = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** Run the URL parser's domain-to-ASCII. Returns null if it rejects the input. */
function urlToAscii(domain: string): string | null {
  try {
    // ".fg" sentinel: the host can never "end in a number", so no IPv4 rewriting happens.
    const h = new URL('http://' + domain + '.fg/').hostname;
    return h.endsWith('.fg') ? h.slice(0, -3) : null;
  } catch {
    return null;
  }
}

function hyphenOk(label: string): boolean {
  return label[0] !== '-' && label[label.length - 1] !== '-' && label.slice(2, 4) !== '--';
}

function contextO(cps: string[], i: number): boolean {
  const cp = cps[i];
  switch (cp) {
    case '·': return cps[i - 1] === 'l' && cps[i + 1] === 'l';
    case '͵': return i + 1 < cps.length && GREEK.test(cps[i + 1]);
    case '׳': case '״': return i > 0 && HEBREW.test(cps[i - 1]);
    case '・': return cps.some((c) => c !== '・' && KANA_HAN.test(c));
  }
  return false;
}

// Bidi_Class approximation for the characters that can survive uLabelOk (letters, marks,
// digits, "-"). JS regexps have no Bidi_Class property, so it is derived from script/category.
const BIDI_R = /[\p{Script=Hebrew}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Nko}\p{Script=Adlam}\p{Script=Mende_Kikakui}\p{Script=Imperial_Aramaic}\p{Script=Phoenician}\p{Script=Kharoshthi}\p{Script=Old_South_Arabian}\p{Script=Avestan}\p{Script=Yezidi}]/u;
const BIDI_AL = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Hanifi_Rohingya}]/u;
const BIDI_AN = /[٠-٩٫٬۝࢐࢑࣢\u{10d30}-\u{10d39}\u{10e60}-\u{10e7e}]/u;
const BIDI_EN = /[0-9۰-۹⁰-⁹₀-₉\u{1d7ce}-\u{1d7ff}]/u;

function bidiClass(c: string): string {
  if (BIDI_AN.test(c)) return 'AN';
  if (BIDI_EN.test(c)) return 'EN';
  if (c === '-') return 'ES';
  if (/[\p{Mn}\p{Me}]/u.test(c)) return 'NSM';
  if (BIDI_R.test(c)) return 'R';
  if (BIDI_AL.test(c)) return 'AL';
  return 'L';
}

/** RFC 5893 §2 Bidi rule per label, as Python idna's check_bidi() applies it. */
function bidiOk(cps: string[]): boolean {
  const cls = cps.map(bidiClass);
  if (!cls.some((x) => x === 'R' || x === 'AL' || x === 'AN')) return true;
  const rtl = cls[0] === 'R' || cls[0] === 'AL';
  if (!rtl && cls[0] !== 'L') return false; // rule 1
  let end = cls.length - 1;
  while (end > 0 && cls[end] === 'NSM') end--;
  if (rtl) {
    if (cls.some((x) => x === 'L')) return false; // rule 2
    if (!/^(R|AL|EN|AN)$/.test(cls[end])) return false; // rule 3
    if (cls.includes('EN') && cls.includes('AN')) return false; // rule 4
  } else {
    if (cls.some((x) => x === 'R' || x === 'AL' || x === 'AN')) return false; // rule 5
    if (cls[end] !== 'L' && cls[end] !== 'EN') return false; // rule 6
  }
  return true;
}

/** IDNA2008 check_label() approximation for a decoded (Unicode) label. */
function uLabelOk(label: string): boolean {
  if (!label || label.normalize('NFC') !== label || !hyphenOk(label)) return false;
  const cps = Array.from(label);
  if (/^\p{M}/u.test(cps[0])) return false;
  let arabicIndic = false, extArabicIndic = false;
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i];
    if (c.charCodeAt(0) < 0x80) {
      if (!LDH.test(c)) return false;
      continue;
    }
    if (c >= '٠' && c <= '٩') arabicIndic = true;
    if (c >= '۰' && c <= '۹') extArabicIndic = true;
    if (c === '‌' || c === '‍') continue; // CONTEXTJ: checked by the URL parser
    if (/[·͵׳״・]/u.test(c)) {
      if (!contextO(cps, i)) return false;
      continue;
    }
    if (EXC_PVALID.test(c)) continue;
    if (EXC_DISALLOWED.test(c) || IGNORABLE.test(c) || !LETTER_DIGIT.test(c)) return false;
    // Upper/title case letters are mapped away by UTS-46; any left over are not PVALID.
    if (c.toLowerCase() !== c) return false;
  }
  return !(arabicIndic && extArabicIndic) && bidiOk(cps);
}

/**
 * Convert an already lower-cased domain (one trailing dot already stripped) to its ASCII
 * form, or null if the reference implementation would reject it.
 */
export function toAsciiDomain(domain: string): string | null {
  if (!domain) return null;
  // ASCII characters must already be LDH or dots: anything else (space, %, _, /, :, @ …)
  // is rejected by IDNA2008 and must not be "repaired" by the URL parser.
  if (/[\x00-\x2c\x2f\x3a-\x60\x7b-\x7f]/.test(domain)) return null;
  // eslint-disable-next-line no-control-regex
  const ascii = /^[\x00-\x7f]*$/.test(domain) ? domain : urlToAscii(domain);
  if (ascii === null || ascii.length > 254) return null;
  const labels = ascii.split('.');
  let trailing = false;
  if (labels[labels.length - 1] === '') {
    labels.pop();
    trailing = true;
  }
  if (!labels.length) return null;
  for (const label of labels) {
    if (!label || label.length > 63 || !LDH.test(label)) return null;
    if (label.startsWith('xn--')) {
      const body = label.slice(4);
      if (!body || body.endsWith('-')) return null;
      const u = punyDecode(body);
      if (u === null || !uLabelOk(u) || urlToAscii(u) !== label) return null;
    } else if (!hyphenOk(label)) {
      return null;
    }
  }
  const out = labels.join('.') + (trailing ? '.' : '');
  return out.length > (trailing ? 254 : 253) ? null : out;
}

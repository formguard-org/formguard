// Field and form detection. Decides which inputs FormGuard checks and which it never touches.
import type { FieldType } from './types';

const TYPES: FieldType[] = ['email', 'phone', 'url'];

// Input types that are never checked, whatever the attributes say.
const NEVER_TYPES = new Set([
  'password', 'hidden', 'search', 'checkbox', 'radio', 'file', 'submit', 'button', 'image', 'reset',
  'range', 'color', 'date', 'datetime-local', 'month', 'week', 'time',
]);

// Payment / credential-like fields: never read, even with an explicit override. A word counts
// only at the start of a name/id token: after a separator, never after a digit or letter, so a
// random id suffix (Shopify `…__contatti_check_7MJ7cc--contactemail`) is no `cc`.
const PAYMENT_RE = /(?:^|[^a-z0-9])(?:cc(?:[^a-z]|$)|card|credit|debit|cvv|cvc|csc|cvn|iban|bic(?:[^a-z]|$)|swift|expir|exp-?date|security-?code|account-?(?:no|num)|routing|sort-?code|pin(?:[^a-z]|$)|ssn|bsn|tax-?id|vat-?id|passport|pass(?:word|wd)|pwd|otp|one-?time)/i;

// Every alternative is a whole word of the descriptor (so short stems do not match inside other words): a stem may
// follow a known prefix (`useremail`, `homephone`) and take a known suffix (`telefoonnummer`,
// `emailaddress`), but never sits inside another word (`position` is no `sitio`, `excellent` no
// `cell`, `automobile` no `mobile`, `iphone` no `phone`). Accented letters count as letters.
const L = 'a-z\u00e0-\u024f';
const word = (stems: string, suffix: string) =>
  new RegExp('(?:^|[^' + L + '])(?:your|user|contact|customer|client|company|business|home|work|personal|billing|shipping|main|primary|alt|other)?(?:' + stems + ')' + suffix + '(?![' + L + '])', 'i');
const NUM = '(?:numbers?|nummer|nr|no|num)?';
const EMAIL_RE = word('e-?mail|courriel|correo|mailadres|e-?post|posta-?elettronica|mail', '(?:address|addr|adres|adresse)?s?');
const PHONE_RE = word('phone|tel|t[eé]l[eé]f(?:o|oo)n[eo]?|t[eé]l[eé]phone|mobile?|mobiele?|handy|puhelin|gsm|cell(?:ular)?|whatsapp|portable|m[oó]vil|rufnummer', '(?:phone)?' + NUM);
// type="tel" is also used for things that are not phone numbers: quantity steppers, an age gate's
// day / month / year boxes, a postcode or a one-time code. Such a field is no phone field unless
// its descriptor also names a phone, in the core's stems or the label table (real-world survey
// 2026-12, problem 1). Whole words only, case-insensitive, no wildcards (a narrow list that never hides a real phone field).
const NOT_PHONE = new RegExp('(?:^|[^' + L + '])(?:qty|quantity|quantit[aàé]|quantidade|aantal|anzahl|menge|cantidad|antall?|amount|bedrag|betrag|importe?|montant|dd|mm|yy|yyyy|jj|jjjj|aaaa|day|month|year|dag|maand|jaar|tag|monat|jahr|jour|mois|ann[eé]e|d[ií]a|mes|a[nñ]o|giorno|mese|anno|[aâ]ge|et[aà]|idade|edad|alter|leeftijd|date|datum|fecha|birth(?:day|date)?|dob|geburt(?:sdatum|stag)?|naissance|nacimiento|nascita|zip|post(?:code|al|nummer|inumero)|plz|cap|cp|code|pin|otp|fax)(?![' + L + '])', 'i');
const NOT_TEL = 'type=tel, not phone';
const URL_RE = word('web-?sites?|home-?page|url|site-?web|webseite|webpagina|sitio-?web|web', '(?:address|adres|adresse)?');
const NO_HINT = 'no email/phone/url hint';
/** Text that describes a field: name, id, autocomplete, placeholder, aria-label, label text. */
function descriptor(el: HTMLInputElement): string {
  const parts = [el.name, el.id, el.getAttribute('placeholder') || '', el.getAttribute('aria-label') || ''];
  if (el.labels) for (const l of Array.from(el.labels)) parts.push(l.textContent || '');
  // Normalise separators so "billing_phone", "billingPhone" and "billing-phone" look alike.
  return parts
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/[_\s.[\]]+/g, '-')
    .toLowerCase();
}

/**
 * Selector mappings (`fields` / `forms` config, data-fields / data-forms on the script tag).
 * Set once by the controller; later entries win when several selectors match.
 */
let fieldMap: Record<string, string> = {};
let formMap: Record<string, string> = {};
export function setMappings(fields: Record<string, string>, forms: Record<string, string>): void {
  fieldMap = fields || {};
  formMap = forms || {};
}

function mapped(el: Element, map: Record<string, string>): string | null {
  let out: string | null = null;
  for (const sel in map) {
    try {
      if (el.matches(sel)) out = String(map[sel]).toLowerCase();
    } catch {
      /* invalid selector: ignored (the debug view lists it) */
    }
  }
  return out;
}

/** [value, source]: data-formguard on the element wins over a selector mapping. */
function override(el: Element, map: Record<string, string>): [string | null, string] {
  const v = el.getAttribute('data-formguard');
  if (v !== null) return [v.trim().toLowerCase(), 'data-formguard'];
  return [mapped(el, map), 'mapping'];
}

/** True for fields FormGuard must never read: password, payment, hidden, textarea, … */
export function isForbidden(el: Element): boolean {
  if (!(el instanceof HTMLInputElement)) return true; // textarea, select, contenteditable
  const type = (el.getAttribute('type') || 'text').toLowerCase();
  if (NEVER_TYPES.has(type)) return true;
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
  if (/(?:^|\s)(?:cc-|current-password|new-password|one-time-code)/.test(ac)) return true;
  return PAYMENT_RE.test([el.name, el.id, ac].join(' ').replace(/_/g, '-'));
}

/** True for a login form (password field without registration signals). */
export function isLoginForm(form: HTMLFormElement): boolean {
  const pw = form.querySelectorAll('input[type="password"]');
  if (!pw.length) return false;
  if (pw.length > 1) return false; // password + confirm: registration
  if (form.querySelector('input[autocomplete~="new-password"]')) return false;
  // Email + confirm-email: registration.
  const emails = Array.from(form.querySelectorAll('input')).filter((i) => classify(i, true) === 'email');
  return emails.length < 2;
}

/** Why a form is skipped (data-formguard / mapping `off`, search, login), or '' when it is checked. */
export function formSkipReason(form: HTMLFormElement | null): string {
  if (!form) return '';
  const [o, src] = override(form, formMap);
  if (o === 'off') return src + ' off';
  if (o === 'on') return '';
  if (form.getAttribute('role') === 'search' || form.closest('[role="search"]')) return 'search form';
  return isLoginForm(form) ? 'login form' : '';
}

/** Whether a form is skipped entirely. */
export function formSkipped(form: HTMLFormElement | null): boolean {
  return !!formSkipReason(form);
}

/** Explicit form `off` (attribute or mapping): wins over field overrides. */
function formOff(form: HTMLFormElement | null): boolean {
  return !!form && override(form, formMap)[0] === 'off';
}

/**
 * [type or null, short reason]. The reason feeds the debug view (`?formguard-debug`).
 * `ignoreForm` skips the form-level checks (used while classifying for isLoginForm).
 */
export function explain(el: Element, ignoreForm = false): [FieldType | null, string] {
  if (isForbidden(el)) return [null, 'never read'];
  const input = el as HTMLInputElement;
  if (input.disabled || input.readOnly) return [null, 'disabled or read-only'];
  if (!ignoreForm && formOff(input.form)) return [null, 'form off'];
  const [o, src] = override(input, fieldMap);
  if (o === 'off') return [null, src + ' off'];
  if (o && (TYPES as string[]).includes(o)) return [o as FieldType, src];
  if (!ignoreForm) {
    const skip = formSkipReason(input.form);
    if (skip) return [null, skip];
  }
  const type = (input.getAttribute('type') || 'text').toLowerCase();
  const d = descriptor(input);
  // An auto-detected phone field that allows fewer than 6 characters is no phone field.
  const ml = +(input.getAttribute('maxlength') || 0);
  const phone = (why: string): [FieldType | null, string] => (ml > 0 && ml < 6 ? [null, 'maxlength < 6'] : ['phone', why]);
  if (type === 'email') return ['email', 'type=email'];
  if (type === 'tel') return !PHONE_RE.test(d) && NOT_PHONE.test(d) && !(labels && labels(d) === 'phone') ? [null, NOT_TEL] : phone('type=tel');
  if (type === 'url') return ['url', 'type=url'];
  const ac = (input.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
  const last = ac[ac.length - 1];
  const why = 'autocomplete=' + last;
  if (last === 'email') return ['email', why];
  if (last.startsWith('tel')) return /^tel(-national)?$/.test(last) ? phone(why) : [null, why];
  if (last === 'url') return ['url', why];
  if (last === 'username' || last.startsWith('organization') || last.startsWith('address') || last.startsWith('postal')) return [null, why];
  if (type !== 'text' && type !== '') return [null, 'type=' + type];
  if (EMAIL_RE.test(d) && !/confirm-?code|subject/.test(d)) return ['email', 'label/name'];
  if (PHONE_RE.test(d) && !/fax/.test(d)) return phone('label/name');
  if (URL_RE.test(d)) return ['url', 'label/name'];
  // Labels in other languages and scripts: the lazy label table (labels chunk), once loaded.
  const t = labels && labels(d);
  if (t === 'name') return [null, 'name field'];
  if (t) return t === 'phone' ? phone('label table') : [t, 'label table'];
  return [null, NO_HINT];
}

/**
 * For a field typed only by its label, name or placeholder (explain() reason `label/name`):
 * is the value shaped like that type? Such a text field may hold free text ("Phone model":
 * "iPhone 15", "Web designer": "Sales Manager"), which is never sent. Phone: only digits (any
 * script: Arabic-Indic, Persian, full-width, \p{Nd}), spaces and + ( ) - . / with 6–20 digits. URL: at most 2048 characters shaped like a web
 * address with a plausible host (URL_SHAPE), so `Mr.Smith` and `3.5` are not sent. Email values are sent only when hashable anyway (spec §2).
 */
export function shapedLike(type: FieldType, value: string): boolean {
  if (type === 'phone') {
    const digits = value.replace(/\P{Nd}/gu, '').length;
    return /^[\p{Nd}\s+().\/-]+$/u.test(value) && digits >= 6 && digits <= 20;
  }
  if (type === 'url') {
    const m = value.length <= 2048 ? URL_SHAPE.exec(value) : null;
    // A Title-case "top-level domain" is a name, not a TLD: `Mr.Smith`, `St.Louis`.
    return !!m && !/^\p{Lu}\p{Ll}+$/u.test(m[1]);
  }
  return true;
}

/**
 * A plausible web address: optional http(s)://, dot-separated labels (letters of any script,
 * digits, inner hyphens), a top-level domain of 2+ letters (group 1) or a punycode one
 * (xn--…), an optional port and an optional path/query/fragment without whitespace or `@`.
 * So `3.5`, `v1.2`, `localhost`, `user@host` and email addresses are not URL-shaped.
 */
const URL_SHAPE = /^(?:https?:\/\/)?(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(\p{L}{2,}|xn--[a-z0-9-]+)(?::\d{1,5})?(?:[/?#][^\s@]*)?$/iu;

/**
 * The label table (lazy chunk `labels`, src/lazy/labels.ts): descriptor -> type, 'name' (a name
 * field: never checked) or null. Set by the controller once the chunk is loaded.
 */
export type LabelMatch = (descriptor: string) => FieldType | 'name' | null;
let labels: LabelMatch | null = null;
export function setLabels(fn: LabelMatch | null): void {
  labels = fn;
}

/**
 * Does this input need the label table? A visible, enabled text-like input that the core leaves
 * unclassified (no type, autocomplete or core stem), with some descriptor text, on a page that
 * is not declared English or whose label holds non-ASCII text (the core's own stems cover English and the common Latin-script words).
 */
export function wantsLabels(el: HTMLInputElement): boolean {
  const why = explain(el)[1];
  // also a type=tel field about to be skipped as a quantity / date: the table may name a phone
  if (labels || (why !== NO_HINT && why !== NOT_TEL) || !isVisible(el)) return false;
  const d = descriptor(el).replace(/[\d-]+/g, '');
  return !!d && (!/^en\b/i.test(document.documentElement.lang) || /[^\x00-\x7f]/.test(d));
}

/** Field type for an input, or null if FormGuard leaves it alone. */
export function classify(el: Element, ignoreForm = false): FieldType | null {
  return explain(el, ignoreForm)[0];
}

/** Fields that are not rendered (honeypots, collapsed sections) are never checked or blocked on. */
export function isVisible(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden="true"],[hidden],[inert]')) return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true } as never);
  return el.getClientRects().length > 0;
}

/**
 * Explicit default country for a phone field: data-formguard-country on the field or a parent,
 * then an intl-tel-input instance. The page language is NOT used here: it goes to the API as a
 * page hint (pageHints), where it is weak evidence (every default English WordPress says en-US).
 */
export function phoneCountry(el: HTMLInputElement): string | null {
  const attr = el.closest('[data-formguard-country]');
  if (attr) return (attr.getAttribute('data-formguard-country') || '').toUpperCase() || null;
  const w = window as unknown as {
    intlTelInputGlobals?: { getInstance(e: Element): { getSelectedCountryData(): { iso2?: string } } | null };
    intlTelInput?: { getInstance?(e: Element): { getSelectedCountryData(): { iso2?: string } } | null };
  };
  try {
    const getter = (w.intlTelInput && w.intlTelInput.getInstance) || (w.intlTelInputGlobals && w.intlTelInputGlobals.getInstance);
    const iti = getter ? getter(el) : null;
    const iso = iti && iti.getSelectedCountryData().iso2;
    if (iso) return iso.toUpperCase();
  } catch {
    /* not an intl-tel-input field */
  }
  return null;
}

// A country <select>: autocomplete country / country-name, or a name/id such as billing_country,
// shipping-country, country, land, pays, pais, paese, staat, country_code.
const COUNTRY_RE = /(?:^|[^a-z])(?:country|land|pays|pa[ií]s|paese|nazione|staat)(?:-?code)?(?![a-z])/i;
/** What a country looks like (so free text or an address is never sent as a country): letters, spaces, - ' . ( ), or a calling code +NN. */
const COUNTRY_SHAPE = /^(?:(?=.*\p{L})[\p{L}\p{M} .'\u2019()-]+|\+\d{1,4})$/u;

/** At most n code points (never half a surrogate pair; the API counts code points). */
export function cut(v: string, n: number): string {
  return Array.from(v).slice(0, n).join('');
}

/**
 * The country chosen in the same form as a phone field, '' when there is none (privacy: only real country fields count):
 * only (a) a visible <select> named/autocompleted as a country (its value when that is two
 * letters or +NN, else the selected option's text) or (b) a visible text input with
 * autocomplete="country"/"country-name". A free-text input matched only by its name is never
 * read, and a value not shaped like a country (an "@", digits, other characters) is never sent.
 * When several match, the one sharing the phone field's billing/shipping prefix wins.
 */
export function formCountry(el: HTMLInputElement): string {
  const form = el.form;
  if (!form) return '';
  const pre = /^(billing|shipping)/i.exec(el.name || el.id || '');
  let first = '';
  for (const c of Array.from(form.elements) as (HTMLInputElement | HTMLSelectElement)[]) {
    if (c === el) continue;
    const ac = (c.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).pop();
    const byAc = ac === 'country' || ac === 'country-name';
    const id = (c.name || '') + ' ' + (c.id || '');
    let v = (c.value || '').trim();
    if (c.tagName === 'SELECT') {
      if (!byAc && !COUNTRY_RE.test(id.replace(/_/g, '-'))) continue;
      const o = (c as HTMLSelectElement).selectedOptions[0];
      if (v && !/^(?:[A-Za-z]{2}|\+\d{1,4})$/.test(v)) v = ((o && o.text) || '').trim();
    } else if (c.tagName !== 'INPUT' || !byAc || !/^(text|search|)$/i.test(c.getAttribute('type') || '')) continue;
    v = cut(v, 64);
    if (!v || !COUNTRY_SHAPE.test(v) || !isVisible(c)) continue;
    if (pre && id.toLowerCase().startsWith(pre[1].toLowerCase())) return v;
    if (!first) first = v;
  }
  return first;
}

/**
 * Page-level hints for the API's phone default country, from the site's own public markup only:
 * `<html lang>`, og:locale, content-language, the hreflang of the alternate link that is this
 * page, the `lang` of the form's nearest ancestor that has one (when not `<html>`), and, for a
 * form with a phone field, `site`: the calling code of the site's own phone number (a `tel:+…`
 * link or JSON-LD `telephone`; never the number) and its JSON-LD `addressCountry`, read by the
 * lazy `hints` chunk (src/lazy/hints.ts siteHints()).
 * Nothing a visitor types and no hidden field is ever read.
 */
export function pageHints(form?: Element | null, site?: [string, string] | null): Record<string, string> {
  let og = '';
  let cl = '';
  let hl = '';
  for (const m of Array.from(document.querySelectorAll('meta')) as HTMLMetaElement[]) {
    const c = (m.content || '').trim();
    if (!og && m.getAttribute('property') === 'og:locale') og = c;
    if (!cl && (m.httpEquiv || '').toLowerCase() === 'content-language') cl = c;
  }
  const here = location.origin + location.pathname.replace(/\/$/, '');
  for (const l of Array.from(document.querySelectorAll('link[rel~="alternate"][hreflang]')) as HTMLLinkElement[]) {
    const v = (l.getAttribute('hreflang') || '').trim();
    let u = '';
    try {
      const x = new URL(l.getAttribute('href') || '', location.href);
      u = x.origin + x.pathname.replace(/\/$/, '');
    } catch {
      /* bad href */
    }
    if (u === here && v.toLowerCase() !== 'x-default') {
      hl = v;
      break;
    }
  }
  const fl = form && form.closest('[lang]');
  const h: Record<string, string> = {
    lang: cut((document.documentElement.lang || '').trim(), 35),
    og_locale: cut(og, 35),
    content_language: cut(cl, 64),
    hreflang: cut(hl, 35),
    form_lang: fl && fl !== document.documentElement ? cut((fl.getAttribute('lang') || '').trim(), 35) : '',
  };
  if (site) [h.phone_cc, h.address_country] = site;
  for (const k in h) if (!h[k]) delete h[k];
  return h;
}

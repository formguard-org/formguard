// Field and form detection. Decides which inputs FormGuard checks and which it never touches.
import type { FieldType } from './types';

const TYPES: FieldType[] = ['email', 'phone', 'url'];

// Input types that are never checked, whatever the attributes say.
const NEVER_TYPES = new Set([
  'password', 'hidden', 'search', 'checkbox', 'radio', 'file', 'submit', 'button', 'image', 'reset',
  'range', 'color', 'date', 'datetime-local', 'month', 'week', 'time',
]);

// Payment / credential-like fields: never read, even with an explicit override.
const PAYMENT_RE = /(?:^|[^a-z])(?:cc(?:[^a-z]|$)|card|credit|debit|cvv|cvc|csc|cvn|iban|bic(?:[^a-z]|$)|swift|expir|exp-?date|security-?code|account-?(?:no|num)|routing|sort-?code|pin(?:[^a-z]|$)|ssn|bsn|tax-?id|vat-?id|passport|pass(?:word|wd)|pwd|otp|one-?time)/i;

// Every alternative is a whole word of the descriptor (open/spec trust review N3): a stem may
// follow a known prefix (`useremail`, `homephone`) and take a known suffix (`telefoonnummer`,
// `emailaddress`), but never sits inside another word (`position` is no `sitio`, `excellent` no
// `cell`, `automobile` no `mobile`, `iphone` no `phone`). Accented letters count as letters.
const L = 'a-z\u00e0-\u024f';
const word = (stems: string, suffix: string) =>
  new RegExp('(?:^|[^' + L + '])(?:your|user|contact|customer|client|company|business|home|work|personal|billing|shipping|main|primary|alt|other)?(?:' + stems + ')' + suffix + '(?![' + L + '])', 'i');
const NUM = '(?:numbers?|nummer|nr|no|num)?';
const EMAIL_RE = word('e-?mail|courriel|correo|mailadres|e-?post|posta-?elettronica|mail', '(?:address|addr|adres|adresse)?s?');
const PHONE_RE = word('phone|tel|t[eé]l[eé]f(?:o|oo)n[eo]?|t[eé]l[eé]phone|mobile?|mobiel|handy|gsm|cell(?:ular)?|whatsapp|portable|m[oó]vil|rufnummer', '(?:phone)?' + NUM);
const URL_RE = word('web-?sites?|home-?page|url|site-?web|webseite|webpagina|sitio-?web|web', '(?:address|adres|adresse)?');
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
  if (isForbidden(el)) return [null, 'never read (password, payment, hidden, …)'];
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
  if (type === 'email') return ['email', 'type=email'];
  if (type === 'tel') return ['phone', 'type=tel'];
  if (type === 'url') return ['url', 'type=url'];
  const ac = (input.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
  const last = ac[ac.length - 1];
  const why = 'autocomplete=' + last;
  if (last === 'email') return ['email', why];
  if (last.startsWith('tel')) return [/^tel(-national)?$/.test(last) ? 'phone' : null, why];
  if (last === 'url') return ['url', why];
  if (last === 'username' || last.startsWith('organization') || last.startsWith('address') || last.startsWith('postal')) return [null, why];
  if (type !== 'text' && type !== '') return [null, 'type=' + type];
  const d = descriptor(input);
  if (EMAIL_RE.test(d) && !/confirm-?code|subject/.test(d)) return ['email', 'label/name'];
  if (PHONE_RE.test(d) && !/fax/.test(d)) return ['phone', 'label/name'];
  if (URL_RE.test(d)) return ['url', 'label/name'];
  return [null, 'no email/phone/url hint'];
}

/**
 * For a field typed only by its label, name or placeholder (explain() reason `label/name`):
 * is the value shaped like that type? Such a text field may hold free text ("Phone model":
 * "iPhone 15", "Web designer": "Sales Manager"), which is never sent. Phone: only digits,
 * spaces and + ( ) - . / with 6–20 digits. URL: at most 2048 characters shaped like a web
 * address with a plausible host (URL_SHAPE), so `Mr.Smith` and `3.5` are not sent. Email values are sent only when hashable anyway (spec §2).
 */
export function shapedLike(type: FieldType, value: string): boolean {
  if (type === 'phone') {
    const digits = value.replace(/\D/g, '').length;
    return /^[0-9\s+().\/-]+$/.test(value) && digits >= 6 && digits <= 20;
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

/** Default country for a phone field: attribute, intl-tel-input, then <html lang> region. */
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
  const lang = document.documentElement.lang || '';
  const m = /^[a-z]{2,3}[-_]([a-z]{2})\b/i.exec(lang);
  return m ? m[1].toUpperCase() : null;
}

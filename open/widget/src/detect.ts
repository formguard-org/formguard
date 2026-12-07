// Field and form detection. Decides which inputs FormGuard checks and which it never touches.
import type { FieldType } from './types';

const TYPES: FieldType[] = ['email', 'phone', 'url', 'name'];

// Input types that are never checked, whatever the attributes say.
const NEVER_TYPES = new Set([
  'password', 'hidden', 'search', 'checkbox', 'radio', 'file', 'submit', 'button', 'image', 'reset',
  'range', 'color', 'date', 'datetime-local', 'month', 'week', 'time',
]);

// Payment / credential-like fields: never read, even with an explicit override.
const PAYMENT_RE = /(?:^|[^a-z])(?:cc(?:[^a-z]|$)|card|credit|debit|cvv|cvc|csc|cvn|iban|bic(?:[^a-z]|$)|swift|expir|exp-?date|security-?code|account-?(?:no|num)|routing|sort-?code|pin(?:[^a-z]|$)|ssn|bsn|tax-?id|vat-?id|passport|pass(?:word|wd)|pwd|otp|one-?time)/i;

const EMAIL_RE = /e-?mail|courriel|correo|mailadres|epost|posta-?elettronica|^mail$|(?:^|[^a-z])mail(?:[^a-z]|$)/i;
const PHONE_RE = /phone|(?:^|[^a-z])tel(?:[^a-z]|$)|telefo|telefoon|t[eé]l[eé]phone|mobile|mobiel|handy|gsm|cell|whatsapp|portable|movil|móvil|rufnummer/i;
const URL_RE = /website|web-?site|homepage|home-?page|(?:^|[^a-z])url(?:[^a-z]|$)|site-?web|webseite|webpagina|sitio|(?:^|[^a-z])web(?:[^a-z]|$)/i;
const NAME_RE = /(?:^|[^a-z])(?:full-?name|first-?name|last-?name|given-?name|family-?name|sur-?name|fname|lname|your-?name|name|naam|voornaam|achternaam|vorname|nachname|nom|pr[eé]nom|nombre|apellidos?)(?:[^a-z]|$)/i;
const NOT_NAME_RE = /(?:^|-)(?:user|login|company|firma|bedrijf|organi[sz]ation|org(?:-|$)|business|domain|file|display|nick|screen|account|product|project|event|street|city|town|subject|title|card|bank|holder|pet(?:-|$)|child|entreprise|soci[eé]t[eé]|empresa|unternehmen)/i;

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

function override(el: Element): string | null {
  const v = el.getAttribute('data-formguard');
  return v === null ? null : v.trim().toLowerCase();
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

/** Whether a form is skipped entirely. */
export function formSkipped(form: HTMLFormElement | null): boolean {
  if (!form) return false;
  const o = override(form);
  if (o === 'off') return true;
  if (o === 'on') return false;
  if (form.getAttribute('role') === 'search' || form.closest('[role="search"]')) return true;
  return isLoginForm(form);
}

/**
 * Field type for an input, or null if FormGuard leaves it alone.
 * `ignoreForm` skips the form-level checks (used while classifying for isLoginForm).
 */
export function classify(el: Element, ignoreForm = false): FieldType | null {
  if (isForbidden(el)) return null;
  const input = el as HTMLInputElement;
  if (input.disabled || input.readOnly) return null;
  if (!ignoreForm && input.form && override(input.form) === 'off') return null;
  const o = override(input);
  if (o === 'off') return null;
  if (o && (TYPES as string[]).includes(o)) return o as FieldType;
  if (!ignoreForm && formSkipped(input.form)) return null;
  const type = (input.getAttribute('type') || 'text').toLowerCase();
  if (type === 'email') return 'email';
  if (type === 'tel') return 'phone';
  if (type === 'url') return 'url';
  const ac = (input.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
  const last = ac[ac.length - 1];
  if (last === 'email') return 'email';
  if (last.startsWith('tel')) return /^tel(-national)?$/.test(last) ? 'phone' : null;
  if (last === 'url') return 'url';
  if (/^(name|given-name|family-name|additional-name)$/.test(last)) return 'name';
  if (last === 'username' || last === 'organization' || last.startsWith('address') || last.startsWith('postal')) return null;
  if (type !== 'text' && type !== '') return null; // number, etc.: only with an explicit override
  const d = descriptor(input);
  if (EMAIL_RE.test(d) && !/confirm-?code|subject/.test(d)) return 'email';
  if (PHONE_RE.test(d) && !/fax/.test(d)) return 'phone';
  if (URL_RE.test(d)) return 'url';
  if (NAME_RE.test(d) && !NOT_NAME_RE.test(d)) return 'name';
  return null;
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

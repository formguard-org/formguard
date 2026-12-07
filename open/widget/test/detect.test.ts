// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { classify, formSkipped, phoneCountry } from '../src/detect';

function field(html: string, formAttrs = ''): HTMLInputElement {
  document.body.innerHTML = `<form ${formAttrs}>${html}</form>`;
  return document.querySelector('[data-t]') as HTMLInputElement;
}

beforeEach(() => {
  document.documentElement.lang = '';
});

describe('field classification', () => {
  const cases: [string, string | null][] = [
    ['<input data-t type="email" name="x">', 'email'],
    ['<input data-t name="your-email">', 'email'],
    ['<input data-t name="billing_email">', 'email'],
    ['<input data-t name="field_3" autocomplete="email">', 'email'],
    ['<label for="f">E-mailadres</label><input data-t id="f" name="field_7">', 'email'],
    ['<input data-t name="q" placeholder="Your e-mail">', 'email'],
    ['<input data-t type="tel" name="x">', 'phone'],
    ['<input data-t name="billing_phone">', 'phone'],
    ['<input data-t name="your-tel">', 'phone'],
    ['<input data-t name="telefoonnummer">', 'phone'],
    ['<input data-t name="mobile">', 'phone'],
    ['<input data-t name="hotel">', null],
    ['<input data-t type="url" name="x">', 'url'],
    ['<input data-t name="website">', 'url'],
    ['<input data-t name="your-url">', 'url'],
    ['<input data-t autocomplete="name" name="x">', 'name'],
    ['<input data-t autocomplete="given-name" name="x">', 'name'],
    ['<input data-t name="your-name">', 'name'],
    ['<input data-t name="billing_first_name">', 'name'],
    ['<input data-t name="lastName">', 'name'],
    ['<input data-t name="voornaam">', 'name'],
    ['<input data-t name="username">', null],
    ['<input data-t name="company_name">', null],
    ['<input data-t name="subject">', null],
    ['<input data-t autocomplete="organization" name="name">', null],
    // never touched
    ['<input data-t type="password" name="email">', null],
    ['<input data-t type="hidden" name="email">', null],
    ['<input data-t type="search" name="email">', null],
    ['<input data-t name="cc-number" autocomplete="cc-number">', null],
    ['<input data-t name="card_number">', null],
    ['<input data-t name="cvv">', null],
    ['<input data-t name="iban">', null],
    ['<input data-t name="email" autocomplete="cc-name">', null],
    ['<textarea data-t name="email"></textarea>', null],
    ['<input data-t name="email" disabled>', null],
    ['<input data-t type="number" name="phone">', null],
    // overrides
    ['<input data-t name="contact" data-formguard="email">', 'email'],
    ['<input data-t type="email" name="x" data-formguard="off">', null],
    ['<input data-t type="number" name="x" data-formguard="phone">', 'phone'],
    ['<input data-t type="password" name="x" data-formguard="email">', null],
    ['<textarea data-t name="x" data-formguard="email"></textarea>', null],
  ];
  for (const [html, want] of cases) it(`${html} -> ${want}`, () => expect(classify(field(html))).toBe(want));
});

describe('form-level rules', () => {
  it('skips login forms', () => {
    const el = field('<input data-t type="email" name="email"><input type="password" name="pw">');
    expect(formSkipped(el.form)).toBe(true);
    expect(classify(el)).toBe(null);
  });
  it('checks registration forms (email confirm / password confirm / new-password)', () => {
    expect(classify(field('<input data-t type="email" name="email"><input type="email" name="email_confirm"><input type="password">'))).toBe('email');
    expect(classify(field('<input data-t type="email" name="email"><input type="password"><input type="password">'))).toBe('email');
    expect(classify(field('<input data-t type="email" name="email"><input type="password" autocomplete="new-password">'))).toBe('email');
  });
  it('data-formguard on the form', () => {
    expect(classify(field('<input data-t type="email" name="e">', 'data-formguard="off"'))).toBe(null);
    expect(classify(field('<input data-t type="email" name="e"><input type="password">', 'data-formguard="on"'))).toBe('email');
  });
  it('skips search forms', () => {
    expect(classify(field('<input data-t type="email" name="e">', 'role="search"'))).toBe(null);
  });
  it('form off wins over a field override', () => {
    expect(classify(field('<input data-t name="e" data-formguard="email">', 'data-formguard="off"'))).toBe(null);
  });
  it('an explicit field override wins over the login-form rule', () => {
    expect(classify(field('<input data-t name="e" data-formguard="email"><input type="password">'))).toBe('email');
  });
});

describe('phone default country', () => {
  it('attribute on field or form, then html lang region', () => {
    expect(phoneCountry(field('<input data-t type="tel" data-formguard-country="be">'))).toBe('BE');
    expect(phoneCountry(field('<input data-t type="tel">', 'data-formguard-country="DE"'))).toBe('DE');
    document.documentElement.lang = 'nl-NL';
    expect(phoneCountry(field('<input data-t type="tel">'))).toBe('NL');
    document.documentElement.lang = 'nl';
    expect(phoneCountry(field('<input data-t type="tel">'))).toBe(null);
  });
  it('intl-tel-input instance', () => {
    const el = field('<div class="iti"><input data-t type="tel"></div>');
    (window as unknown as Record<string, unknown>).intlTelInputGlobals = {
      getInstance: (e: Element) => (e === el ? { getSelectedCountryData: () => ({ iso2: 'fr' }) } : null),
    };
    expect(phoneCountry(el)).toBe('FR');
    delete (window as unknown as Record<string, unknown>).intlTelInputGlobals;
  });
});

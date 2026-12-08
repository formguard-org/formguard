// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { classify, formSkipped, phoneCountry, shapedLike } from '../src/detect';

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
    // whole words only (trust review N3): a stem inside another word is not a hint
    ['<input data-t name="position">', null],
    ['<label for="f">Position</label><input data-t id="f" name="field_9">', null],
    ['<input data-t name="job-position">', null],
    ['<input data-t name="job_position">', null],
    ['<input data-t name="acquisition-channel">', null],
    ['<input data-t name="cancellation-reason">', null],
    ['<input data-t name="excellent">', null],
    ['<input data-t name="miscellaneous">', null],
    ['<input data-t name="automobile-make">', null],
    ['<input data-t name="iphone-model">', null],
    ['<input data-t name="headphones">', null],
    ['<input data-t name="voicemail_greeting">', null],
    ['<input data-t name="webinar">', null],
    ['<input data-t name="telescope">', null],
    // compounds and other languages still found
    ['<input data-t name="useremail">', 'email'],
    ['<input data-t name="emailaddress">', 'email'],
    ['<input data-t name="email2">', 'email'],
    ['<label for="f">E-Mail-Adresse</label><input data-t id="f" name="field_8">', 'email'],
    ['<label for="f">Correo electrónico</label><input data-t id="f" name="x1">', 'email'],
    ['<label for="f">E-post</label><input data-t id="f" name="x1">', 'email'],
    ['<input data-t name="phoneNumber">', 'phone'],
    ['<input data-t name="phonenumber">', 'phone'],
    ['<input data-t name="homephone">', 'phone'],
    ['<input data-t name="mobilephone">', 'phone'],
    ['<input data-t name="cellphone">', 'phone'],
    ['<input data-t name="telnr">', 'phone'],
    ['<input data-t name="handynummer">', 'phone'],
    ['<input data-t name="Mobilnummer">', 'phone'],
    ['<label for="f">Teléfono</label><input data-t id="f" name="x1">', 'phone'],
    ['<label for="f">Téléphone portable</label><input data-t id="f" name="x1">', 'phone'],
    ['<label for="f">Telefon</label><input data-t id="f" name="x1">', 'phone'],
    ['<input data-t name="fax">', null],
    ['<input data-t name="companywebsite">', 'url'],
    ['<input data-t name="web-address">', 'url'],
    ['<input data-t name="sitio-web">', 'url'],
    ['<label for="f">Webadres</label><input data-t id="f" name="x1">', 'url'],
    ['<input data-t name="homepage">', 'url'],
    ['<input data-t type="url" name="x">', 'url'],
    ['<input data-t name="website">', 'url'],
    ['<input data-t name="your-url">', 'url'],
    // personal names are not detected (open/spec/README.md §7)
    ['<input data-t autocomplete="name" name="x">', null],
    ['<input data-t autocomplete="given-name" name="x">', null],
    ['<input data-t name="your-name">', null],
    ['<input data-t name="billing_first_name">', null],
    ['<input data-t name="lastName">', null],
    ['<input data-t name="voornaam">', null],
    ['<input data-t name="username">', null],
    ['<input data-t name="subject">', null],
    ['<input data-t name="x" data-formguard="name">', null],
    // company / organisation fields are not detected either (the API does not verify them)
    ['<input data-t name="company_name">', null],
    ['<input data-t autocomplete="organization" name="x">', null],
    ['<input data-t name="company_email">', 'email'],
    ['<input data-t name="company_website">', 'url'],
    ['<input data-t name="x" data-formguard="company">', null],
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

describe('free text in a field typed only by its label/name (review M4)', () => {
  it('phone: only digits, spaces and + ( ) - . / with 6–20 digits', () => {
    for (const ok of ['+31 20 123 4567', '(201) 555-0123', '020/1234567', '06.12.34.56.78', '123456']) expect(shapedLike('phone', ok), ok).toBe(true);
    for (const bad of ['iPhone 15', 'Sales Manager', 'Samsung Galaxy S24', '12345', '1'.repeat(21), '+31 20 123 4567 ext 5', '０６１２３４５６７８']) {
      expect(shapedLike('phone', bad), bad).toBe(false);
    }
  });
  it('URL: a plausible host, no whitespace, at most 2048 characters, no @ (review 4 R6)', () => {
    const ok = ['example.org', 'https://www.example.org/about', 'shop.example/x?y=1', 'Example.com', 'WWW.EXAMPLE.COM', 'http://example.org:8080/a#b',
      'my-shop.co.uk', 'bücher.de', 'https://xn--bcher-kva.de/', 'пример.рф', 'example.org?x=1'];
    for (const v of ok) expect(shapedLike('url', v), v).toBe(true);
    for (const bad of ['Web designer', 'Sales Manager', 'localhost', 'jan@example.org', 'https://user@example.org', 'a.' + 'b'.repeat(2047),
      'Mr.Smith', 'St.Louis', '3.5', 'v1.2', '1.2.3.4', 'example.', '.example.org', '-a.example', 'a-.example', 'ftp://example.org', 'example.org/a b',
      'example.c', 'e.g.', 'http://']) {
      expect(shapedLike('url', bad), bad).toBe(false);
    }
  });
});

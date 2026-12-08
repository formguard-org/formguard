// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { classify, cut, formCountry, formSkipped, pageHints, phoneCountry, shapedLike } from '../src/detect';
import { callingCode, siteHints } from '../src/lazy/hints';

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
    // payment words are whole tokens (survey problem 6): a Shopify id with "…7MJ7cc--…" is no card field
    ['<input data-t type="email" name="contact[email]" id="ContactForm-contatti_check_7MJ7cc--contactemail">', 'email'],
    ['<input data-t type="email" name="email" id="accent-email">', 'email'],
    ['<input data-t name="cc_email">', null],
    ['<input data-t name="pin_code">', null],
    // type="tel" is not trusted blindly (survey problem 1): quantities, dates, ages, postcodes, short fields
    ['<input data-t type="tel" name="quantity">', null],
    ['<input data-t type="tel" name="qty">', null],
    ['<label for="f">Aantal</label><input data-t type="tel" id="f" name="field_2">', null],
    ['<input data-t type="tel" name="amount">', null],
    ['<input data-t type="tel" name="age">', null],
    ['<input data-t type="tel" name="birth_year">', null],
    ['<input data-t type="tel" name="dob_dd">', null],
    ['<input data-t type="tel" name="billing_postcode">', null],
    ['<input data-t type="tel" name="zip">', null],
    ['<input data-t type="tel" name="plz">', null],
    ['<input data-t type="tel" name="cap">', null],
    ['<input data-t type="tel" name="otp">', null],
    ['<input data-t type="tel" name="fax">', null],
    ['<input data-t type="tel" name="x" maxlength="5">', null],
    ['<input data-t type="tel" name="phone" maxlength="4">', null],
    ['<input data-t type="tel" name="x" maxlength="15">', 'phone'],
    ['<input data-t type="tel" name="phone_date_hint">', 'phone'], // a phone word wins over a not-phone word
    // review L4: whole words, case-insensitive, no wildcards — a narrower list
    ['<label for="f">Quantité</label><input data-t type="tel" id="f" name="x1">', null],
    ['<label for="f">Âge</label><input data-t type="tel" id="f" name="x1">', null],
    ['<label for="f">Geburtsdatum</label><input data-t type="tel" id="f" name="x1">', null],
    ['<input data-t type="tel" name="QTY">', null],
    ['<input data-t type="tel" name="contact_data">', 'phone'], // "data" is no longer a date word
    ['<input data-t type="tel" name="birthplace">', 'phone'], // no wildcard after "birth"
    ['<input data-t type="tel" name="media">', 'phone'], // "d.a" wildcard gone
    ['<input data-t type="tel" name="page">', 'phone'], // ".ge" wildcard gone
    ['<label for="f">Telefoon</label><input data-t type="tel" id="f" name="postcode-phone">', 'phone'],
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

describe('reasons and the shape check (survey problem 1)', () => {
  it('every auto-detected phone field is shape-checked before it is sent; data-formguard is not', async () => {
    const { explain } = await import('../src/detect');
    expect(explain(field('<input data-t type="tel" name="x">'))).toEqual(['phone', 'type=tel']);
    expect(explain(field('<input data-t type="tel" name="quantity">'))).toEqual([null, 'type=tel, not phone']);
    expect(explain(field('<input data-t type="tel" name="x" maxlength="3">'))).toEqual([null, 'maxlength < 6']);
    expect(shapedLike('phone', '3')).toBe(false);
    expect(shapedLike('phone', '12-04-1980')).toBe(true); // the shape alone passes a date: its label (NOT_PHONE) is what rules it out
    expect(shapedLike('phone', '06 12345678')).toBe(true);
  });
});

describe('type=tel and the label table (review L4)', () => {
  it('a tel field whose label is a phone word only in the label table is a phone field once the table is loaded', async () => {
    const { explain, setLabels, wantsLabels } = await import('../src/detect');
    const { match } = await import('../src/lazy/labels');
    const html = '<label for="f">Телефон (code)</label><input data-t type="tel" id="f" name="x1">';
    setLabels(null);
    expect(explain(field(html))).toEqual([null, 'type=tel, not phone']);
    expect(wantsLabels(field(html))).toBe(true); // asks for the table (non-ASCII label)
    setLabels(match);
    try {
      expect(explain(field(html))).toEqual(['phone', 'type=tel']);
      // a real not-phone label stays skipped
      expect(classify(field('<label for="f">Menge</label><input data-t type="tel" id="f" name="x1">'))).toBe(null);
    } finally {
      setLabels(null);
    }
  });
});

describe('phone shape: digits of any script (review M3)', () => {
  it('Arabic-Indic, Persian and full-width digits count as digits', () => {
    for (const v of ['\u0660\u0666\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668', '\u06f0\u06f6\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7\u06f8', '\uff10\uff16 \uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18', '+\u0663\u0661 \u0666 \u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668']) {
      expect(shapedLike('phone', v), v).toBe(true);
    }
    expect(shapedLike('phone', '\u0661\u0662\u0663')).toBe(false); // 3 digits
    expect(shapedLike('phone', 'n/a')).toBe(false);
  });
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
  it('attribute on field or form; the page language is a hint, not the field country', () => {
    expect(phoneCountry(field('<input data-t type="tel" data-formguard-country="be">'))).toBe('BE');
    expect(phoneCountry(field('<input data-t type="tel">', 'data-formguard-country="DE"'))).toBe('DE');
    document.documentElement.lang = 'en-US'; // every default English WordPress: weak evidence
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

describe('country field in the same form (review M1: only a select or an autocomplete=country input)', () => {
  beforeEach(() => {
    // happy-dom has no layout: everything without display:none counts as visible
    (HTMLElement.prototype as unknown as { checkVisibility: () => boolean }).checkVisibility = function (this: HTMLElement) {
      return !this.closest('[style*="display: none"],[style*="display:none"]');
    };
  });
  it('a select by autocomplete or name/id; a text input only by autocomplete=country / country-name', () => {
    expect(formCountry(field('<select autocomplete="country"><option value="NL" selected>Nederland</option></select><input data-t type="tel">'))).toBe('NL');
    expect(formCountry(field('<select name="billing_country"><option value="DE" selected>Deutschland</option></select><input data-t type="tel">'))).toBe('DE');
    expect(formCountry(field('<select name="land"><option value="+31" selected>Nederland (+31)</option></select><input data-t type="tel">'))).toBe('+31');
    expect(formCountry(field('<input autocomplete="shipping country-name" value="België"><input data-t type="tel">'))).toBe('België');
    expect(formCountry(field('<input autocomplete="country" value="NL"><input data-t type="tel">'))).toBe('NL');
  });
  it('a select value that is not two letters or +NN: the selected option\'s text', () => {
    expect(formCountry(field('<select name="country"><option value="528" selected>Netherlands</option></select><input data-t type="tel">'))).toBe('Netherlands');
    expect(formCountry(field('<select name="pays"><option value="nld" selected>Pays-Bas</option></select><input data-t type="tel">'))).toBe('Pays-Bas');
    expect(formCountry(field('<select name="country"><option value="ci" selected>x</option></select><input data-t type="tel">'))).toBe('ci');
    expect(formCountry(field('<select name="country"><option value="384" selected>Côte d’Ivoire</option></select><input data-t type="tel">'))).toBe('Côte d’Ivoire');
    // text with digits / + is not a country shape: nothing sent
    expect(formCountry(field('<select name="country"><option value="31" selected>Netherlands (+31)</option></select><input data-t type="tel">'))).toBe('');
  });
  it('never a free-text input matched by name, a hidden field, or an invisible one', () => {
    expect(formCountry(field('<input name="land" value="Nederland"><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<input name="pays" value="France"><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<input type="text" name="shipping_country" value="BE"><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<input type="hidden" autocomplete="country" value="NL"><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<input type="hidden" name="billing_country" value="NL"><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<select name="country" style="display:none"><option value="NL" selected>NL</option></select><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<div hidden><input autocomplete="country" value="NL"></div><input data-t type="tel">'))).toBe('');
  });
  it('privacy: a value with "@" or other non-country characters is never returned', () => {
    for (const v of ['jan@example.com', '@', 'NL@', 'Nether1ands', '<b>', '31', 'a_b', 'x;y'])
      expect(formCountry(field(`<input autocomplete="country" value="${v}"><input data-t type="tel">`)), v).toBe('');
    expect(formCountry(field('<select name="country"><option value="x" selected>jan@example.com</option></select><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<select name="country"><option value="jan@x.nl" selected>Netherlands</option></select><input data-t type="tel">'))).toBe('Netherlands');
  });
  it('prefers the field with the phone field\'s billing/shipping prefix', () => {
    const html = '<select name="shipping_country"><option value="DE" selected></option></select><select name="billing_country"><option value="NL" selected></option></select><input data-t name="billing_phone">';
    expect(formCountry(field(html))).toBe('NL');
  });
  it('nothing for unrelated fields, empty values, no form; long values cut by code point', () => {
    expect(formCountry(field('<select name="island"><option value="NL" selected></option></select><select name="landline"><option value="NL" selected></option></select><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<select name="country"><option value="" selected>Choose</option></select><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<input type="checkbox" autocomplete="country" value="NL"><input data-t type="tel">'))).toBe('');
    expect(formCountry(field('<input autocomplete="country" value="' + 'x'.repeat(100) + '"><input data-t type="tel">'))).toHaveLength(64);
    document.body.innerHTML = '<select name="country"><option value="NL" selected></option></select><input data-t type="tel">';
    expect(formCountry(document.querySelector('[data-t]') as HTMLInputElement)).toBe('');
  });
});

describe('cut (review L6)', () => {
  it('cuts by code point, never half a surrogate pair', () => {
    const v = cut('𠀀'.repeat(40), 35);
    expect(Array.from(v)).toHaveLength(35);
    expect(v).toBe('𠀀'.repeat(35));
    expect(cut('abc', 2)).toBe('ab');
  });
});

describe('page hints', () => {
  it('html lang, og:locale and content-language, cut; empty ones left out', () => {
    document.head.innerHTML = '<meta property="og:locale" content="nl_NL"><meta http-equiv="Content-Language" content="nl-NL, en">';
    document.documentElement.lang = 'nl';
    expect(pageHints()).toEqual({ lang: 'nl', og_locale: 'nl_NL', content_language: 'nl-NL, en' });
    document.head.innerHTML = '';
    document.documentElement.lang = 'x'.repeat(100);
    expect(pageHints()).toEqual({ lang: 'x'.repeat(35) });
    document.documentElement.lang = '😀'.repeat(40);              // code points, not UTF-16 units
    expect(pageHints()).toEqual({ lang: '😀'.repeat(35) });
    document.documentElement.lang = '';
    expect(pageHints()).toEqual({});
  });

  it('hreflang: only the alternate link that points at this page (not x-default, not other pages)', () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://shop.example/nl/contact');
    const here = location.origin + location.pathname;
    document.head.innerHTML = `<link rel="alternate" hreflang="fr-BE" href="${location.origin}/fr/">
      <link rel="alternate" hreflang="x-default" href="${here}">
      <link rel="alternate" hreflang="nl-BE" href="${here}/">`;
    expect(pageHints()).toEqual({ hreflang: 'nl-BE' });
    document.head.innerHTML = `<link rel="alternate" hreflang="fr-BE" href="${location.origin}/fr/">`;
    expect(pageHints()).toEqual({});
    document.head.innerHTML = '';
  });

  it("form_lang: the form's nearest [lang] ancestor, never <html> itself", () => {
    document.documentElement.lang = 'en';
    document.body.innerHTML = '<div lang="de-CH"><form id="a"><input type="tel"></form></div><form id="b"></form>';
    expect(pageHints(document.getElementById('a'))).toEqual({ lang: 'en', form_lang: 'de-CH' });
    expect(pageHints(document.getElementById('b'))).toEqual({ lang: 'en' });
    expect(pageHints(null)).toEqual({ lang: 'en' });
  });

  it("the site's own phone: only the calling code, only for a form with a phone field", () => {
    document.body.innerHTML = '<p>Call <a href="tel:+32 2 555 12 34">02 555 12 34</a></p><form id="f"></form>';
    const f = document.getElementById('f');
    expect(pageHints(f)).toEqual({});
    expect(pageHints(f, siteHints())).toEqual({ phone_cc: '+32' });
    expect(JSON.stringify(pageHints(f, siteHints()))).not.toContain('555');
  });

  it('schema.org addressCountry and telephone of the organisation, never of a Person', () => {
    const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
    document.body.innerHTML = ld({ '@type': 'Person', telephone: '+44 20 7946 0018', address: { addressCountry: 'GB' } })
      + ld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'LocalBusiness', telephone: '+41 44 668 18 00', address: { '@type': 'PostalAddress', addressCountry: 'CH' } }] })
      + '<a href="tel:+32 2 555 12 34">x</a><form id="f"></form>';
    expect(pageHints(document.getElementById('f'), siteHints())).toEqual({ phone_cc: '+41', address_country: 'CH' });
    document.body.innerHTML = ld({ '@type': 'Organization', address: { addressCountry: { '@type': 'Country', name: 'Belgium' } } }) + '<script type="application/ld+json">{not json</script><form id="f"></form>';
    expect(pageHints(document.getElementById('f'), siteHints())).toEqual({ address_country: 'Belgium' });
    // a value not shaped like a country (an address, digits) is never sent
    document.body.innerHTML = ld({ '@type': 'Organization', address: { addressCountry: 'jan@example.com' } }) + '<form id="f"></form>';
    expect(pageHints(document.getElementById('f'), siteHints())).toEqual({});
  });

  it('privacy: values typed into fields, hidden fields and tel: links without + are never read', () => {
    document.body.innerHTML = `<form id="f" lang="">
        <input type="tel" value="+44 7911 123456"><input type="hidden" name="country" value="DE">
        <input type="hidden" name="phone" value="+49 30 1234567"><textarea>+33 6 12 34 56 78</textarea>
        <a href="tel:0612345678">06</a></form>`;
    expect(pageHints(document.getElementById('f'), siteHints())).toEqual({});
  });

  it('callingCode: prefix-free E.164 codes (all of libphonenumber 9.0.45\'s), else empty', () => {
    // every calling code libphonenumber 9.0.45 knows (phonenumbers.COUNTRY_CODE_TO_REGION_CODE)
    const all = '1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98 211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 247 248 249 250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 380 381 382 383 385 386 387 389 420 421 423 500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 800 808 850 852 853 855 856 870 878 880 881 882 883 886 888 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 979 992 993 994 995 996 998';
    for (const c of all.split(' ')) expect(callingCode('+' + c + '1234567'), c).toBe('+' + c);
    expect(callingCode('+1 (212) 736-5000')).toBe('+1');
    for (const bad of ['0612345678', '+32', '+32 a 123456', '', 'tel:+32 2 555 12 34']) expect(callingCode(bad), bad).toBe('');
  });
});

describe('free text in a field typed only by its label/name (review M4)', () => {
  it('phone: only digits, spaces and + ( ) - . / with 6–20 digits', () => {
    // full-width digits are digits since review M3 (\\p{Nd}); the API normalises them
    for (const ok of ['+31 20 123 4567', '(201) 555-0123', '020/1234567', '06.12.34.56.78', '123456', '０６１２３４５６７８']) expect(shapedLike('phone', ok), ok).toBe(true);
    for (const bad of ['iPhone 15', 'Sales Manager', 'Samsung Galaxy S24', '12345', '1'.repeat(21), '+31 20 123 4567 ext 5', '０６１２３']) {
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

// @vitest-environment happy-dom
// Behaviour of the running widget: privacy rule, token handling, fail-open, blocking.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { init, emailHash, TOKEN_NAME, type FormGuard } from '../src/index';
import { classify } from '../src/detect';
import { configFromUrl } from '../src/config';

const EMAIL = 'Jan.Jansen+shop@Example.com';
const SECRET_TEXT = 'my private message 0612345678 jan.jansen@example.com';
const PASSWORD = 'hunter2-Secret!';
const CARD = '4111 1111 1111 1111';
const NAME = 'Jan Jansen';

interface Call { url: string; body: string; headers: string }
let calls: Call[] = [];
let fg: FormGuard | null = null;

type Responder = (body: Record<string, unknown>) => Promise<Response>;
function mockFetch(responder: Responder) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: String(init.body), headers: JSON.stringify(init.headers || {}) });
    return responder(JSON.parse(String(init.body)));
  });
}
const okResponder: Responder = async (body) => {
  const fields = body.fields as { name: string; type: string }[];
  return new Response(JSON.stringify({
    results: fields.map((f) => ({ name: f.name, type: f.type, status: 'valid', reasons: [], suggestion: null, details: {} })),
    token: 'tok-' + calls.length,
    expires_in: 1800,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
/** API answer for every field: `status` with `reasons` (and a typo suggestion) for emails, valid otherwise. */
const answer = (status: string, reasons: string[], suggestion: string | null = null): Responder => async (body) => {
  const fields = body.fields as { name: string; type: string }[];
  return new Response(JSON.stringify({
    results: fields.map((f) => f.type === 'email'
      ? { name: f.name, type: f.type, status, reasons, suggestion }
      : { name: f.name, type: f.type, status: 'valid', reasons: [], suggestion: null }),
    token: 'tok-' + calls.length,
    expires_in: 1800,
  }), { status: 200 });
};

function setup(extraForm = '') {
  document.body.innerHTML = `
    <form id="f" action="/send" method="post">
      <input type="email" name="your-email" id="email">
      <input type="tel" name="your-tel" id="tel" data-formguard-country="NL">
      <input name="website" id="url">
      <input name="your-name" id="name" autocomplete="name">
      <input name="company" id="company">
      <textarea name="your-message" id="msg"></textarea>
      <input type="password" name="pw" id="pw" autocomplete="new-password">
      <input name="card_number" id="card">
      <input type="hidden" name="secret" value="${SECRET_TEXT}">
      ${extraForm}
      <button type="submit" id="go">Send</button>
    </form>`;
  return document.getElementById('f') as HTMLFormElement;
}

function set(id: string, value: string) {
  const el = document.getElementById(id) as HTMLInputElement;
  el.focus();
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  el.blur();
}

/** Submit and report whether the submit reached the page's own handler (i.e. was not blocked). */
async function submit(form: HTMLFormElement, waitMs = 0): Promise<boolean> {
  let passed = false;
  const h = (e: Event) => {
    passed = true;
    e.preventDefault(); // no navigation in tests
  };
  form.addEventListener('submit', h);
  form.requestSubmit();
  await new Promise((r) => setTimeout(r, waitMs));
  form.removeEventListener('submit', h);
  return passed;
}

const settle = (ms = 50) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  calls = [];
  // happy-dom has no layout: treat everything without display:none as visible.
  (HTMLElement.prototype as unknown as { checkVisibility: () => boolean }).checkVisibility = function (this: HTMLElement) {
    return !this.closest('[style*="display: none"],[style*="display:none"]');
  };
});
afterEach(() => {
  delete (navigator as unknown as { sendBeacon?: unknown }).sendBeacon;
  fg?.destroy();
  fg = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('privacy rule', () => {
  it('never sends the full email, the textarea, password, card, hidden or name values', async () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(
      'https://shop.example/contact?email=jan.jansen%40example.com&ref=' + encodeURIComponent(EMAIL) + '#x',
    );
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    await settle();
    set('email', EMAIL);
    set('tel', '06 12345678');
    set('url', 'example.org/about');
    set('name', NAME);
    set('company', 'Acme B.V.');
    (document.getElementById('msg') as HTMLTextAreaElement).value = SECRET_TEXT;
    (document.getElementById('pw') as HTMLInputElement).value = PASSWORD;
    (document.getElementById('card') as HTMLInputElement).value = CARD;
    await fg.check(form);
    expect(await submit(form, 50)).toBe(true);
    expect(calls.length).toBeGreaterThan(0);

    const everything = calls.map((c) => c.url + '\n' + c.headers + '\n' + c.body).join('\n').toLowerCase();
    for (const forbidden of [EMAIL, 'jan.jansen', 'jansen+shop', 'jan.jansen%40', SECRET_TEXT, 'private message', PASSWORD, '4111', NAME, 'Acme']) {
      expect(everything).not.toContain(forbidden.toLowerCase());
    }
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.page).toBe('https://shop.example/contact');
    const emailField = body.fields.find((f: { type: string }) => f.type === 'email');
    expect(Object.keys(emailField).sort()).toEqual(['domain', 'hash', 'name', 'type']);
    expect(emailField.domain).toBe('example.com');
    expect(emailField.hash).toBe(await emailHash(EMAIL));
    expect(body.fields.map((f: { type: string }) => f.type).sort()).toEqual(['email', 'phone', 'url']); // no name, no company
    expect(body.fields.find((f: { type: string }) => f.type === 'url')).toEqual({ name: 'website', type: 'url', value: 'example.org/about' });
    expect(body.fields.find((f: { type: string }) => f.type === 'phone')).toMatchObject({ value: '06 12345678', country: 'NL' });
  });

  it('no local checks: an address without a domain is not sent; anything with a domain goes as domain + hash', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', 'jan.jansen@');
    set('url', 'not-a-url.example/x');
    await fg.check(form);
    let body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields).toEqual([{ name: 'website', type: 'url', value: 'not-a-url.example/x' }]); // the API judges it
    set('email', 'jan.jansen@@example');
    await fg.check(form);
    body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields.find((f: { type: string }) => f.type === 'email')).toMatchObject({ domain: 'example', hash: await emailHash('jan.jansen@@example') });
    expect(calls.map((c) => c.body).join('\n')).not.toContain('jan.jansen');
  });
});

/** Anything that looks like an email address (also URL userinfo such as user@host). */
const EMAIL_LIKE = /[^\s"'{}\[\],:]+@[^\s"'{}\[\],]+/;

describe('no email address in phone or URL fields (v2 §6)', () => {
  const BAD: [string, string][] = [
    ['tel', 'jan.jansen@example.com'],
    ['tel', '+31 6 1234 5678 @home'],
    ['url', 'jan.jansen@example.com'],
    ['url', 'mailto:jan.jansen@example.com'],
    ['url', 'https://jan:pw@example.org/'],
    ['url', 'ftp://jan.jansen@example.org'],
  ];
  for (const [id, value] of BAD) {
    it(`a ${id === 'tel' ? 'phone' : 'URL'} value "${value}" is not sent, and fails the local syntax check (§2.1): message + block`, async () => {
      mockFetch(okResponder);
      const form = setup();
      fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
      const blocked = vi.fn();
      form.addEventListener('formguard:block', blocked);
      set(id, value);
      await fg.check(form);
      expect(await submit(form, 400)).toBe(false);
      expect(blocked).toHaveBeenCalledTimes(1);
      const v = blocked.mock.calls[0][0].detail.fields[0].verdict;
      expect(v).toMatchObject({ status: 'invalid', source: 'local', blocking: true });
      expect(v.reasons[0]).toBe(value.startsWith('mailto:') || value.startsWith('ftp:') ? 'unsupported_scheme' : 'syntax');
      expect(form.querySelector('.fg-msg')?.textContent || '').not.toBe('');
      expect(document.getElementById(id)!.getAttribute('aria-invalid')).toBe('true');
      const all = calls.map((c) => c.body).join('\n');
      expect(all).not.toContain('@');
      expect(all).not.toContain('jan');
    });
  }

  it('a URL with an @ only in its path or query passes §2.1: not sent, no message, no block', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    set('url', 'https://www.youtube.com/@jansen');
    await fg.check(form);
    expect(await submit(form, 400)).toBe(true);
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
    expect(calls.map((c) => c.body).join('\n')).not.toContain('@');
  });

  it('a page path holding an address is not sent (page = origin + "/")', async () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://shop.example/u/jan.jansen%40example.com/edit');
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', EMAIL);
    await fg.check(form);
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.page).toBe('https://shop.example/');
    for (const c of calls) expect(c.body.toLowerCase()).not.toContain('jan.jansen');
  });

  it('the same field is sent again once the @ is gone; no request body ever holds an email address', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', EMAIL);
    set('tel', 'jan@example.com');
    set('url', 'mailto:jan@example.com');
    await fg.check(form);
    set('tel', '06 12345678');
    set('url', 'example.org');
    await fg.check(form);
    expect(await submit(form, 100)).toBe(true);
    const types = calls.map((c) => JSON.parse(c.body).fields.map((f: { type: string }) => f.type).sort().join(','));
    expect(types[0]).toBe('email');
    expect(types[types.length - 1]).toBe('email,phone,url');
    for (const c of calls) expect(c.body).not.toMatch(EMAIL_LIKE);
  });
});

describe('not hashable', () => {
  it('an ASCII domain IDNA refuses (ab--cd) fails §2.1 too: not sent, blocks with the syntax message', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    set('email', 'jan@ab--cd.example');
    set('url', 'example.org');
    expect(await submit(form, 400)).toBe(false);
    expect(document.getElementById('email')!.getAttribute('aria-invalid')).toBe('true');
    const all = calls.map((c) => c.body).join('\n');
    expect(all).not.toContain('ab--cd');
    expect(all).not.toContain('"email"');
  });

  it('an IDN address that passes §2.1 but the browser IDNA subset cannot convert is not sent and does not block', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    // xn-- label of the right shape that does not decode: §2.1 shape passes, IDNA fails (§2).
    set('email', 'jan@xn--a.example');
    set('url', 'example.org');
    expect(await submit(form, 400)).toBe(true);
    expect(document.getElementById('email')!.getAttribute('aria-invalid')).toBe(null);
    expect(calls.map((c) => c.body).join('\n')).not.toContain('"email"');
  });
});

describe('token', () => {
  it('stores the token in a hidden input and clears it when a value changes', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    await settle();
    const tok = () => (form.querySelector(`input[name="${TOKEN_NAME}"]`) as HTMLInputElement).value;
    set('email', 'jan@example.com');
    await fg.check(form);
    expect(tok()).toMatch(/^tok-/);
    const first = tok();
    // Change the value: the old token no longer describes the form and is removed at once.
    const el = document.getElementById('email') as HTMLInputElement;
    el.value = 'piet@example.com';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(tok()).toBe('');
    // Submit re-checks before letting the submit through, with a fresh token.
    expect(await submit(form, 200)).toBe(true);
    expect(tok()).toMatch(/^tok-/);
    expect(tok()).not.toBe(first);
    const lastBody = JSON.parse(calls[calls.length - 1].body);
    expect(lastBody.fields[0].hash).toBe(await emailHash('piet@example.com'));
  });

  it('batches several fields into one request', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@example.com');
    set('tel', '+31 6 12345678');
    set('url', 'example.org');
    await settle(400); // debounce
    expect(calls.length).toBe(1);
    expect(JSON.parse(calls[0].body).fields).toHaveLength(3);
    expect(await submit(form, 50)).toBe(true);
    expect(calls.length).toBe(1); // token still current: no second request
  });
});

describe('token entry types (spec §6: the verifier binds `t` to the field type)', () => {
  it('a field is only ever sent with the type it is classified as now, also after a re-mapping', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@example.com');
    set('url', 'example.org');
    await fg.check(form);
    expect(JSON.parse(calls[0].body).fields.map((f: { type: string }) => f.type).sort()).toEqual(['email', 'url']);
    // The site re-maps the field while the visitor is in it; another field triggers a request.
    const url = document.getElementById('url') as HTMLInputElement;
    url.setAttribute('data-formguard', 'phone');
    url.focus();
    const email = document.getElementById('email') as HTMLInputElement;
    email.value = 'piet@example.com';
    email.dispatchEvent(new Event('input', { bubbles: true }));
    email.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await settle(400);
    await fg.check(form);
    const byName: Record<string, string> = {
      'your-email': classify(email) as string, website: classify(url) as string,
    };
    expect(calls.length).toBeGreaterThan(1);
    for (const c of calls) {
      for (const f of JSON.parse(c.body).fields as { name: string; type: string }[]) {
        if (c === calls[0]) continue;
        expect(f.type).toBe(byName[f.name]);
      }
    }
    expect(JSON.parse(calls[calls.length - 1].body).fields.find((f: { name: string }) => f.name === 'website').type).toBe('phone');
  });
});

describe('fail open', () => {
  it('API down: no verdicts, no token, the form submits', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down');
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', 'jan@example.com');
    expect(await submit(form, 500)).toBe(true);
    expect((form.querySelector(`input[name="${TOKEN_NAME}"]`) as HTMLInputElement).value).toBe('');
  });

  it('API down, then back: the next submit retries the API and carries a token (fail-closed "submit again")', async () => {
    let up = false;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: String(init.body), headers: '' });
      if (!up) throw new TypeError('network down');
      return okResponder(JSON.parse(String(init.body)));
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', 'jan@example.com');
    expect(await submit(form, 500)).toBe(true);
    const tok = () => (form.querySelector(`input[name="${TOKEN_NAME}"]`) as HTMLInputElement).value;
    expect(tok()).toBe('');
    const n = calls.length;
    up = true;
    let submittedToken = '';
    form.addEventListener('submit', () => { submittedToken = tok(); }, { once: true });
    expect(await submit(form, 500)).toBe(true);
    expect(calls.length).toBe(n + 1);
    expect(submittedToken).toMatch(/^tok-/);
  });

  it('API hangs: submit is held at most the timeout, then proceeds', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', 'jan@example.com');
    const t0 = Date.now();
    expect(await submit(form, 900)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('API down: only the local syntax check (§2.1 fallback) blocks; everything else fails open', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down');
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    const blocked = vi.fn();
    form.addEventListener('formguard:block', blocked);
    // well-formed values: no API, no verdict, the form submits
    set('email', 'jan@example.nl');
    set('tel', '06 12345678');
    set('url', 'example.org');
    expect(await submit(form, 500)).toBe(true);
    expect(blocked).not.toHaveBeenCalled();
    // malformed ones block, with or without the API
    set('email', 'jan@example');
    set('url', 'javascript:alert(1)');
    expect(await submit(form, 500)).toBe(false);
    const reasons = blocked.mock.calls[0][0].detail.fields.map((f: { verdict: { reasons: string[]; source: string } }) => f.verdict.source + ':' + f.verdict.reasons[0]);
    expect(reasons).toEqual(['local:syntax', 'local:unsupported_scheme']);
    expect(document.getElementById('email')!.getAttribute('aria-invalid')).toBe('true');
  });

  it('API down: the phone digit bounds apply as the fallback only; with an API answer they do not', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down');
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    const blocked = vi.fn();
    form.addEventListener('formguard:block', blocked);
    set('tel', '06 1234 5678 9012 3456 78'); // 18 digits
    expect(await submit(form, 500)).toBe(false);
    expect(blocked.mock.calls[0][0].detail.fields[0].verdict.reasons).toEqual(['too_long']);
    fg.destroy();
    mockFetch(okResponder); // the API is back and calls it valid
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    set('tel', '06 1234 5678 9012 3456 7');
    expect(await submit(form, 500)).toBe(true);
  });

  it('API answers "invalid": blocks with an accessible message', async () => {
    mockFetch(answer('invalid', ['syntax']));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en' });
    set('email', 'jan@example');
    expect(await submit(form, 300)).toBe(false);
    const el = document.getElementById('email') as HTMLInputElement;
    expect(el.getAttribute('aria-invalid')).toBe('true');
    const msg = document.getElementById(el.getAttribute('aria-describedby') as string);
    expect(msg?.textContent).toBe('Please enter an email address like name@example.com.');
    // one shared live region per form announces it (CF7 and others rewrite per-field attributes)
    const region = form.querySelector('.fg-sr[aria-live="polite"]');
    expect(region).not.toBe(null);
    await vi.waitFor(() => expect(region!.textContent).toBe('Please enter an email address like name@example.com.'));
    // a plugin that strips the link between field and message: shown again on the next frame
    el.removeAttribute('aria-describedby');
    el.removeAttribute('aria-invalid');
    await vi.waitFor(() => expect(el.getAttribute('aria-invalid')).toBe('true'));
    expect(el.getAttribute('aria-describedby')).toBe(msg!.id);
  });
});

describe('blocking and messages', () => {
  it('API "invalid" (no_mx) blocks with a translated message and no reason code', async () => {
    document.documentElement.lang = 'nl';
    mockFetch(async () => new Response(JSON.stringify({
      results: [{ name: 'your-email', type: 'email', status: 'invalid', reasons: ['no_mx'], suggestion: null }],
      token: 't', expires_in: 1800,
    }), { status: 200 }));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@nomx.example');
    expect(await submit(form, 200)).toBe(false);
    const el = document.getElementById('email') as HTMLInputElement;
    const textOf = () => document.getElementById(el.getAttribute('aria-describedby') as string)?.textContent || '';
    // Dutch comes from a lazy chunk; a message shown before it arrived is repainted.
    await vi.waitFor(() => expect(textOf()).toBe('Op dit adres kan geen e-mail aankomen. Controleer het deel na de @.'));
    const text = textOf();
    expect(text).not.toContain('no_mx');
    document.documentElement.lang = '';
  });

  it('typo suggestion (from the API): one click fixes the field', async () => {
    mockFetch(async (body) => {
      const f = (body.fields as { name: string; type: string; domain?: string }[]);
      return new Response(JSON.stringify({
        results: f.map((x) => x.domain === 'gmial.com'
          ? { name: x.name, type: x.type, status: 'risky', reasons: ['typo_suspected'], suggestion: 'gmail.com' }
          : { name: x.name, type: x.type, status: 'valid', reasons: [], suggestion: null }),
        token: 't', expires_in: 1800,
      }), { status: 200 });
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@gmial.com');
    await fg.check(form);
    await settle();
    const btn = form.querySelector('.fg-msg button') as HTMLButtonElement;
    expect(btn.textContent).toBe('jan@gmail.com');
    btn.click();
    expect((document.getElementById('email') as HTMLInputElement).value).toBe('jan@gmail.com');
    await settle();
    expect(form.querySelector('.fg-msg button')).toBe(null);
  });

  it('API says disposable + typo (gmial.com): still blocks, and the message is the one-click fix', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      results: [{ name: 'your-email', type: 'email', status: 'invalid', reasons: ['disposable', 'typo_suspected'], suggestion: 'gmail.com' }],
      token: 't', expires_in: 1800,
    }), { status: 200 }));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@gmial.com');
    expect(await submit(form, 400)).toBe(false);
    const btn = form.querySelector('.fg-msg button') as HTMLButtonElement;
    expect(btn && btn.textContent).toBe('jan@gmail.com');
    expect(form.querySelector('.fg-msg')?.getAttribute('data-fg-level')).toBe('error');
  });

  it('monitor mode never blocks but reports', async () => {
    const form = setup();
    const onBlock = vi.fn();
    mockFetch(answer('invalid', ['no_mx']));
    fg = init({ api: 'https://api.test', timeout: 500, mode: 'monitor', on: { block: onBlock } });
    set('email', 'jan@localhost');
    expect(await submit(form, 200)).toBe(true);
    expect(onBlock).toHaveBeenCalled();
    expect(onBlock.mock.calls[0][0].monitor).toBe(true);
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
  });

  it('active mode: a stopped submit is reported to the configured same-origin URL (token, form id, field names)', async () => {
    const beacons: [string, string][] = [];
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (u: string, b: string) => (beacons.push([u, b]), true) });
    const form = setup();
    mockFetch(answer('invalid', ['no_mx']));
    fg = init({ api: 'https://api.test', timeout: 500, report: '/wp-json/formguard/v1/report' });
    set('email', 'jan@nomx.example');
    expect(await submit(form, 200)).toBe(false);
    await vi.waitFor(() => expect(beacons).toHaveLength(1)); // sent from the lazy `site` chunk
    expect(beacons[0][0]).toBe('/wp-json/formguard/v1/report');
    const body = JSON.parse(beacons[0][1]);
    expect(body).toEqual({ token: (form.querySelector('input[name="' + TOKEN_NAME + '"]') as HTMLInputElement).value, form: 'f', fields: ['your-email'] });
    expect(body.token).toMatch(/^tok-/);
    expect(beacons[0][1]).not.toContain('jan@'); // never the address
    // The same token is reported once.
    expect(await submit(form, 100)).toBe(false);
    expect(beacons).toHaveLength(1);
  });

  it('no report without a configured URL, and none in monitor mode', async () => {
    const beacons: string[] = [];
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (u: string) => (beacons.push(u), true) });
    let form = setup();
    mockFetch(answer('invalid', ['no_mx']));
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@nomx.example');
    expect(await submit(form, 200)).toBe(false);
    fg.destroy();
    form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, mode: 'monitor', report: '/r' });
    set('email', 'jan@nomx.example');
    expect(await submit(form, 200)).toBe(true);
    expect(beacons).toEqual([]);
  });

  it('allow-list (config `allow`): an allowed email domain or value hash never blocks and shows no message', async () => {
    mockFetch(answer('invalid', ['no_mx']));
    let form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', allow: { domains: ['Example.org'], hashes: [] } });
    set('email', 'jan@mail.example.org'); // subdomain of an allowed domain
    expect(await submit(form, 200)).toBe(true);
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
    expect(calls.length).toBeGreaterThan(0); // still sent to the API (domain + hash, as always)
    fg.destroy();
    form = setup();
    const h = await emailHash('jan@nomx.example');
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', allow: { domains: [], hashes: [h as string] } });
    set('email', 'Jan@NoMX.example');
    expect(await submit(form, 200)).toBe(true);
    fg.destroy();
    form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', allow: { domains: ['example.org'], hashes: [] } });
    set('email', 'jan@nomx.example'); // not on the list: blocked as before
    expect(await submit(form, 200)).toBe(false);
  });

  it('allow.url: asked only for a field about to block, with the hash only; "allowed" means no message and no block', async () => {
    const asks: string[] = [];
    let allowed = true;
    let failAllow = false;
    const api = answer('invalid', ['no_mx']);
    vi.stubGlobal('fetch', async (url: string, i: RequestInit) => {
      if (String(url) === '/wp-json/formguard/v1/allowed') {
        asks.push(String(i.body));
        if (failAllow) throw new Error('offline');
        return new Response(JSON.stringify({ allowed }), { status: 200 });
      }
      calls.push({ url: String(url), body: String(i.body), headers: '' });
      return api(JSON.parse(String(i.body)));
    });
    let form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', allow: { url: '/wp-json/formguard/v1/allowed' } as never });
    set('email', 'Jan@NoMX.example');
    const el = document.getElementById('email') as HTMLInputElement;
    const shown: string[] = [];
    new MutationObserver(() => shown.push(form.querySelector('.fg-msg')?.textContent || '')).observe(form, { subtree: true, childList: true, characterData: true });
    expect(await submit(form, 300)).toBe(true);
    expect(el.getAttribute('aria-invalid')).toBe(null);
    expect(shown.filter(Boolean)).toEqual([]); // no flicker: the message never appeared
    expect(asks).toEqual([JSON.stringify({ hash: await emailHash('jan@nomx.example') })]);
    expect(asks[0]).not.toContain('nomx');
    expect(await submit(form, 100)).toBe(true);
    expect(asks).toHaveLength(1); // cached per value
    fg.destroy();

    // Not allowed: blocks as before.
    allowed = false;
    form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', allow: { url: '/wp-json/formguard/v1/allowed' } as never });
    set('email', 'piet@nomx.example');
    expect(await submit(form, 300)).toBe(false);
    fg.destroy();

    // The call fails: unknown, fail open in the browser (no message, no block).
    failAllow = true;
    allowed = true;
    form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', allow: { url: '/wp-json/formguard/v1/allowed' } as never });
    set('email', 'kees@nomx.example');
    expect(await submit(form, 300)).toBe(true);
    expect(form.querySelector('.fg-msg')).toBe(null);
    expect(asks).toHaveLength(3);
  });

  it('allow.url without a clear answer (429, 401, bad body, timeout) never blocks and is asked again next time', async () => {
    const asks: string[] = [];
    let reply: () => Promise<Response> = async () => new Response(null, { status: 429 });
    const api = answer('invalid', ['no_mx']);
    vi.stubGlobal('fetch', async (url: string, i: RequestInit) => {
      if (String(url) === '/allowed') {
        asks.push(String(i.body));
        return reply();
      }
      calls.push({ url: String(url), body: String(i.body), headers: '' });
      return api(JSON.parse(String(i.body)));
    });
    const cases: [string, () => Promise<Response>][] = [
      ['429', async () => new Response(null, { status: 429 })],
      ['401 from a security plugin', async () => new Response('{"allowed":false}', { status: 401 })],
      ['200 with no boolean', async () => new Response('{"allowed":"no"}', { status: 200 })],
      ['200 not JSON', async () => new Response('<html>', { status: 200 })],
      ['timeout', () => new Promise<Response>(() => undefined)],
    ];
    for (const [what, r] of cases) {
      reply = r;
      asks.length = 0;
      const form = setup();
      fg = init({ api: 'https://api.test', timeout: 150, lang: 'en', allow: { url: '/allowed' } as never });
      set('email', 'jan@nomx.example');
      expect(await submit(form, 500), what).toBe(true);
      expect(form.querySelector('.fg-msg'), what).toBe(null);
      expect(asks.length, what).toBe(1);
      // Not cached: the next attempt asks again; a clear "no" now blocks as before.
      reply = async () => new Response('{"allowed":false}', { status: 200 });
      expect(await submit(form, 500), what).toBe(false);
      expect(asks.length, what).toBe(2);
      fg.destroy();
      fg = null;
    }
  });

  it('allow.url is not asked for a field that does not block', async () => {
    const asks: string[] = [];
    vi.stubGlobal('fetch', async (url: string, i: RequestInit) => {
      if (String(url) === '/allowed') return (asks.push(String(i.body)), new Response('{"allowed":true}'));
      calls.push({ url: String(url), body: String(i.body), headers: '' });
      return okResponder(JSON.parse(String(i.body)));
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, allow: { url: '/allowed' } as never });
    set('email', 'jan@example.com');
    set('tel', '+31 20 123 4567');
    expect(await submit(form, 200)).toBe(true);
    expect(asks).toEqual([]);
  });

  it('the API request never carries the full page address as Referer (referrerPolicy origin)', async () => {
    let policy: unknown = null;
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => {
      policy = i.referrerPolicy;
      return okResponder(JSON.parse(String(i.body)));
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jan@example.com');
    await submit(form, 200);
    expect(policy).toBe('origin');
  });

  it('valid form: does not interfere with other submit handlers', async () => {
    const form = setup();
    fg = init({ api: '' });
    set('email', 'jan@example.com');
    await fg.check(form);
    const order: string[] = [];
    form.addEventListener('submit', (e) => {
      order.push('site');
      e.preventDefault();
    });
    form.requestSubmit();
    expect(order).toEqual(['site']); // synchronous: no hold when everything is settled
  });

  it('login forms are left alone', async () => {
    document.body.innerHTML = `<form id="l"><input type="email" name="email" id="e"><input type="password" name="pw"><button>Go</button></form>`;
    const form = document.getElementById('l') as HTMLFormElement;
    mockFetch(answer('invalid', ['no_mx']));
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('e', 'jan@localhost');
    expect(await submit(form, 400)).toBe(true);
    expect(form.querySelector('.fg-msg')).toBe(null);
    expect(calls).toHaveLength(0);
  });

  it('result events fire on the field', async () => {
    const form = setup();
    mockFetch(answer('risky', ['parked_domain']));
    fg = init({ api: 'https://api.test', timeout: 500 });
    const seen: string[] = [];
    form.addEventListener('formguard:result', (e) => seen.push((e as CustomEvent).detail.verdict.status));
    set('email', 'jan@parked.test');
    await fg.check(form);
    expect(seen[seen.length - 1]).toBe('risky');
  });

  it('forms added later (SPA re-render) are handled', async () => {
    mockFetch(answer('invalid', ['no_mx']));
    fg = init({ api: 'https://api.test', timeout: 500 });
    await settle();
    document.body.innerHTML = `<div id="app"></div>`;
    await settle();
    document.getElementById('app')!.innerHTML = `<form id="late"><input type="email" name="e" id="le"><button>Go</button></form>`;
    await settle(100);
    set('le', 'jan@nomx.example');
    expect(await submit(document.getElementById('late') as HTMLFormElement, 300)).toBe(false);
  });
});

describe('v2: keyless, fields outside a form, debug view', () => {
  it('keyless by default: no site_key in the request (the API identifies the site by Origin)', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    await settle();
    expect(form.querySelector(`input[name="${TOKEN_NAME}"]`)).not.toBe(null);
    set('email', 'jan@example.com');
    await fg.check(form);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('https://api.test/v1/check');
    const body = JSON.parse(calls[0].body);
    expect('site_key' in body).toBe(false);
    expect((form.querySelector(`input[name="${TOKEN_NAME}"]`) as HTMLInputElement).value).toBe('tok-1');
  });

  it('a configured site key is sent', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 500 });
    set('email', 'jan@example.com');
    await fg.check(form);
    expect(JSON.parse(calls[0].body).site_key).toBe('fg_pub_test');
  });

  it('the default API is https://api.formguard.org', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ timeout: 500 });
    expect(fg.config.api).toBe('https://api.formguard.org');
    set('email', 'jan@example.com');
    await fg.check(form);
    expect(calls[0].url).toBe('https://api.formguard.org/v1/check');
  });

  it('fields outside a <form> also go to the API (one request, no token input)', async () => {
    mockFetch(okResponder);
    document.body.innerHTML = `<div id="app"><input type="email" id="e"><input type="tel" id="t" data-formguard-country="NL">
      <input name="your-name" id="n" autocomplete="name"></div>`;
    fg = init({ api: 'https://api.test', timeout: 500 });
    await settle();
    set('e', 'jan@example.com');
    set('t', '06 12345678');
    set('n', 'Jan Jansen');
    await vi.waitFor(() => expect(calls.length).toBe(1), { timeout: 2000 });
    const body = JSON.parse(calls[0].body);
    expect(body.fields.map((f: { name: string; type: string }) => f.name + ':' + f.type).sort()).toEqual(['e:email', 't:phone']); // unnamed: the id
    expect(JSON.stringify(body)).not.toContain('jan@example.com');
    expect(JSON.stringify(body)).not.toContain('Jansen');
    expect(document.querySelector(`input[name="${TOKEN_NAME}"]`)).toBe(null);
    // fg.check on a single outside field resolves after the API answered.
    const r = await fg.check(document.getElementById('e') as HTMLInputElement);
    expect(r[0].verdict.source).toBe('api');
  });

  it('API verdicts are shown for fields outside a form', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      results: [{ name: 'email', type: 'email', status: 'invalid', reasons: ['no_mx'], suggestion: null }],
      token: 't', expires_in: 1800,
    }), { status: 200 }));
    document.body.innerHTML = `<div><input type="email" name="email" id="e"></div>`;
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en' });
    set('e', 'jan@example.com');
    await vi.waitFor(() => expect(document.querySelector('.fg-msg')?.textContent).toContain('can’t receive email'), { timeout: 2000 });
  });

  it('selector mapping from config sends a field auto-detection would miss; a field mapped off is not sent', async () => {
    mockFetch(okResponder);
    document.body.innerHTML = `<form id="f"><input name="field_7" id="x"><input type="email" name="nl" id="y"><button>Go</button></form>`;
    const form = document.getElementById('f') as HTMLFormElement;
    fg = init({ api: 'https://api.test', timeout: 500, fields: { 'input[name=field_7]': 'email', '#y': 'off' } });
    expect(classify(document.getElementById('x')!)).toBe('email');
    set('x', 'jan@example.com');
    set('y', 'piet@example.org');
    await fg.check(form);
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields.map((f: { name: string }) => f.name)).toEqual(['field_7']);
    expect(await submit(form, 100)).toBe(true);
  });

  it('debug view: outlines fields with type and reason, lists skipped forms and mapping problems', async () => {
    document.body.innerHTML = `
      <form id="contact"><input type="email" name="e" id="e"><input name="field_9" id="f9"><input type="password" id="pw" autocomplete="new-password"></form>
      <form id="login"><input type="email" name="u"><input type="password" name="p"></form>
      <input type="url" id="out">`;
    fg = init({ api: '', debug: true, fields: { '#nothing': 'email' } });
    await vi.waitFor(() => expect(document.getElementById('formguard-debug')).not.toBe(null), { timeout: 2000 });
    await settle(100);
    const box = document.getElementById('formguard-debug')!;
    expect(document.getElementById('e')!.getAttribute('data-fg-debug')).toBe('email');
    expect(document.getElementById('f9')!.getAttribute('data-fg-debug')).toBe('off');
    const text = box.textContent || '';
    expect(text).toContain('email · type=email');
    expect(text).toContain('not checked · no email/phone/url hint');
    expect(text).toContain('url · type=url · outside a form');
    expect(text).toContain('Skipped forms');
    expect(text).toContain('#login: login form');
    expect(text).toContain('#nothing: matches nothing');
    expect(text).toContain('no key (site = this domain)');
    expect(document.getElementById('formguard-debug-css')).not.toBe(null);
    // DOM changes on the page refresh it; its own changes do not loop.
    document.getElementById('contact')!.insertAdjacentHTML('beforeend', '<input type="tel" id="late">');
    await vi.waitFor(() => expect(document.getElementById('late')!.getAttribute('data-fg-debug')).toBe('phone'), { timeout: 2000 });
  });

  it('?formguard-debug in the page URL turns the debug view on; it is off by default', async () => {
    document.body.innerHTML = `<form><input type="email" id="e"></form>`;
    fg = init({ api: '' });
    await settle(150);
    expect(document.getElementById('formguard-debug')).toBe(null);
    fg.destroy();
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://shop.example/contact?formguard-debug');
    fg = init({ api: '' });
    await vi.waitFor(() => expect(document.getElementById('formguard-debug')).not.toBe(null), { timeout: 2000 });
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://shop.example/');
  });
});

describe('free text not sent, API limits kept per field', () => {
  it('a field typed only by its label/name sends its value only when shaped like the type', async () => {
    mockFetch(okResponder);
    const form = setup(`
      <label for="pm">Phone model</label><input id="pm" name="field_1">
      <label for="wd">Web designer</label><input id="wd" name="field_2">
      <input type="tel" name="real-tel" id="rt">`);
    fg = init({ api: 'https://api.test', timeout: 300 });
    expect(classify(document.getElementById('pm')!)).toBe('phone');
    expect(classify(document.getElementById('wd')!)).toBe('url');
    set('pm', 'iPhone 15');
    set('wd', 'Sales Manager');
    set('url', 'Web designer');
    set('rt', '+31 20 123 4567');
    expect(await submit(form, 200)).toBe(true);
    const sent = calls.map((c) => c.body).join('\n');
    for (const v of ['iPhone', 'Sales Manager', 'Web designer']) expect(sent).not.toContain(v);
    // A field typed by its input type is sent as before.
    expect(sent).toContain('+31 20 123 4567');
    // Shaped like the type: sent.
    set('pm', '+31 6 12345678');
    set('wd', 'studio.example');
    await fg!.check(form);
    const last = JSON.parse(calls[calls.length - 1].body).fields as { name: string; value?: string }[];
    expect(last.find((f) => f.name === 'field_1')?.value).toBe('+31 6 12345678');
    expect(last.find((f) => f.name === 'field_2')?.value).toBe('studio.example');
  });

  it('type=tel skips only the quantity / age shape; junk in a real phone field is sent', async () => {
    mockFetch(okResponder);
    const form = setup('<input type="tel" name="extra" id="t2">');
    fg = init({ api: 'https://api.test', timeout: 300 });
    const sentValue = async (v: string) => {
      set('t2', v);
      await fg!.check(form);
      const f = calls.length ? (JSON.parse(calls[calls.length - 1].body).fields as { name: string; value?: string }[]).find((x) => x.name === 'extra') : undefined;
      return f ? f.value : undefined;
    };
    // digits only, fewer than 6, in any script: a stepper's "1", an age "61" — not sent
    for (const v of ['1', '61', '12345', '\u0666\u0661', '\u06f6\u06f1', '\uff16\uff11']) expect(await sentValue(v), v).toBeUndefined();
    // everything else is sent: junk gets the API's `unparseable`, other scripts' digits are checked
    for (const v of ['asdf', 'n/a', '123456', '06 1', '\u0660\u0666\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668', '\uff10\uff16\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18']) {
      expect(await sentValue(v), v).toBe(v);
    }
  });

  it('a blocked field hidden since no longer holds the submit', async () => {
    mockFetch(answer('invalid', ['syntax']));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en' });
    set('email', 'jan@example');
    expect(await submit(form, 200)).toBe(false);
    const el = document.getElementById('email') as HTMLInputElement;
    el.value = ''; // emptied by page code without an input event…
    el.setAttribute('hidden', ''); // …and hidden (a step of a multi-step form)
    expect(await submit(form, 200)).toBe(true);
  });

  it('an over-long field name is cut, a bad country left out, a long page path cut: the rest is still checked', async () => {
    mockFetch(okResponder);
    const long = 'n'.repeat(200);
    const form = setup(`<input type="email" name="${long}" id="le">`);
    (document.getElementById('tel') as HTMLElement).setAttribute('data-formguard-country', 'NLD');
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://shop.example/' + 'p'.repeat(3000) + '?email=x');
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('le', 'jan@example.com');
    set('tel', '+31 20 123 4567');
    await fg.check(form);
    const body = JSON.parse(calls[calls.length - 1].body);
    const names = body.fields.map((f: { name: string }) => f.name);
    expect(names).toContain('n'.repeat(128));
    const tel = body.fields.find((f: { type: string }) => f.type === 'phone');
    expect(tel).toEqual({ name: 'your-tel', type: 'phone', value: '+31 20 123 4567' });
    expect(body.page.length).toBe(2048);
    expect(body.page.startsWith('https://shop.example/ppp')).toBe(true);
    expect(body.page).not.toContain('?');
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://shop.example/');
  });

  it('phone country hints: page language as request hints, the form\'s country field per phone field; a country change re-checks', async () => {
    mockFetch(okResponder);
    document.documentElement.lang = 'nl';
    document.head.innerHTML = '<meta property="og:locale" content="nl_NL">';
    const form = setup('<select name="billing_country" id="cty"><option value="NL" selected>Nederland</option><option value="BE">België</option></select>');
    (document.getElementById('tel') as HTMLElement).removeAttribute('data-formguard-country');
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('tel', '06 12345678');
    await fg.check(form);
    let body = JSON.parse(calls[calls.length - 1].body);
    expect(body.hints).toEqual({ lang: 'nl', og_locale: 'nl_NL' });
    expect(body.fields.find((f: { type: string }) => f.type === 'phone')).toEqual({ name: 'your-tel', type: 'phone', value: '06 12345678', form_country: 'NL' });
    const n = calls.length;
    (document.getElementById('cty') as HTMLSelectElement).value = 'BE';
    await fg.check(form);
    expect(calls.length).toBe(n + 1);
    body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields.find((f: { type: string }) => f.type === 'phone').form_country).toBe('BE');
    document.documentElement.lang = '';
    document.head.innerHTML = '';
  });

  it('privacy: a country field holding an address or free text is never sent; the version says hints are sent', async () => {
    mockFetch(okResponder);
    const form = setup('<input autocomplete="country" id="cac" value="jan.jansen@example.com"><input name="country" id="cfree" value="Jan Jansen woont hier">');
    (document.getElementById('tel') as HTMLElement).removeAttribute('data-formguard-country');
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('tel', '06 12345678');
    await fg.check(form);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c.body).not.toContain('@');
      expect(c.body).not.toContain('jan.jansen');
      expect(c.body).not.toContain('Jansen woont');
    }
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields.find((f: { type: string }) => f.type === 'phone').form_country).toBeUndefined();
    expect(body.client.v).toBe('0.3.1'); // >= 0.2.0: the API reads its hints
  });

  it("page markup hints: the site's phone calling code and address country go with a phone field only, never the number", async () => {
    mockFetch(okResponder);
    document.head.innerHTML = '<script type="application/ld+json">{"@type":"Organization","telephone":"+32 2 555 12 34","address":{"addressCountry":"BE"}}</script>';
    const form = setup('<a href="tel:+32 2 555 12 34">call</a>');
    (document.getElementById('tel') as HTMLElement).removeAttribute('data-formguard-country');
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('email', EMAIL);
    await fg.check(form);
    let body = JSON.parse(calls[calls.length - 1].body);
    expect(body.hints).toBeUndefined();               // no phone field sent: no site phone hints
    set('tel', '0470 12 34 56');
    await fg.check(form);
    body = JSON.parse(calls[calls.length - 1].body);
    expect(body.hints).toEqual({ phone_cc: '+32', address_country: 'BE' });
    for (const c of calls) {
      expect(c.body).not.toContain('555');
      expect(c.body).not.toContain(SECRET_TEXT);
    }
    document.head.innerHTML = '';
  });

  it('a hints chunk that never loads is preloaded by scan, and delays the phone check by ~300 ms at most, never blocks it', async () => {
    mockFetch(okResponder);
    const { create } = await import('../src/core');
    const { loadChunk } = await import('../src/loader-esm');
    // `hints` never arrives; the label table is not loaded (its first match over the page is
    // slow in the test DOM and is not what this test times); every other chunk loads normally
    const asked: string[] = [];
    const stalled = ((name: string, base: string) => {
      asked.push(name);
      if (name === 'hints') return new Promise(() => undefined);
      return name === 'labels' ? Promise.reject(new Error('blocked')) : loadChunk(name as never, base);
    }) as Parameters<typeof create>[0];
    const form = setup();
    (document.getElementById('tel') as HTMLElement).removeAttribute('data-formguard-country');
    fg = create(stalled, { api: 'https://api.test', timeout: 300, lang: 'en' });
    expect(asked).toContain('hints'); // preloaded when scan() classified the phone field
    set('tel', '06 12345678');
    const t0 = Date.now();
    await fg.check(form);
    const waited = Date.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(250); // the ~300 ms race ran out ...
    expect(waited).toBeLessThan(800);           // ... and nothing waited longer (test-DOM overhead: ~50-200 ms)
    expect(asked.filter((x) => x === 'hints')).toHaveLength(1);
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields.find((f: { type: string }) => f.type === 'phone')).toBeTruthy();
    expect(body.hints).toBeUndefined(); // sent without the site hints
    expect((form.querySelector('input[name="' + TOKEN_NAME + '"]') as HTMLInputElement).value).toMatch(/^tok-/);
  });

  it('apiName and fitPage keep to the API limits', async () => {
    const { apiName } = await import('../src/controller');
    const { fitPage } = await import('../src/api');
    expect(apiName('a\u0000b\u001fc', 'email')).toBe('abc');
    expect(apiName('\u0001', 'email')).toBe('email');
    expect(Array.from(apiName('😀'.repeat(200), 'x'))).toHaveLength(128);
    expect(fitPage('https://a.example', '/x')).toBe('https://a.example/x');
    const cut = fitPage('https://a.example', '/' + 'a'.repeat(2028) + '%C3%A9');
    expect(cut.length).toBeLessThanOrEqual(2048);
    expect(cut).not.toMatch(/%[0-9A-F]?$/);
  });
});

describe('0.3.0: use my address anyway, site settings, stale-empty hold', () => {
  it('"Use my address anyway" sends confirmed: true and the form submits with the API answer typo_confirmed', async () => {
    mockFetch(async (body) => {
      const fields = body.fields as { name: string; type: string; confirmed?: boolean }[];
      return new Response(JSON.stringify({
        results: fields.map((f) => f.type !== 'email' ? { name: f.name, type: f.type, status: 'valid', reasons: [] }
          : f.confirmed ? { name: f.name, type: f.type, status: 'valid', reasons: ['typo_confirmed'], suggestion: null }
            : { name: f.name, type: f.type, status: 'risky', reasons: ['typo_suspected'], suggestion: 'gmail.com' }),
        token: 'tok-' + calls.length, expires_in: 1800,
      }), { status: 200 });
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en' });
    set('email', 'jan@gmial.com');
    expect(await submit(form, 200)).toBe(false);
    const buttons = form.querySelectorAll('.fg-msg button');
    expect(Array.from(buttons, (b) => b.textContent)).toEqual(['jan@gmail.com', 'Use my address anyway']);
    (buttons[1] as HTMLButtonElement).click();
    await settle(200);
    expect((document.getElementById('email') as HTMLInputElement).value).toBe('jan@gmial.com');
    expect(JSON.parse(calls[calls.length - 1].body).fields.find((f: { type: string }) => f.type === 'email').confirmed).toBe(true);
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
    expect(await submit(form, 200)).toBe(true);
  });

  it('business_email: a free provider blocks with its own message; disposable_email accepts a disposable-only answer', async () => {
    mockFetch(answer('valid', ['free_provider']));
    let form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', rules: { email: { blockFree: true } } });
    set('email', 'jan@gmail.com');
    expect(await submit(form, 200)).toBe(false);
    expect(form.querySelector('.fg-msg')?.textContent).toBeTruthy();
    fg.destroy();
    vi.unstubAllGlobals();
    mockFetch(answer('invalid', ['disposable']));
    form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en', rules: { email: { blockDisposable: false } } });
    set('email', 'jan@mailinator.com');
    expect(await submit(form, 200)).toBe(true);
  });

  it('country_code: the phone goes with the allowed list only, never an explicit country', async () => {
    mockFetch(okResponder);
    const form = setup();
    (document.getElementById('tel') as HTMLElement).removeAttribute('data-formguard-country');
    // the settings alone, as the script URL / data-country-code give them
    fg = init({ api: 'https://api.test', timeout: 300, ...configFromUrl('x.js?country_code=NL,BE') });
    set('tel', '0470 12 34 56');
    await fg.check(form);
    const phone = JSON.parse(calls[calls.length - 1].body).fields.find((f: { type: string }) => f.type === 'phone');
    expect(phone).toMatchObject({ value: '0470 12 34 56', allowed_countries: ['NL', 'BE'] });
    expect(phone).not.toHaveProperty('country');
  });

  it('a real explicit country (data-formguard-country) still goes as `country` next to the list', async () => {
    mockFetch(okResponder);
    const form = setup();
    (document.getElementById('tel') as HTMLElement).setAttribute('data-formguard-country', 'be');
    fg = init({ api: 'https://api.test', timeout: 300, ...configFromUrl('x.js?country_code=NL,BE') });
    set('tel', '0470 12 34 56');
    await fg.check(form);
    const phone = JSON.parse(calls[calls.length - 1].body).fields.find((f: { type: string }) => f.type === 'phone');
    expect(phone).toMatchObject({ country: 'BE', allowed_countries: ['NL', 'BE'] });
  });

  it('a blocked field emptied by page code (no input event) still holds submit (survey problem 3)', async () => {
    mockFetch(answer('invalid', ['syntax']));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500, lang: 'en' });
    set('email', 'jan@example');
    expect(await submit(form, 200)).toBe(false);
    (document.getElementById('email') as HTMLInputElement).value = ''; // no event, as some form plugins do
    expect(await submit(form, 200)).toBe(false);
    expect(form.querySelector('.fg-msg')?.textContent).toBeTruthy();
  });
});

describe('keyboard focus on the suggestion button, refused origin in the debug view', () => {
  it('tabbing from a field to its "Did you mean" button keeps focus on the button; no second API call', async () => {
    mockFetch(answer('risky', ['typo_suspected'], 'outlook.com'));
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 500 });
    set('email', 'jane@outlok.com');
    await fg.check(form);
    await settle(400);
    const n = calls.length;
    const btn = form.querySelector('.fg-msg button') as HTMLButtonElement;
    expect(btn.textContent).toBe('jane@outlook.com');
    // Tab: the field loses focus (focusout) and the button gets it.
    const email = document.getElementById('email') as HTMLInputElement;
    email.focus();
    btn.focus();
    email.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: btn }));
    await settle(400);
    expect(btn.isConnected).toBe(true);
    expect(form.querySelector('.fg-msg button')).toBe(btn);
    expect(document.activeElement).toBe(btn);
    expect(calls.length).toBe(n);
    // A changed message still replaces the old one.
    set('email', 'john@outlok.com');
    await fg.check(form);
    await settle();
    expect((form.querySelector('.fg-msg button') as HTMLButtonElement).textContent).toBe('john@outlook.com');
    expect(btn.isConnected).toBe(false);
  });

  it('debug view: a refused origin (403 origin_not_allowed) is shown; visitors see nothing', async () => {
    mockFetch(async () => new Response(JSON.stringify({ error: 'origin_not_allowed' }), { status: 403 }));
    document.body.innerHTML = `<form id="f"><input type="email" name="e" id="e"><button type="submit">Go</button></form>`;
    const form = document.getElementById('f') as HTMLFormElement;
    fg = init({ api: 'https://api.test', timeout: 500, debug: true });
    await vi.waitFor(() => expect(document.getElementById('formguard-debug')).not.toBe(null), { timeout: 2000 });
    set('e', 'x@mailinator.com');
    await fg.check(form);
    await settle(100);
    const text = document.getElementById('formguard-debug')!.textContent || '';
    expect(text).toContain('403 origin_not_allowed');
    expect(text).toContain('public host name');
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
    expect(await submit(form)).toBe(true);
  });
});

describe('value syntax (spec §2.1)', () => {
  it('the reported case: junk before the @ blocks with the email message although the API calls the domain valid; domain + hash are still sent', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    const results: { source: string; reasons: string[] }[] = [];
    form.addEventListener('formguard:result', (e) => results.push((e as CustomEvent).detail.verdict));
    set('email', '>!@#$%^&*().t t@example.com');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    const el = document.getElementById('email') as HTMLInputElement;
    expect(document.getElementById(el.getAttribute('aria-describedby') as string)?.textContent).toBe('Please enter an email address like name@example.com.');
    expect(results[results.length - 1]).toMatchObject({ source: 'local', reasons: ['syntax'], status: 'invalid' });
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.fields).toEqual([expect.objectContaining({ type: 'email', domain: 'example.com' })]);
    expect(calls.map((c) => c.body).join('\n')).not.toContain('t t');
  });

  it('too long is a syntax failure with a message, never a silent skip; not sent', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    set('email', 'a'.repeat(64) + '@' + ('b'.repeat(60) + '.').repeat(3) + 'c'.repeat(7)); // 255
    set('tel', '0'.repeat(65));
    set('url', 'https://example.org/' + 'a'.repeat(2029));
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    for (const id of ['email', 'tel', 'url']) expect(document.getElementById(id)!.getAttribute('aria-invalid')).toBe('true');
    expect(calls.every((c) => JSON.parse(c.body).fields.length === 0)).toBe(true);
  });

  it('a phone message for a phone (reason syntax -> phone_invalid); vanity numbers are refused', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    set('tel', '1-800-FLOWERS');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    const el = document.getElementById('tel') as HTMLInputElement;
    expect(document.getElementById(el.getAttribute('aria-describedby') as string)?.textContent).toMatch(/phone/i);
    // still sent: the API records the check
    expect(calls.map((c) => c.body).join('\n')).toContain('1-800-FLOWERS');
  });

  it('the allow-list never overrides a syntax failure and is never asked about one', async () => {
    const asks: string[] = [];
    vi.stubGlobal('fetch', async (url: string, i: RequestInit) => {
      if (String(url) === '/allowed') {
        asks.push(String(i.body));
        return new Response(JSON.stringify({ allowed: true }), { status: 200 });
      }
      calls.push({ url: String(url), body: String(i.body), headers: '' });
      return okResponder(JSON.parse(String(i.body)));
    });
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en', allow: { domains: ['example.com'], hashes: [], url: '/allowed' } });
    set('email', 'a b@example.com');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    expect(asks).toEqual([]);
    const el = document.getElementById('email') as HTMLInputElement;
    expect(el.getAttribute('aria-invalid')).toBe('true');
    // a well-formed address at the listed domain passes as before
    set('email', 'ab@example.com');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(true);
  });

  it('monitor mode: a syntax failure shows nothing and never blocks, but is reported', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300, mode: 'monitor' });
    const blocked = vi.fn();
    form.addEventListener('formguard:block', blocked);
    set('email', 'jan@example'); // passes the browser's own type=email check, fails §2.1
    await fg.check(form);
    const passed = await submit(form, 500);
    expect(passed).toBe(true);
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(blocked.mock.calls[0][0].detail.monitor).toBe(true);
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
  });

  it('label-only fields: checked only when the value is meant as the type; free text stays unchecked', async () => {
    mockFetch(okResponder);
    const form = setup(`
      <label for="pm">Phone model</label><input id="pm" name="field_1">
      <label for="em">E-mail or phone</label><input id="em" name="field_3">`);
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    expect(classify(document.getElementById('em')!)).toBe('email');
    set('pm', 'iPhone 15 Pro 256GB');
    set('url', 'n/a'); // `website`, typed by its name
    set('em', '06 12345678');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(true);
    // meant as the type, malformed: blocks
    set('pm', '06-1234567a8');
    set('url', 'javascript:x');
    set('em', 'jan@example');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    for (const id of ['pm', 'url', 'em']) expect(document.getElementById(id)!.getAttribute('aria-invalid')).toBe('true');
  });

  it('type=tel with 1-5 digits (a quantity shape) passes syntax and is not sent', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ api: 'https://api.test', timeout: 300 });
    set('tel', '12345');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(true);
    expect(calls.map((c) => c.body).join('\n')).not.toContain('12345');
  });

  it('two unnamed email inputs are sent as email and email_2, each with its own verdict', async () => {
    mockFetch(async (body) => new Response(JSON.stringify({
      results: (body.fields as { name: string; type: string }[]).map((f) => ({ name: f.name, type: f.type, status: f.name === 'email_2' ? 'invalid' : 'valid', reasons: f.name === 'email_2' ? ['no_mx'] : [], suggestion: null })),
      token: 'tok', expires_in: 1800,
    }), { status: 200 }));
    document.body.innerHTML = '<form id="g"><input type="email" id="a"><input type="email" id="b"><button type="submit">Go</button></form>';
    const form = document.getElementById('g') as HTMLFormElement;
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    (document.getElementById('a') as HTMLInputElement).removeAttribute('id');
    (document.getElementById('b') as HTMLInputElement).removeAttribute('id');
    const [a, b] = Array.from(form.querySelectorAll('input'));
    for (const [el, v] of [[a, 'jan@example.com'], [b, 'piet@nomx.example']] as const) {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    }
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    const names = JSON.parse(calls[calls.length - 1].body).fields.map((f: { name: string }) => f.name);
    expect(names).toEqual(['email', 'email_2']);
    expect(a.getAttribute('aria-invalid')).toBe(null);
    expect(b.getAttribute('aria-invalid')).toBe('true');
  });

  it('fields beyond the 10 the API takes still get the local syntax check', async () => {
    mockFetch(okResponder);
    const inputs = Array.from({ length: 12 }, (_, i) => `<input type="email" name="e${i}" id="e${i}">`).join('');
    document.body.innerHTML = `<form id="g">${inputs}<button type="submit">Go</button></form>`;
    const form = document.getElementById('g') as HTMLFormElement;
    fg = init({ api: 'https://api.test', timeout: 300, lang: 'en' });
    for (let i = 0; i < 11; i++) set('e' + i, `jan${i}@example.com`);
    set('e11', 'jan 11@example.com');
    await fg.check(form);
    expect(await submit(form, 500)).toBe(false);
    expect(JSON.parse(calls[calls.length - 1].body).fields).toHaveLength(10);
    expect(document.getElementById('e11')!.getAttribute('aria-invalid')).toBe('true');
  });
});

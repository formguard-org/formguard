// @vitest-environment happy-dom
// Behaviour of the running widget: privacy rule, token handling, fail-open, blocking.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { init, emailHash, TOKEN_NAME, type FormGuard } from '../src/index';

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

function setup(extraForm = '') {
  document.body.innerHTML = `
    <form id="f" action="/send" method="post">
      <input type="email" name="your-email" id="email">
      <input type="tel" name="your-tel" id="tel" data-formguard-country="NL">
      <input name="website" id="url">
      <input name="your-name" id="name" autocomplete="name">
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
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 500 });
    await settle();
    set('email', EMAIL);
    set('tel', '06 12345678');
    set('url', 'example.org/about');
    set('name', NAME);
    (document.getElementById('msg') as HTMLTextAreaElement).value = SECRET_TEXT;
    (document.getElementById('pw') as HTMLInputElement).value = PASSWORD;
    (document.getElementById('card') as HTMLInputElement).value = CARD;
    await fg.check(form);
    expect(await submit(form, 50)).toBe(true);
    expect(calls.length).toBeGreaterThan(0);

    const everything = calls.map((c) => c.url + '\n' + c.headers + '\n' + c.body).join('\n').toLowerCase();
    for (const forbidden of [EMAIL, 'jan.jansen', 'jansen+shop', 'jan.jansen%40', SECRET_TEXT, 'private message', PASSWORD, '4111', NAME]) {
      expect(everything).not.toContain(forbidden.toLowerCase());
    }
    const body = JSON.parse(calls[calls.length - 1].body);
    expect(body.page).toBe('https://shop.example/contact');
    const emailField = body.fields.find((f: { type: string }) => f.type === 'email');
    expect(Object.keys(emailField).sort()).toEqual(['domain', 'flags', 'hash', 'name', 'type']);
    expect(emailField.domain).toBe('example.com');
    expect(emailField.hash).toBe(await emailHash(EMAIL));
    expect(body.fields.map((f: { type: string }) => f.type).sort()).toEqual(['email', 'phone', 'url']);
    expect(body.fields.find((f: { type: string }) => f.type === 'phone')).toMatchObject({ value: '06 12345678', country: 'NL' });
  });

  it('a field that fails syntax locally is not sent at all', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 300 });
    set('email', 'jan.jansen@@example');
    set('url', 'example.org');
    await fg.check(form);
    const all = calls.map((c) => c.body).join('\n');
    expect(all).not.toContain('jan.jansen');
    expect(all).not.toContain('"email"');
  });
});

describe('not hashable', () => {
  it('an address the IDNA subset cannot convert is not sent and does not block', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 300 });
    set('email', 'jan@ab--cd.example');
    set('url', 'example.org');
    expect(await submit(form, 400)).toBe(true);
    const all = calls.map((c) => c.body).join('\n');
    expect(all).not.toContain('ab--cd');
    expect(all).not.toContain('"email"');
  });
});

describe('token', () => {
  it('stores the token in a hidden input and clears it when a value changes', async () => {
    mockFetch(okResponder);
    const form = setup();
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 500 });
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
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 500 });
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

describe('fail open', () => {
  it('API down: local verdicts only, no token, valid form submits', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down');
    });
    const form = setup();
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 300 });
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
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 300 });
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
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 300 });
    set('email', 'jan@example.com');
    const t0 = Date.now();
    expect(await submit(form, 900)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('API down: a locally invalid email still blocks', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('network down');
    });
    const form = setup();
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 300 });
    const blocked = vi.fn();
    form.addEventListener('formguard:block', blocked);
    set('email', 'jan@example');
    expect(await submit(form, 500)).toBe(false);
    expect(blocked).toHaveBeenCalled();
    const el = document.getElementById('email') as HTMLInputElement;
    expect(el.getAttribute('aria-invalid')).toBe('true');
    const msg = document.getElementById(el.getAttribute('aria-describedby') as string);
    expect(msg?.textContent).toBe('Please enter an email address like name@example.com.');
    expect(msg?.getAttribute('aria-live')).toBe('polite');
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
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 500 });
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

  it('typo suggestion: one click fixes the field', async () => {
    const form = setup();
    fg = init({ api: '' });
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
    fg = init({ siteKey: 'fg_pub_test', api: 'https://api.test', timeout: 500 });
    set('email', 'jan@gmial.com');
    expect(await submit(form, 400)).toBe(false);
    const btn = form.querySelector('.fg-msg button') as HTMLButtonElement;
    expect(btn && btn.textContent).toBe('jan@gmail.com');
    expect(form.querySelector('.fg-msg')?.getAttribute('data-fg-level')).toBe('error');
  });

  it('monitor mode never blocks but reports', async () => {
    const form = setup();
    const onBlock = vi.fn();
    fg = init({ api: '', mode: 'monitor', on: { block: onBlock } });
    set('email', 'jan@localhost'); // passes native type=email validation, fails ours
    expect(await submit(form, 200)).toBe(true);
    expect(onBlock).toHaveBeenCalled();
    expect(onBlock.mock.calls[0][0].monitor).toBe(true);
    expect(form.querySelector('.fg-msg')?.textContent || '').toBe('');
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
    fg = init({ api: '' });
    set('e', 'jan@localhost');
    expect(await submit(form, 100)).toBe(true);
    expect(form.querySelector('.fg-msg')).toBe(null);
  });

  it('result events fire on the field', async () => {
    const form = setup();
    fg = init({ api: '' });
    const seen: string[] = [];
    form.addEventListener('formguard:result', (e) => seen.push((e as CustomEvent).detail.verdict.status));
    set('email', 'info@gmail.com');
    await fg.check(form);
    expect(seen[seen.length - 1]).toBe('risky');
  });

  it('forms added later (SPA re-render) are handled', async () => {
    fg = init({ api: '' });
    await settle();
    document.body.innerHTML = `<div id="app"></div>`;
    await settle();
    document.getElementById('app')!.innerHTML = `<form id="late"><input type="email" name="e" id="le"><button>Go</button></form>`;
    await settle(100);
    set('le', 'broken@');
    expect(await submit(document.getElementById('late') as HTMLFormElement, 100)).toBe(false);
  });
});

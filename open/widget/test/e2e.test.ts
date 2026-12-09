// End-to-end in Chromium (playwright-core, preinstalled browser) against a static fixture page.
// Everything is served through page.route(): no server process is started.
// Requires the build (`npm test` runs it first).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { chromium, type Browser, type Page, type Request } from 'playwright-core';

const ORIGIN = 'http://site.fg.test';
const root = new URL('..', import.meta.url);
const SECRET = 'Please call me about my divorce, jan.jansen@example.com';

let browser: Browser;

/**
 * Mock API verdicts (the widget has no checks of its own; every message comes from here):
 * email domain gmial.com -> typo with a suggestion, localhost -> syntax, nomx.example -> no_mx.
 */
function results(fields: { name: string; type: string; domain?: string; confirmed?: boolean }[]) {
  return fields.map((f) => {
    const r = (status: string, reasons: string[], suggestion: string | null = null) => ({ name: f.name, type: f.type, status, reasons, suggestion, details: {} });
    if (f.domain === 'gmial.com') return f.confirmed ? r('valid', ['typo_confirmed']) : r('risky', ['typo_suspected'], 'gmail.com');
    if (f.domain === 'localhost') return r('invalid', ['syntax']);
    if (f.domain === 'nomx.example') return r('invalid', ['no_mx']);
    return r('valid', []);
  });
}

interface Ctx {
  page: Page;
  apiBodies: string[];
  otherRequests: Request[];
  submitted: string[];
}

/** `page.html` replaces the fixture page; `page.init` runs before any page script (addInitScript). */
async function open(apiMode: 'ok' | 'down' = 'ok', origin = ORIGIN, fixture: { html?: string; init?: string } = {}): Promise<Ctx> {
  const page = await browser.newPage();
  if (fixture.init) await page.addInitScript(fixture.init);
  const ctx: Ctx = { page, apiBodies: [], otherRequests: [], submitted: [] };
  page.on('request', (r) => {
    if (!r.url().endsWith('/submitted')) ctx.otherRequests.push(r);
  });
  await page.route(origin + '/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html', body: fixture.html ?? readFileSync(new URL('test/fixtures/contact.html', root)) });
    }
    if (path.startsWith('/dist/')) {
      const file = new URL('.' + path, root);
      return existsSync(file) ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(file) }) : route.fulfill({ status: 404 });
    }
    if (path === '/api/v1/check') {
      ctx.apiBodies.push(req.postData() || '');
      if (apiMode === 'down') return route.abort('connectionrefused');
      const body = JSON.parse(req.postData() || '{}');
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          results: results(body.fields),
          token: 'e2e-token-' + ctx.apiBodies.length,
          expires_in: 1800,
        }),
      });
    }
    if (path === '/submitted') {
      ctx.submitted.push(req.postData() || '');
      return route.fulfill({ contentType: 'text/html', body: '<p id="ok">thanks</p>' });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(origin + '/');
  await page.waitForFunction(() => window.formguard && typeof (window.formguard as { check?: unknown }).check === 'function');
  return ctx;
}

beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
});

interface V2Ctx {
  page: Page;
  api: { url: string; origin: string | undefined; body: Record<string, unknown> }[];
  scripts: string[];
  submitted: string[];
  /** Referer header of every request the page made (url -> referer). */
  referers: [string, string | undefined][];
}

/**
 * The v2 fixture: one script tag, no key, default API (https://api.formguard.org, intercepted
 * here). `lang` replaces <html lang>; `locale` sets navigator.languages.
 */
async function openV2(opts: { query?: string; lang?: string; locale?: string; referrerPolicy?: string } = {}): Promise<V2Ctx> {
  const context = await browser.newContext(opts.locale ? { locale: opts.locale } : {});
  const page = await context.newPage();
  const ctx: V2Ctx = { page, api: [], scripts: [], submitted: [], referers: [] };
  page.on('request', (r) => {
    ctx.referers.push([r.url(), r.headers().referer]);
    if (r.resourceType() === 'script') ctx.scripts.push(new URL(r.url()).pathname);
  });
  const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST' };
  await page.route('https://api.formguard.org/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(req.postData() || '{}');
    ctx.api.push({ url: req.url(), origin: (await req.allHeaders()).origin, body });
    return route.fulfill({
      contentType: 'application/json',
      headers: cors,
      body: JSON.stringify({
        results: results(body.fields),
        token: 'v2.sd-token-' + ctx.api.length,
        expires_in: 1800,
      }),
    });
  });
  await page.route(ORIGIN + '/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/') {
      let html = readFileSync(new URL('test/fixtures/v2.html', root), 'utf8');
      if (opts.lang !== undefined) html = html.replace('<html lang="sv">', `<html lang="${opts.lang}">`);
      return route.fulfill({ contentType: 'text/html', body: html, headers: opts.referrerPolicy ? { 'Referrer-Policy': opts.referrerPolicy } : {} });
    }
    if (path.startsWith('/dist/')) {
      const file = new URL('.' + path, root);
      return existsSync(file) ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(file) }) : route.fulfill({ status: 404 });
    }
    if (path === '/submitted') {
      ctx.submitted.push(req.postData() || '');
      return route.fulfill({ contentType: 'text/html', body: '<p id="ok">tack</p>' });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(ORIGIN + '/' + (opts.query || ''));
  await page.waitForFunction(() => window.formguard && typeof (window.formguard as { check?: unknown }).check === 'function');
  return ctx;
}

describe('e2e v2 (Chromium): one-line install, no key', () => {
  it('keyless request: default API, no site_key, the Origin header identifies the site; token stored', async () => {
    const ctx = await openV2();
    const { page } = ctx;
    await page.fill('input[name="field_1"]', 'Jan.Jansen@example.com'); // mapped by data-fields
    await page.press('input[name="field_1"]', 'Tab');
    await expect.poll(() => ctx.api.length, { timeout: 8000 }).toBeGreaterThan(0);
    const call = ctx.api[0];
    expect(call.url).toBe('https://api.formguard.org/v1/check');
    expect(call.origin).toBe(ORIGIN);
    expect('site_key' in call.body).toBe(false);
    expect(call.body.fields).toEqual([expect.objectContaining({ name: 'field_1', type: 'email', domain: 'example.com' })]);
    expect(JSON.stringify(call.body).toLowerCase()).not.toContain('jan.jansen');
    await Promise.all([page.waitForURL(ORIGIN + '/submitted'), page.click('#send')]);
    expect(new URLSearchParams(ctx.submitted[0]).get('formguard_token')).toMatch(/^v2\.sd-token-\d+$/);
    await page.context().close();
  });

  it('selector mapping: a mapped field is checked (in <html lang> Swedish), a field mapped off is not', async () => {
    const ctx = await openV2();
    const { page } = ctx;
    await page.fill('input[name="nl"]', 'jan@localhost');
    await page.press('input[name="nl"]', 'Tab');
    await page.fill('input[name="field_1"]', 'jan@localhost');
    await page.press('input[name="field_1"]', 'Tab');
    const msg = page.locator('input[name="field_1"] + .fg-msg');
    await expect.poll(() => msg.textContent()).toBe('Ange en e-postadress som namn@exempel.se.');
    expect(await page.locator('input[name="nl"]').getAttribute('aria-invalid')).toBe(null);
    expect(ctx.scripts).toContain('/dist/formguard.lang-sv.min.js');
    await page.context().close();
  });

  it('language auto: without <html lang> the visitor’s browser languages decide', async () => {
    const { page } = await openV2({ lang: '', locale: 'fi-FI' });
    await page.fill('input[name="field_1"]', 'jan@localhost');
    await page.press('input[name="field_1"]', 'Tab');
    await expect.poll(() => page.locator('input[name="field_1"] + .fg-msg').textContent()).toBe('Anna sähköpostiosoite muodossa nimi@esimerkki.fi.');
    await page.context().close();
  });

  it('a field outside a <form> goes to the API too', async () => {
    const ctx = await openV2();
    await ctx.page.fill('#outside', 'jan@example.org');
    await ctx.page.press('#outside', 'Tab');
    await expect.poll(() => ctx.api.length, { timeout: 8000 }).toBeGreaterThan(0);
    expect(ctx.api[0].body.fields).toEqual([expect.objectContaining({ name: 'outside_email', type: 'email', domain: 'example.org' })]);
    expect(await ctx.page.locator('input[name="formguard_token"]').count()).toBe(1); // only in the form
    await ctx.page.context().close();
  });

  it('debug view (?formguard-debug): types and reasons, skipped forms, mapping problems; lazy chunk', async () => {
    const ctx = await openV2({ query: '?formguard-debug' });
    const { page } = ctx;
    const box = page.locator('#formguard-debug');
    await expect.poll(() => box.count()).toBe(1);
    const text = (await box.textContent()) || '';
    expect(text).toContain('email · mapping');
    expect(text).toContain('phone · type=tel');
    expect(text).toContain('not checked · mapping off');
    expect(text).toContain('#login: login form');
    expect(text).toContain('[[: invalid selector');
    expect(text).toContain('email · type=email · outside a form');
    expect(await page.locator('input[name="field_1"]').getAttribute('data-fg-debug')).toBe('email');
    const outline = await page.locator('input[name="field_1"]').evaluate((e) => getComputedStyle(e).outlineStyle);
    expect(outline).toBe('solid');
    expect(ctx.scripts).toContain('/dist/formguard.debug.min.js');
    await page.context().close();
  });

  it('Referrer-Policy unsafe-url and /?email=…: the API call and the lazy chunks send only the origin as Referer', async () => {
    const ctx = await openV2({ query: '?email=jan.jansen%40example.com&formguard-debug', referrerPolicy: 'unsafe-url' });
    const { page } = ctx;
    await page.fill('input[name="field_1"]', 'jan@localhost');
    await page.press('input[name="field_1"]', 'Tab');
    await expect.poll(() => ctx.api.length, { timeout: 8000 }).toBeGreaterThan(0);
    await expect.poll(() => ctx.scripts.includes('/dist/formguard.lang-sv.min.js') && ctx.scripts.includes('/dist/formguard.debug.min.js')).toBe(true);
    const fromScript = ctx.referers.filter(([u]) => u.startsWith('https://api.formguard.org/') || /formguard\.(lang-sv|debug)\.min\.js$/.test(u));
    expect(fromScript.length).toBeGreaterThanOrEqual(3);
    for (const [u, ref] of fromScript) expect(ref, u).toBe(ORIGIN + '/');
    // Sanity: the page itself does leak the full address under unsafe-url (the core script tag).
    expect(ctx.referers.find(([u]) => u.endsWith('/dist/formguard.min.js'))?.[1]).toContain('jan.jansen');
    await page.context().close();
  });

  it('no debug chunk without ?formguard-debug', async () => {
    const ctx = await openV2();
    await ctx.page.waitForTimeout(300);
    expect(ctx.scripts).not.toContain('/dist/formguard.debug.min.js');
    expect(await ctx.page.locator('#formguard-debug').count()).toBe(0);
    await ctx.page.context().close();
  });
});

describe('e2e (Chromium)', () => {
  it('typo suggestion: click fixes the address', async () => {
    const { page } = await open();
    await page.fill('input[name="your-email"]', 'jan@gmial.com');
    await page.press('input[name="your-email"]', 'Tab');
    const btn = page.locator('.fg-msg button').first();
    await expect.poll(() => btn.textContent()).toBe('jan@gmail.com');
    expect(await page.locator('.fg-msg').textContent()).toBe('Did you mean jan@gmail.com?Use my address anyway');
    await btn.click();
    expect(await page.inputValue('input[name="your-email"]')).toBe('jan@gmail.com');
    await expect.poll(() => page.locator('.fg-msg').first().textContent()).toBe('');
    await page.close();
  });

  it('"Use my address anyway" (spec §5.1): the address stays, the API is told it was confirmed, the form submits', async () => {
    const ctx = await open();
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@gmial.com');
    await page.press('input[name="your-email"]', 'Tab');
    const keep = page.locator('.fg-msg button').nth(1);
    await expect.poll(() => keep.textContent()).toBe('Use my address anyway');
    expect(await keep.getAttribute('type')).toBe('button');
    await keep.click();
    expect(await page.inputValue('input[name="your-email"]')).toBe('jan@gmial.com');
    await expect.poll(() => page.locator('.fg-msg').first().textContent()).toBe('');
    // focus goes back to the field, so keyboard users continue where they were
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name)).toBe('your-email');
    await expect.poll(() => ctx.apiBodies.some((b) => b.includes('"confirmed":true'))).toBe(true);
    await Promise.all([page.waitForURL(ORIGIN + '/submitted'), page.click('[type=submit]')]);
    await page.close();
  });

  it('an invalid email blocks submit with an inline message', async () => {
    const ctx = await open();
    const { page } = ctx;
    await page.fill('input[name="your-name"]', 'Jan Jansen');
    await page.fill('input[name="your-email"]', 'jan@localhost');
    await page.click('#send');
    const email = page.locator('input[name="your-email"]');
    await expect.poll(() => email.getAttribute('aria-invalid')).toBe('true');
    const id = await email.getAttribute('aria-describedby');
    expect(await page.locator('#' + id).textContent()).toBe('Please enter an email address like name@example.com.');
    await expect.poll(() => page.evaluate(() => (window as unknown as { events: string[] }).events)).toContain('block');
    await page.waitForTimeout(300);
    expect(ctx.submitted).toHaveLength(0);
    expect(page.url()).toBe(ORIGIN + '/');
    await page.close();
  });

  it('a valid form submits, with the token in a hidden input; the textarea never leaves except in the site POST', async () => {
    const ctx = await open();
    const { page } = ctx;
    await page.fill('input[name="your-name"]', 'Jan Jansen');
    await page.fill('input[name="your-email"]', 'Jan.Jansen@example.com');
    await page.fill('input[name="your-tel"]', '06 12345678');
    await page.fill('input[name="website"]', 'example.org');
    await page.fill('textarea[name="your-message"]', SECRET);
    await Promise.all([page.waitForURL(ORIGIN + '/submitted'), page.click('#send')]);
    expect(ctx.submitted).toHaveLength(1);
    const post = new URLSearchParams(ctx.submitted[0]);
    expect(post.get('formguard_token')).toMatch(/^e2e-token-\d+$/);
    expect(ctx.apiBodies.length).toBeGreaterThan(0);
    // Privacy: no request except the site's own form POST carries the message or the address.
    for (const r of ctx.otherRequests) {
      const blob = (r.url() + '\n' + (r.postData() || '')).toLowerCase();
      expect(blob).not.toContain('divorce');
      expect(blob).not.toContain('jan.jansen');
      expect(blob).not.toContain('jan jansen');
    }
    const api = JSON.parse(ctx.apiBodies[ctx.apiBodies.length - 1]);
    expect(api.site_key).toBe('fg_pub_e2etest');
    expect(api.fields.find((f: { type: string }) => f.type === 'email')).toMatchObject({ domain: 'example.com' });
    await page.close();
  });

  it('no API request body ever contains an email address, whatever is typed in which field type', async () => {
    const ctx = await open();
    const { page } = ctx;
    const EMAIL_LIKE = /[^\s"'{}\[\],:]+@[^\s"'{}\[\],]+/;
    // Every detected field type gets an address (or URL userinfo); only the email field may be
    // sent, and then only as domain + hash.
    const rounds: [string, string, string][] = [
      ['Jan.Jansen@example.com', 'jan.jansen@example.com', 'mailto:jan.jansen@example.com'],
      ['jan.jansen@example.com', '06 1234 5678 jan.jansen@example.com', 'https://jan.jansen:pw@example.org/'],
      ['jan.jansen@example.com', 'tel:jan.jansen@example.com', 'jan.jansen@example.org'],
    ];
    for (const [email, tel, url] of rounds) {
      await page.fill('input[name="your-email"]', email);
      await page.fill('input[name="your-tel"]', tel);
      await page.fill('input[name="website"]', url);
      await page.press('input[name="website"]', 'Tab');
      await page.evaluate(() => (window.formguard as unknown as { check(f: Element): Promise<void> }).check(document.querySelector('form')!));
    }
    expect(ctx.apiBodies.length).toBeGreaterThan(0);
    for (const r of ctx.otherRequests) {
      const blob = r.url() + '\n' + (r.postData() || '');
      expect(blob).not.toMatch(EMAIL_LIKE);
      expect(blob.toLowerCase()).not.toContain('jan.jansen');
    }
    for (const b of ctx.apiBodies) {
      const types = JSON.parse(b).fields.map((f: { type: string }) => f.type);
      expect(types).toEqual(['email']);
    }
    // Nothing was sent for those fields, but each fails §2.1 (an address in a phone or URL
    // field): the submit is blocked locally with a message.
    await page.click('#send');
    await page.waitForTimeout(500);
    expect(ctx.submitted).toHaveLength(0);
    expect(await page.getAttribute('input[name="your-tel"]', 'aria-invalid')).toBe('true');
    expect(await page.getAttribute('input[name="website"]', 'aria-invalid')).toBe('true');
    await page.close();
  });

  it('API down: fails open, form still submits (no token)', async () => {
    const ctx = await open('down');
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@example.com');
    await Promise.all([page.waitForURL(ORIGIN + '/submitted', { timeout: 6000 }), page.click('#send')]);
    expect(new URLSearchParams(ctx.submitted[0]).get('formguard_token')).toBe('');
    await page.close();
  });

  it('no list or phone check code: only the core, the hints and the §2.1 syntax chunk load', async () => {
    const ctx = await open();
    await ctx.page.waitForTimeout(300);
    const scripts = ctx.otherRequests.filter((r) => r.resourceType() === 'script').map((r) => new URL(r.url()).pathname);
    // <html lang="en">: no language chunk either. The page has a phone field, so scan() preloads
    // the small `hints` chunk (the site's phone markup hints), and every checkable field the
    // `syntax` chunk (the value syntax rules, spec §2.1; no lists, no libphonenumber).
    expect(scripts.sort()).toEqual(['/dist/formguard.hints.min.js', '/dist/formguard.min.js', '/dist/formguard.syntax.min.js']);
    await ctx.page.close();
  });

  it('API down: the local syntax check (§2.1) still blocks a malformed address; fixed, it submits', async () => {
    const ctx = await open('down');
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@localhost');
    await page.press('input[name="your-email"]', 'Tab');
    await page.click('#send');
    await page.waitForTimeout(3500);
    expect(ctx.submitted).toHaveLength(0);
    expect(await page.getAttribute('input[name="your-email"]', 'aria-invalid')).toBe('true');
    await page.fill('input[name="your-email"]', 'jan@example.com');
    await Promise.all([page.waitForURL(ORIGIN + '/submitted', { timeout: 6000 }), page.click('#send')]);
    expect(ctx.submitted).toHaveLength(1);
    await page.close();
  });

  it('IDNA subset in Chromium matches the reference corpus (divergences listed)', async () => {
    const { page } = await open();
    const cases = JSON.parse(readFileSync(new URL('test/fixtures/idna_cases.json', root), 'utf8'));
    const diffs: string[] = await page.evaluate((cs: { input: string; domain: string | null; canonical?: string | null }[]) => {
      const fg = window.formguard as unknown as { canonicalEmail(s: string): { domain: string; canonical: string } | null };
      const out: string[] = [];
      for (const c of cs) {
        const got = fg.canonicalEmail(c.input);
        const dom = got ? got.domain : null;
        if (dom !== c.domain || (c.canonical !== undefined && (got ? got.canonical : null) !== c.canonical)) {
          out.push(`${JSON.stringify(c.input)} got ${JSON.stringify(dom)} want ${JSON.stringify(c.domain)}`);
        }
      }
      return out;
    }, cases);
    // Divergences are allowed only in the "safe" direction: Chromium rejects (not hashable)
    // where Python accepts — the address is then not sent (no verdict), never mis-hashed.
    const unsafe = diffs.filter((d) => !/ got null want /.test(d));
    if (diffs.length) console.log(`Chromium IDNA divergences (${diffs.length}/${cases.length}):\n` + diffs.join('\n'));
    expect(unsafe).toEqual([]);
    expect(diffs.length / cases.length).toBeLessThan(0.01);
    await page.close();
  });

  for (const origin of [ORIGIN, 'https://site.fg.test']) {
    it(`spec vectors pass in Chromium on ${origin} (${origin.startsWith('https') ? 'Web Crypto' : 'SHA-256 fallback'})`, async () => {
      const { page } = await open('ok', origin);
      const vectors = JSON.parse(readFileSync(new URL('../spec/vectors.json', root), 'utf8'));
      const res = await page.evaluate(async (v: { emails: { input: string; hash: string | null }[]; values: { input: string; hash: string }[] }) => {
        const fg = window.formguard as unknown as { emailHash(s: string): Promise<string | null>; valueHash(s: string): Promise<string> };
        const bad: string[] = [];
        for (const e of v.emails) if ((await fg.emailHash(e.input)) !== e.hash) bad.push(e.input);
        for (const x of v.values) if ((await fg.valueHash(x.input)) !== x.hash) bad.push(x.input);
        return { bad, secure: window.isSecureContext && !!crypto.subtle };
      }, vectors);
      expect(res.bad).toEqual([]);
      expect(res.secure).toBe(origin.startsWith('https'));
      await page.close();
    });
  }
});

describe('e2e (Chromium): real-world survey cases (docs/research/real-world-forms-2026-12.md)', () => {
  const contact = () => readFileSync(new URL('test/fixtures/contact.html', root), 'utf8').replace(' required', '');

  it('problem 3a (Breakdance on biomed.fi): a script delayer drops window capture listeners; the form and document listeners still hold submit', async () => {
    // Page code that swallows every window-level click/submit listener, as some optimisers do.
    const init = `(() => { const add = EventTarget.prototype.addEventListener;
      window.addEventListener = function (t, f, o) { if (t === 'click' || t === 'submit') return; return add.call(this, t, f, o); }; })();`;
    const ctx = await open('ok', ORIGIN, { init, html: contact() });
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@localhost');
    await page.click('#send');
    await expect.poll(() => page.locator('input[name="your-email"]').getAttribute('aria-invalid')).toBe('true');
    await page.waitForTimeout(300);
    expect(ctx.submitted).toHaveLength(0);
    await page.close();
  });

  it('problem 3a (WP Rocket "delay JavaScript" on biomed.fi): a patched addEventListener that holds back click listeners does not cut the widget out', async () => {
    // The shape of WP Rocket's RocketLazyLoadScripts patch (seen on biomed.fi, 2026-12-08):
    // user-event listeners are saved for later unless the options carry isRocket.
    const init = `(() => { const orig = EventTarget.prototype.addEventListener; window.__held = 0;
      EventTarget.prototype.addEventListener = function (t, f, o) {
        if ((o && o.isRocket) || !['click', 'submit', 'keydown', 'mousedown', 'touchstart'].includes(t)) return orig.call(this, t, f, o);
        window.__held++; }; })();`;
    const ctx = await open('ok', ORIGIN, { init, html: contact() });
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@gmial.com');
    await page.press('input[name="your-email"]', 'Tab');
    const fix = page.locator('.fg-msg button').first();
    await expect.poll(() => fix.textContent()).toBe('jan@gmail.com');
    await page.fill('input[name="your-email"]', 'jan@localhost');
    await page.click('#send');
    await expect.poll(() => page.locator('input[name="your-email"] + .fg-msg').textContent()).toBe('Please enter an email address like name@example.com.');
    await page.waitForTimeout(300);
    expect(ctx.submitted).toHaveLength(0);
    // the suggestion button works too (a property handler, not a held-back listener)
    await page.fill('input[name="your-email"]', 'jan@gmial.com');
    await page.press('input[name="your-email"]', 'Tab');
    await expect.poll(() => fix.textContent()).toBe('jan@gmail.com');
    await fix.click();
    expect(await page.inputValue('input[name="your-email"]')).toBe('jan@gmail.com');
    await page.close();
  });

  it('problem 3b (Contact Form 7 on camping-ecologique.fr): a field cleared by page code without an input event still holds submit', async () => {
    const ctx = await open('ok', ORIGIN, { html: contact() });
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@localhost');
    await page.press('input[name="your-email"]', 'Tab');
    const msg = page.locator('input[name="your-email"] + .fg-msg');
    await expect.poll(() => msg.textContent()).toBe('Please enter an email address like name@example.com.');
    await page.evaluate(() => { (document.querySelector('input[name="your-email"]') as HTMLInputElement).value = ''; });
    await page.click('#send');
    await page.waitForTimeout(500);
    expect(ctx.submitted).toHaveLength(0);
    expect(await msg.textContent()).toBe('Please enter an email address like name@example.com.');
    await page.close();
  });

  it('country_code=NL,BE in the script URL: the phone goes with allowed_countries only, no explicit country', async () => {
    const html = contact()
      .replace(' data-formguard-country="NL"', '')
      .replace('/dist/formguard.min.js"', '/dist/formguard.min.js?country_code=nl,BE,xx"');
    const ctx = await open('ok', ORIGIN, { html });
    const { page } = ctx;
    await page.fill('input[name="your-tel"]', '0470 12 34 56');
    await page.press('input[name="your-tel"]', 'Tab');
    await expect.poll(() => ctx.apiBodies.length).toBeGreaterThan(0);
    const phone = JSON.parse(ctx.apiBodies[ctx.apiBodies.length - 1]).fields.find((f: { type: string }) => f.type === 'phone');
    expect(phone).toMatchObject({ value: '0470 12 34 56', allowed_countries: ['NL', 'BE'] });
    expect(phone).not.toHaveProperty('country');
    await page.close();
  });

  it('problem 4 (Contact Form 7 strips aria-*): the link between field and message comes back', async () => {
    const ctx = await open('ok', ORIGIN, { html: contact() });
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@localhost');
    await page.press('input[name="your-email"]', 'Tab');
    const email = page.locator('input[name="your-email"]');
    await expect.poll(() => email.getAttribute('aria-invalid')).toBe('true');
    const id = await email.getAttribute('aria-describedby');
    await page.evaluate(() => { const e = document.querySelector('input[name="your-email"]')!; e.removeAttribute('aria-describedby'); e.setAttribute('aria-invalid', 'false'); });
    await expect.poll(() => email.getAttribute('aria-invalid')).toBe('true');
    expect(await email.getAttribute('aria-describedby')).toBe(id);
    // one live region per form, filled after it was created empty
    await expect.poll(() => page.locator('#contact .fg-sr[aria-live=polite]').textContent()).toBe('Please enter an email address like name@example.com.');
    // and it stays visually hidden even under a site rule that repositions everything in the form
    await page.addStyleTag({ content: '#contact *{position:static;width:auto;height:auto}' });
    const r = await page.locator('#contact .fg-sr').evaluate((e) => e.getBoundingClientRect().toJSON());
    expect(r.width * r.height).toBeLessThanOrEqual(1);
    await page.close();
  });

  it('problem 7 (sportus.nl): a floated field in a font-size:0 container still gets a readable message under it', async () => {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      .inputs{font-size:0} .inputs input{float:left;width:300px;font-size:16px} .inputs span{float:right;font-size:12px}
      </style></head><body><form id="contact" action="/submitted" method="post"><div class="inputs">
      <input type="email" name="email"><span class="required">*</span></div><button type="submit" id="send">Send</button></form>
      <script src="/dist/formguard.min.js" data-site-key="fg_pub_e2etest" data-api="/api" async></script></body></html>`;
    const ctx = await open('ok', ORIGIN, { html });
    const { page } = ctx;
    await page.fill('input[name="email"]', 'jan@localhost');
    await page.press('input[name="email"]', 'Tab');
    await expect.poll(() => page.locator('.fg-msg').textContent()).toBe('Please enter an email address like name@example.com.');
    const box = (s: string) => page.locator(s).evaluate((e) => e.getBoundingClientRect().toJSON());
    const [m, input] = [await box('.fg-msg'), await box('input[name="email"]')];
    expect(m.top).toBeGreaterThanOrEqual(input.bottom - 1);
    expect(m.height).toBeGreaterThan(10);
    await page.close();
  });

  it('problem 2 (one-row newsletter bar, dark): the message sits below the row, readable, full width', async () => {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      .bar{background:#7a1020;padding:8px;font-size:0} form{display:flex;gap:8px;align-items:center} input{flex:1;font-size:16px} span{color:#fff;font-size:30px}
      </style></head><body><div class="bar"><form id="contact" action="/submitted" method="post">
      <input type="email" name="email" placeholder="Your email"><button type="submit" id="send">Subscribe</button></form></div>
      <script src="/dist/formguard.min.js" data-site-key="fg_pub_e2etest" data-api="/api" async></script></body></html>`;
    const ctx = await open('ok', ORIGIN, { html });
    const { page } = ctx;
    await page.fill('input[name="email"]', 'jan@localhost');
    await page.click('#send');
    const msg = page.locator('.fg-msg');
    await expect.poll(() => msg.textContent()).toBe('Please enter an email address like name@example.com.');
    const box = (s: string) => page.locator(s).evaluate((e) => e.getBoundingClientRect().toJSON());
    const [m, input, button] = [await box('.fg-msg'), await box('input[name="email"]'), await box('#send')];
    expect(m.top).toBeGreaterThanOrEqual(Math.max(input.bottom, button.bottom) - 1); // below the row
    expect(m.width).toBeGreaterThan(input.width); // not squeezed beside the field
    expect(m.height).toBeGreaterThan(10);
    expect(await msg.evaluate((e) => e.hasAttribute('data-fg-bg'))).toBe(true); // red on dark red: own background
    expect(ctx.submitted).toHaveLength(0);
    await page.close();
  });
});

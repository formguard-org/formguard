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

interface Ctx {
  page: Page;
  apiBodies: string[];
  otherRequests: Request[];
  submitted: string[];
}

async function open(apiMode: 'ok' | 'down' = 'ok', origin = ORIGIN): Promise<Ctx> {
  const page = await browser.newPage();
  const ctx: Ctx = { page, apiBodies: [], otherRequests: [], submitted: [] };
  page.on('request', (r) => {
    if (!r.url().endsWith('/submitted')) ctx.otherRequests.push(r);
  });
  await page.route(origin + '/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html', body: readFileSync(new URL('test/fixtures/contact.html', root)) });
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
          results: body.fields.map((f: { name: string; type: string }) => ({ name: f.name, type: f.type, status: 'valid', reasons: [], suggestion: null, details: {} })),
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

describe('e2e (Chromium)', () => {
  it('typo suggestion: click fixes the address', async () => {
    const { page } = await open();
    await page.fill('input[name="your-email"]', 'jan@gmial.com');
    await page.press('input[name="your-email"]', 'Tab');
    const btn = page.locator('.fg-msg button');
    await expect.poll(() => btn.textContent()).toBe('jan@gmail.com');
    expect(await page.locator('.fg-msg').textContent()).toBe('Did you mean jan@gmail.com?');
    await btn.click();
    expect(await page.inputValue('input[name="your-email"]')).toBe('jan@gmail.com');
    await expect.poll(() => page.locator('.fg-msg').first().textContent()).toBe('');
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

  it('API down: fails open, form still submits (no token)', async () => {
    const ctx = await open('down');
    const { page } = ctx;
    await page.fill('input[name="your-email"]', 'jan@example.com');
    await Promise.all([page.waitForURL(ORIGIN + '/submitted', { timeout: 6000 }), page.click('#send')]);
    expect(new URLSearchParams(ctx.submitted[0]).get('formguard_token')).toBe('');
    await page.close();
  });

  it('lazy chunks load only when a matching field exists', async () => {
    const ctx = await open();
    const urls = ctx.otherRequests.map((r) => new URL(r.url()).pathname);
    expect(urls).toContain('/dist/formguard.email.min.js');
    expect(urls).toContain('/dist/formguard.phone.min.js');
    const page = await browser.newPage();
    const loaded: string[] = [];
    page.on('request', (r) => loaded.push(new URL(r.url()).pathname));
    await page.route(ORIGIN + '/**', (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/') return route.fulfill({ contentType: 'text/html', body: '<form><input name="your-name" autocomplete="name"></form><script src="/dist/formguard.min.js" async></script>' });
      if (p.startsWith('/dist/')) return route.fulfill({ contentType: 'text/javascript', body: readFileSync(new URL('.' + p, root)) });
      return route.fulfill({ status: 404 });
    });
    await page.goto(ORIGIN + '/');
    await page.waitForTimeout(300);
    expect(loaded).not.toContain('/dist/formguard.email.min.js');
    expect(loaded).not.toContain('/dist/formguard.phone.min.js');
    await page.close();
    await ctx.page.close();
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
    // where Python accepts — the field is then checked locally only, never mis-hashed.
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

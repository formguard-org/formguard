// End-to-end test of the FormGuard plugin with Contact Form 7 on a real WordPress.
// Usage: BASE=http://127.0.0.1:PORT WP="wp --path=/path/to/wp" node cf7.e2e.js
// Needs: WordPress with CF7 + FormGuard active, CF7 form id FORM (default 4) on page PAGE
// (default 5) with fields your-name, your-email, your-tel, your-url, your-message; an admin
// user admin / ADMIN_PASS; outgoing mail disabled. See tests/e2e/README.md.
//
// FormGuard is connect-first: until an admin clicks "Switch on free protection" it checks
// nothing. The suite tests that inactive state, the welcome screen and the one notice, then
// clicks the button (no site key, no registration: it only switches the checks on). The plugin
// has no checks of its own (v2 contract §5): it blocks only on a signed API verdict. The e2e
// API base is a dead port, so nothing leaves the machine; where a step needs an API answer,
// Playwright answers the browser's /v1/check call itself with a verdict token signed by a
// scratch key whose public half sits in the plugin's key cache. Without a verdict everything
// passes (fail open). The real API is tests/integration/run.sh.
'use strict';
let pw;
try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const { chromium } = pw;
const { execSync } = require('child_process');
const assert = require('assert');

const BASE = process.env.BASE;
const WP = process.env.WP;
const FORM = process.env.FORM || '4';
const PAGE = process.env.PAGE || '5';
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin-pass-123';
// The browser script and its lazy chunks. The core script is served with ?ver=…, which a
// plain '**/formguard*.js' glob does not match (it only blocked the chunks).
const SCRIPT = /\/formguard[^/]*\.js(\?.*)?$/;
const wp = (cmd) => execSync(`${WP} ${cmd}`, { encoding: 'utf8' }).trim();
// Switched on long ago (so mode "auto" is past its monitor period), notice already seen.
const connected = () => wp(`eval 'update_option("formguard_enabled", 1); update_option("formguard_connected_at", time() - 30 * DAY_IN_SECONDS, false); delete_option("formguard_monitor_notice");'`);
const disconnect = () => wp(`eval 'delete_option("formguard_enabled"); delete_option("formguard_connect_snooze");'`);
// A click as a DOM event: Playwright's actionability wait (two stable animation frames) times
// out on a heavily loaded box, while the click itself is all these steps need.
const tap = (page, sel) => page.locator(sel).first().dispatchEvent('click');
const fgNotices = (page) => page.$$eval('.notice, .updated, .error', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((t) => /formguard/i.test(t)));
const setMode = (mode) => wp(`eval 'FormGuard\\WP\\Options::update(array("mode" => "${mode}"));'`);
// Sign a v2 verdict token with a scratch Ed25519 key and put its public key in the plugin's
// 24 h key cache, exactly as the cache holds keys.json. fields: [name, type, value, status, reasons].
const mint = (fields, extra = {}) => wp(`eval '
  $kp = sodium_crypto_sign_seed_keypair(str_repeat("k", 32));
  set_transient("formguard_keys", array("e2e" => FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_publickey($kp))), DAY_IN_SECONDS);
  $f = array();
  foreach (json_decode(base64_decode("${Buffer.from(JSON.stringify(fields)).toString('base64')}"), true) as $x) {
    $f[] = array("n" => $x[0], "t" => $x[1], "h" => FormGuard\\Sdk\\Hash::forField($x[1], $x[2]), "s" => $x[3], "r" => $x[4]) + ($x[1] === "email" ? array("d" => FormGuard\\Sdk\\Email::canonicalize($x[2])["domain"]) : array());
  }
  $x = json_decode(base64_decode("${Buffer.from(JSON.stringify(extra)).toString('base64')}"), true) ?: array();
  $p = array_merge(array("v" => 2, "kid" => "e2e", "sd" => FormGuard\\WP\\Options::site_domain(), "iat" => time(), "exp" => time() + 1800, "f" => $f), $x);
  $j = wp_json_encode($p);
  echo FormGuard\\Sdk\\Base64Url::encode($j) . "." . FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_detached($j, sodium_crypto_sign_secretkey($kp)));'`);
const logRows = () => JSON.parse(wp(`eval 'global $wpdb; echo wp_json_encode($wpdb->get_results("SELECT action, masked, email_domain, reasons, integration, form_id FROM {$wpdb->prefix}formguard_log ORDER BY id", ARRAY_A));'`));

let passed = 0;
const results = [];
async function step(name, fn) {
  try {
    await fn();
    passed++;
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message}`);
    // E2E_SHOTS=<dir>: a screenshot of the page at each failure, for diagnosis.
    if (process.env.E2E_SHOTS && global.fgPage) {
      await global.fgPage.screenshot({ path: `${process.env.E2E_SHOTS}/fail-${results.length}.png`, fullPage: true, timeout: 5000 }).catch(() => {});
    }
  }
}

async function submitInBrowser(page, values, { blockWidget }) {
  await page.unroute(SCRIPT).catch(() => {});
  if (blockWidget) await page.route(SCRIPT, (r) => r.abort());
  await page.goto(`${BASE}/?page_id=${PAGE}`);
  for (const [k, v] of Object.entries(values)) await page.fill(`[name="${k}"]`, v);
  const resp = page.waitForResponse((r) => r.url().includes('contact-form-7') && r.request().method() === 'POST', { timeout: 60000 }).catch((e) => e);
  await tap(page, 'form.wpcf7-form [type=submit]');
  const r = await resp;
  if (r instanceof Error) {
    const text = await page.textContent('form.wpcf7-form').catch(() => '');
    throw new Error(`no CF7 submit response (${page.url()}): ${String(text).replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  const json = await r.json();
  await page.waitForFunction(() => {
    const f = document.querySelector('form.wpcf7-form');
    return f && !f.classList.contains('submitting');
  }, null, { polling: 250 }); // interval polling: animation frames stall on a loaded box
  return json;
}

async function directPost(request, fields) {
  // What a bot does: no browser, no script, no token. Same endpoint CF7's own JS uses.
  const html = await (await request.get(`${BASE}/?page_id=${PAGE}`)).text();
  const hidden = {};
  for (const m of html.matchAll(/<input type="hidden" name="(_wpcf7[^"]*)" value="([^"]*)"/g)) hidden[m[1]] = m[2];
  const res = await request.post(`${BASE}/?rest_route=/contact-form-7/v1/contact-forms/${FORM}/feedback`, {
    multipart: { ...hidden, ...fields },
  });
  return res.json();
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  // A loaded shared dev box serves a wp-admin page in several seconds: generous timeouts.
  page.setDefaultTimeout(60000);
  global.fgPage = page;
  page.setDefaultNavigationTimeout(60000);
  const external = [];
  const leaked = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    // Core admin avatars come from Gravatar; that is WordPress, not FormGuard.
    // blob:/data: URLs are local to the browser.
    if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1' && !u.hostname.endsWith('gravatar.com')) external.push(r.url());
    // The full address may only travel to this site (the form submission itself).
    if (u.hostname !== '127.0.0.1' && (r.url() + (r.postData() || '')).includes('mailinator')) leaked.push(r.url());
  });
  wp('db query "TRUNCATE wp_formguard_log"');
  // A v1 scratch site may still hold a stored site key: v2 has none, so remove it before
  // asserting that connecting creates none.
  wp(`eval '$o = get_option(FormGuard\\WP\\Options::KEY); if (is_array($o)) { unset($o["site_key"]); update_option(FormGuard\\WP\\Options::KEY, $o); }'`);

  disconnect();
  setMode('active');

  await step('not connected: no script on the form page, nothing checked server-side, nothing logged', async () => {
    const withForm = await (await page.request.get(`${BASE}/?page_id=${PAGE}`)).text();
    assert.doesNotMatch(withForm, /formguard/i);
    const json = await directPost(page.request, { 'your-name': 'Bot', 'your-email': 'bot@mailinator.com', 'your-message': 'buy now' });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    assert.deepStrictEqual(logRows(), []);
  });

  await step('activating the plugin in wp-admin opens the welcome screen once: what is sent, the button, "Not now"', async () => {
    await page.goto(`${BASE}/wp-login.php`);
    await page.fill('#user_login', 'admin');
    await page.fill('#user_pass', ADMIN_PASS);
    await tap(page, '#wp-submit');
    await page.waitForURL(/wp-admin/);
    wp('plugin deactivate formguard --quiet');
    await page.goto(`${BASE}/wp-admin/plugins.php`);
    await Promise.all([
      page.waitForURL(/page=formguard&welcome=1/, { timeout: 60000 }),
      tap(page, 'tr[data-plugin="formguard/formguard.php"] .activate a'),
    ]);
    const t = (await page.textContent('.formguard-welcome')).replace(/\s+/g, ' ');
    assert.match(t, /FormGuard is off until you switch it on\./);
    assert.match(t, /never the address itself/);
    assert.match(t, /Never sent: names, message text, passwords and payment fields\./);
    assert.ok(await page.$('.formguard-welcome a[href="https://formguard.org/privacy"]'));
    assert.ok(await page.$('.formguard-welcome a[href="https://formguard.org/data"]'));
    assert.ok(await page.$('.formguard-welcome form input[name=action][value=formguard_connect]'));
    assert.strictEqual((await page.getAttribute('.formguard-welcome form [type=submit]', 'value')).trim(), 'Switch on free protection');
    assert.strictEqual(wp('option get formguard_welcome_redirect 2>/dev/null || true'), '', 'the redirect is used up');
    await tap(page, 'a.formguard-not-now');
    await page.waitForURL(/plugins\.php/);
    assert.doesNotMatch(page.url(), /welcome/);
  });

  await step('WP-CLI activation sets no welcome redirect', async () => {
    wp('plugin deactivate formguard --quiet');
    wp('plugin activate formguard --quiet');
    assert.strictEqual(wp('option get formguard_welcome_redirect 2>/dev/null || true'), '');
  });

  await step('not connected: exactly one notice on Dashboard and Plugins (with the button), none elsewhere; settings page says inactive', async () => {
    for (const url of ['/wp-admin/', '/wp-admin/plugins.php']) {
      await page.goto(BASE + url);
      const notes = await fgNotices(page);
      assert.strictEqual(notes.length, 1, `${url}: ${JSON.stringify(notes)}`);
      assert.match(notes[0], /FormGuard is off until you switch it on/);
      assert.ok(await page.$('.formguard-connect-notice form input[name=action][value=formguard_connect]'));
    }
    await page.goto(`${BASE}/wp-admin/edit.php`);
    assert.deepStrictEqual(await fgNotices(page), []);
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard`);
    assert.match(await page.textContent('.formguard-inactive'), /FormGuard is off until you switch it on\./);
    assert.ok(await page.$('form input[name=action][value=formguard_connect]'));
    // "Dismiss for 7 days"
    await page.goto(`${BASE}/wp-admin/`);
    await page.goto(await page.locator('.formguard-connect-notice a:has-text("Dismiss for 7 days")').first().getAttribute('href'));
    await page.goto(`${BASE}/wp-admin/plugins.php`);
    assert.deepStrictEqual(await fgNotices(page), []);
    const until = Number(wp('option get formguard_connect_snooze'));
    assert.ok(until > Date.now() / 1000 + 6.9 * 86400 && until <= Date.now() / 1000 + 7 * 86400 + 60, String(until));
    wp('option delete formguard_connect_snooze');
  });

  await step('"Switch on free protection" switches FormGuard on: no registration, no key, then the monitor notice', async () => {
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard`);
    await Promise.all([
      page.waitForURL(/fg_msg=connected/, { timeout: 60000 }),
      tap(page, 'form:has(input[name=action][value=formguard_connect]) [type=submit]'),
    ]);
    assert.match(await page.textContent('.wrap'), /Switched on\. FormGuard checks your forms through the FormGuard API, for 127\.0\.0\.1\./);
    assert.strictEqual(wp('option get formguard_enabled'), '1');
    assert.strictEqual(wp('eval \'echo array_key_exists("site_key", (array) get_option(FormGuard\\WP\\Options::KEY)) ? "yes" : "no";\''), 'no', 'no site key');
    await ctx.clearCookies();
  });

  connected();

  await step('connected: script loads only on the form page, with config, from the plugin directory', async () => {
    const withForm = await (await page.request.get(`${BASE}/?page_id=${PAGE}`)).text();
    assert.match(withForm, /wp-content\/plugins\/formguard\/assets\/js\/formguard\.min\.js/);
    assert.match(withForm, /window\.formguard = \{"api":"http:\\\/\\\/127\.0\.0\.1:9"/);
    assert.doesNotMatch(withForm, /siteKey|fg_pub_/, 'no site key anywhere');
    const plain = await (await page.request.get(`${BASE}/?page_id=6`)).text();
    assert.doesNotMatch(plain, /formguard/);
  });

  setMode('active');

  await step('no verdict (script blocked, API unreachable): the submission passes and nothing is logged (fail open, no local checks)', async () => {
    const before = logRows().length;
    const json = await submitInBrowser(page, { 'your-name': 'John', 'your-email': 'john@gmial.com', 'your-tel': '+999 1234567', 'your-url': 'http://192.168.1.1/' }, { blockWidget: true });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    assert.strictEqual(logRows().length, before);
  });

  await step('direct POST without browser or token is accepted (fail open); the server calls no API', async () => {
    const json = await directPost(page.request, { 'your-name': 'Bot', 'your-email': 'bot@mailinator.com', 'your-message': 'buy now' });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
  });

  await step('direct POST with a forged token is treated as no token (accepted)', async () => {
    const json = await directPost(page.request, { 'your-name': 'Bot', 'your-email': 'bot@mailinator.com', formguard_token: 'eyJ2IjoyfQ.AAAA' });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
  });

  await step('API verdicts in the token: disposable address, bad phone and private URL each get their own CF7 inline error', async () => {
    const values = { 'your-email': 'john@mailinator.com', 'your-tel': '+999 1234567', 'your-url': 'http://192.168.1.1/' };
    const tok = mint([
      ['your-email', 'email', values['your-email'], 'invalid', ['disposable']],
      ['your-tel', 'phone', values['your-tel'], 'invalid', ['unparseable']],
      ['your-url', 'url', values['your-url'], 'invalid', ['private_address']],
    ]);
    const json = await directPost(page.request, { 'your-name': 'John', ...values, formguard_token: tok });
    assert.strictEqual(json.status, 'validation_failed', JSON.stringify(json));
    const tips = json.invalid_fields.map((f) => f.field + ': ' + f.message);
    assert.ok(tips.some((t) => t.startsWith('your-email: This looks like a temporary inbox')), tips.join(' | '));
    assert.ok(tips.some((t) => t.startsWith('your-tel: Please check this phone number')), tips.join(' | '));
    assert.ok(tips.some((t) => t.startsWith('your-url: Please enter a public web address')), tips.join(' | '));
  });

  await step('signed verdict tokens: "valid" passes; changed value, wrong site and expired token are ignored (fail open)', async () => {
    let tok = mint([['your-email', 'email', 'jane@example.com', 'valid', []], ['your-tel', 'phone', '+31 6 12345678', 'valid', []]]);
    let json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@example.com', 'your-tel': '+31 6 12345678', formguard_token: tok });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    const bad = [['your-email', 'email', 'jane@example.com', 'invalid', ['no_mx']]];
    tok = mint(bad);
    json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'Jane@Example.com', formguard_token: tok });
    assert.strictEqual(json.status, 'validation_failed', 'the same address, other case: still bound');
    assert.match(json.invalid_fields[0].message, /can’t receive email/);
    json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@mailinator.com', formguard_token: tok });
    assert.strictEqual(json.status, 'mail_sent', 'a verdict for another value is no verdict');
    json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@example.com', formguard_token: mint(bad, { sd: 'other.example' }) });
    assert.strictEqual(json.status, 'mail_sent', 'another site\'s token is ignored');
    json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@example.com', formguard_token: mint(bad, { iat: 1000, exp: 2000 }) });
    assert.strictEqual(json.status, 'mail_sent', 'an expired token is ignored');
  });

  await step('real browser script with an API answer: typo suggestion shown, then the corrected address submits with its token', async () => {
    await page.unroute(SCRIPT).catch(() => {});
    const seen = [];
    // Minted up front: the script gives the API 2.5 s, a WP-CLI call can take longer here.
    const typoToken = mint([['your-email', 'email', 'john@gmial.com', 'risky', ['typo_suspected']]]);
    const goodToken = mint([['your-email', 'email', 'john@gmail.com', 'valid', []]]);
    await page.route('http://127.0.0.1:9/v1/check', async (route) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = JSON.parse(route.request().postData() || '{}');
      seen.push(body);
      const typo = (body.fields || []).some((f) => f.type === 'email' && f.domain === 'gmial.com');
      const results = (body.fields || []).map((f) => ({
        name: f.name, type: f.type, status: f.domain === 'gmial.com' ? 'risky' : 'valid',
        reasons: f.domain === 'gmial.com' ? ['typo_suspected'] : [], suggestion: f.domain === 'gmial.com' ? 'gmail.com' : null,
      }));
      const token = typo ? typoToken : goodToken;
      await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ results, token, expires_in: 1800 }) });
    });
    try {
      await page.goto(`${BASE}/?page_id=${PAGE}`);
      await page.fill('[name="your-name"]', 'Jan');
      await page.fill('[name="your-email"]', 'john@gmial.com');
      await page.locator('[name="your-message"]').focus();
      await page.waitForFunction(() => /john@gmail\.com/.test(document.querySelector('form.wpcf7-form').textContent), null, { timeout: 30000, polling: 250 });
      const sent = JSON.stringify(seen);
      assert.ok(seen.length > 0, 'the script called the API');
      assert.ok(!sent.includes('john@gmial.com'), 'the full address is never sent');
      assert.ok(!sent.includes('Jan"'), 'names are not sent');
      await page.fill('[name="your-email"]', 'john@gmail.com');
      await page.locator('[name="your-message"]').focus();
      await page.waitForFunction(() => {
        const t = document.querySelector('input[name=formguard_token]');
        return t && t.value;
      }, null, { timeout: 30000, polling: 250 });
      const resp = page.waitForResponse((r) => r.url().includes('contact-form-7') && r.request().method() === 'POST', { timeout: 60000 });
      await tap(page, 'form.wpcf7-form [type=submit]');
      const json = await (await resp).json();
      assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    } finally {
      await page.unroute('http://127.0.0.1:9/v1/check').catch(() => {});
    }
  });

  await step('monitor mode lets a submission with a blocking verdict through and logs "would block"', async () => {
    setMode('monitor');
    const tok = mint([['your-email', 'email', 'kim.example@mailinator.com', 'invalid', ['disposable']]]);
    const json = await directPost(page.request, { 'your-name': 'Kim', 'your-email': 'kim.example@mailinator.com', 'your-message': 'hi', formguard_token: tok });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    const rows = logRows();
    const last = rows[rows.length - 1];
    assert.strictEqual(last.action, 'would_block');
    assert.strictEqual(last.masked, 'k***@mailinator.com');
    assert.strictEqual(last.email_domain, 'mailinator.com');
    assert.strictEqual(last.integration, 'cf7');
    assert.strictEqual(last.form_id, FORM);
    assert.ok(!JSON.stringify(rows).includes('kim.example@'), 'full address must not be stored');
    setMode('active');
  });

  await step('admin: after connecting, exactly one FormGuard notice (monitor mode), dismiss removes it for good', async () => {
    await page.goto(`${BASE}/wp-login.php`);
    await page.fill('#user_login', 'admin');
    await page.fill('#user_pass', ADMIN_PASS);
    await tap(page, '#wp-submit');
    await page.waitForURL(/wp-admin/);
    wp('option update formguard_monitor_notice 1');
    wp('option update formguard_connected_at ' + Math.floor(Date.now() / 1000)); // first connection: today
    setMode('auto');
    for (const url of ['/wp-admin/', '/wp-admin/plugins.php']) {
      await page.goto(BASE + url);
      const notes = await page.$$eval('.notice, .updated, .error', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((t) => /formguard/i.test(t)));
      assert.strictEqual(notes.length, 1, `${url}: ${JSON.stringify(notes)}`);
      assert.match(notes[0], /monitor mode/);
    }
    await page.goto(`${BASE}/wp-admin/index.php`);
    // Other admin screens: nothing at all from FormGuard.
    await page.goto(`${BASE}/wp-admin/edit.php`);
    assert.strictEqual(await page.$$eval('.notice', (els) => els.filter((e) => /formguard/i.test(e.textContent)).length), 0);
    await page.goto(`${BASE}/wp-admin/`);
    await page.goto(await page.locator('.notice a:has-text("Dismiss")').first().getAttribute('href'));
    await page.goto(`${BASE}/wp-admin/`);
    assert.strictEqual(await page.$$eval('.notice', (els) => els.filter((e) => /formguard/i.test(e.textContent)).length), 0);
    // no dashboard widget, no admin-bar item
    assert.strictEqual(await page.$$eval('[id*="formguard"]', (els) => els.filter((e) => e.closest('#dashboard-widgets, #wpadminbar')).length), 0);
    setMode('active');
  });

  await step('admin log screen shows the entry with a masked address and a human explanation', async () => {
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard&tab=log`);
    const body = await page.textContent('.formguard-log');
    assert.match(body, /k\*\*\*@mailinator\.com/);
    assert.match(body, /Would block \(monitor mode\)/);
    assert.match(body, /Disposable \(throw-away\) email provider/);
    assert.doesNotMatch(body, /kim\.example@/);
  });

  await step('"Allow all of mailinator.com" fixes the false positive in one click', async () => {
    await Promise.all([
      page.waitForURL(/fg_msg=allowed/),
      page.locator('.formguard-log tr:has-text("k***@mailinator.com") input[type=submit][value^="Allow all of"]').first().evaluate((b) => b.form.submit()),
    ]);
    const tok = mint([['your-email', 'email', 'kim@mailinator.com', 'invalid', ['disposable']]]);
    const json = await directPost(page.request, { 'your-name': 'Kim', 'your-email': 'kim@mailinator.com', formguard_token: tok });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    wp(`eval 'FormGuard\\WP\\Options::update(array("allow_domains" => ""));'`);
  });

  await step('settings page (connected) shows the domain and Switch off; no switch-on button or notice', async () => {
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard`);
    const t = await page.textContent('.wrap');
    assert.match(t, /Switched on\. FormGuard checks your forms through the FormGuard API/);
    assert.ok(await page.$('form input[name=action][value=formguard_disconnect]'));
    assert.strictEqual(await page.$('form input[name=action][value=formguard_connect]'), null);
    // the welcome URL shows the settings once connected
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard&welcome=1`);
    assert.strictEqual(await page.$('.formguard-welcome'), null);
  });

  await step('Switch off in the settings returns to the inactive state (no script, no server-side check)', async () => {
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard`);
    await Promise.all([
      page.waitForURL(/fg_msg=disconnected/, { timeout: 60000 }),
      tap(page, 'form:has(input[name=action][value=formguard_disconnect]) [type=submit]'),
    ]);
    assert.match(await page.textContent('.wrap'), /FormGuard is off until you switch it on/);
    wp('eval \'delete_transient("formguard_keys");\'');
    const html = await (await page.request.get(`${BASE}/?page_id=${PAGE}`)).text();
    assert.doesNotMatch(html, /formguard/i);
    const json = await directPost(page.request, { 'your-name': 'Bot', 'your-email': 'bot2@mailinator.com' });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
  });

  await step('no request ever left this site (the API base is a dead local port)', async () => {
    assert.deepStrictEqual(external, []);
    assert.deepStrictEqual(leaked, []);
  });

  await browser.close();
  disconnect(); // leave the scratch site as setup-wp.sh made it: not connected
  console.log(results.join('\n'));
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();

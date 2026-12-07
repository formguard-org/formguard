// End-to-end test of the FormGuard plugin with Contact Form 7 on a real WordPress.
// Usage: BASE=http://127.0.0.1:PORT WP="wp --path=/path/to/wp" node cf7.e2e.js
// Needs: WordPress with CF7 + FormGuard active, CF7 form id FORM (default 4) on page PAGE
// (default 5) with fields your-name, your-email, your-tel, your-url, your-message; an admin
// user admin / ADMIN_PASS; outgoing mail disabled. See tests/e2e/README.md.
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
const setMode = (mode) => wp(`eval 'FormGuard\\WP\\Options::update(array("mode" => "${mode}"));'`);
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
  }
}

async function submitInBrowser(page, values, { blockWidget }) {
  await page.unroute(SCRIPT).catch(() => {});
  if (blockWidget) await page.route(SCRIPT, (r) => r.abort());
  await page.goto(`${BASE}/?page_id=${PAGE}`);
  for (const [k, v] of Object.entries(values)) await page.fill(`[name="${k}"]`, v);
  const resp = page.waitForResponse((r) => r.url().includes('contact-form-7') && r.request().method() === 'POST', { timeout: 15000 });
  await page.click('input[type=submit], button[type=submit]');
  const json = await (await resp).json();
  await page.waitForFunction(() => {
    const f = document.querySelector('form.wpcf7-form');
    return f && !f.classList.contains('submitting');
  });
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
  const external = [];
  const leaked = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    // Core admin avatars come from Gravatar; that is WordPress, not FormGuard.
    if (u.hostname !== '127.0.0.1' && !u.hostname.endsWith('gravatar.com')) external.push(r.url());
    // The full address may only travel to this site (the form submission itself).
    if (u.hostname !== '127.0.0.1' && (r.url() + (r.postData() || '')).includes('mailinator')) leaked.push(r.url());
  });
  wp('db query "TRUNCATE wp_formguard_log"');

  await step('script loads only on the form page, with config, from the plugin directory', async () => {
    const withForm = await (await page.request.get(`${BASE}/?page_id=${PAGE}`)).text();
    assert.match(withForm, /wp-content\/plugins\/formguard\/assets\/js\/formguard\.min\.js/);
    assert.match(withForm, /window\.formguard = \{"siteKey":"","api":""/);
    const plain = await (await page.request.get(`${BASE}/?page_id=6`)).text();
    assert.doesNotMatch(plain, /formguard/);
  });

  setMode('active');

  await step('server side: typo shows CF7 native inline error with our suggestion (script blocked)', async () => {
    const json = await submitInBrowser(page, { 'your-name': 'Jan', 'your-email': 'jan@gmial.com', 'your-message': 'hello' }, { blockWidget: true });
    assert.strictEqual(json.status, 'validation_failed');
    const tip = await page.textContent('[data-name="your-email"] .wpcf7-not-valid-tip');
    assert.strictEqual(tip.trim(), 'Did you mean jan@gmail.com?');
  });

  // Values that pass CF7's own client-side rules (it already rejects "call me" or javascript:
  // URLs itself) but fail FormGuard's server-side checks.
  await step('server side: disposable address, unknown calling code and private-network URL each get their own inline error', async () => {
    const json = await submitInBrowser(page, { 'your-name': 'Jan', 'your-email': 'jan@mailinator.com', 'your-tel': '+999 1234567', 'your-url': 'http://192.168.1.1/' }, { blockWidget: true });
    assert.strictEqual(json.status, 'validation_failed');
    const tips = await page.$$eval('.wpcf7-not-valid-tip', (els) => els.map((e) => e.closest('[data-name]').dataset.name + ': ' + e.textContent.trim()));
    assert.ok(tips.some((t) => t.startsWith('your-email: This looks like a temporary inbox')), tips.join(' | '));
    assert.ok(tips.some((t) => t.startsWith('your-tel: Please check this phone number')), tips.join(' | '));
    assert.ok(tips.some((t) => t.startsWith('your-url: Please enter a public web address')), tips.join(' | '));
  });

  await step('valid submission passes (script blocked)', async () => {
    const json = await submitInBrowser(page, { 'your-name': 'Jan', 'your-email': 'jan.jansen@example.com', 'your-tel': '+31 6 12345678', 'your-url': 'example.org' }, { blockWidget: true });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
  });

  await step('with the real browser script: typo is caught before/at submit and the visitor sees a fixable message', async () => {
    await page.unroute(SCRIPT).catch(() => {});
    await page.goto(`${BASE}/?page_id=${PAGE}`);
    await page.fill('[name="your-name"]', 'Jan');
    await page.fill('[name="your-email"]', 'jan@gmial.com');
    await page.click('[name="your-message"]');
    await page.waitForTimeout(800);
    await page.click('input[type=submit], button[type=submit]');
    await page.waitForTimeout(2500);
    const text = await page.textContent('form.wpcf7-form');
    assert.match(text, /jan@gmail\.com/);
  });

  await step('direct POST without browser or token is still rejected server-side', async () => {
    const json = await directPost(page.request, { 'your-name': 'Bot', 'your-email': 'bot@mailinator.com', 'your-message': 'buy now' });
    assert.strictEqual(json.status, 'validation_failed', JSON.stringify(json));
    const f = json.invalid_fields.find((x) => x.field === 'your-email');
    assert.ok(f && /temporary inbox/.test(f.message), JSON.stringify(json.invalid_fields));
  });

  await step('direct POST with a forged token is treated as no token (fail open: local checks still reject)', async () => {
    const json = await directPost(page.request, { 'your-name': 'Bot', 'your-email': 'bot@mailinator.com', formguard_token: 'eyJ2IjoxfQ.AAAA' });
    assert.strictEqual(json.status, 'validation_failed');
  });

  await step('monitor mode lets the same submission through and logs "would block"', async () => {
    setMode('monitor');
    const json = await directPost(page.request, { 'your-name': 'Kim', 'your-email': 'kim.example@mailinator.com', 'your-message': 'hi' });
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

  await step('admin: activation shows exactly one FormGuard notice (monitor mode), dismiss removes it for good', async () => {
    await page.goto(`${BASE}/wp-login.php`);
    await page.fill('#user_login', 'admin');
    await page.fill('#user_pass', ADMIN_PASS);
    await page.click('#wp-submit');
    await page.waitForURL(/wp-admin/);
    wp('option update formguard_monitor_notice 1');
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
    await page.click('.notice a:has-text("Dismiss")');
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
    const json = await directPost(page.request, { 'your-name': 'Kim', 'your-email': 'kim@mailinator.com' });
    assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
    wp(`eval 'FormGuard\\WP\\Options::update(array("allow_domains" => ""));'`);
  });

  await step('settings page renders, says what is sent, and Connect is the only API trigger', async () => {
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard`);
    const t = await page.textContent('.wrap');
    assert.match(t, /never the address itself/);
    assert.match(t, /Message text, passwords and payment fields are never sent/);
    assert.ok(await page.$('form input[name=action][value=formguard_connect]'));
  });

  // Verdict tokens on the real install. No API runs here: a scratch Ed25519 key signs the
  // tokens and its public key is placed in the plugin's 24 h key cache, exactly as the
  // cache holds keys.json (protocol v1 §6). Nothing about the key leaves this test.
  await step('signed verdict tokens: API "invalid" blocks, "valid" passes, changed value and wrong site fall back to local', async () => {
    const mint = (fields, extra = {}) => wp(`eval '
      $kp = sodium_crypto_sign_seed_keypair(str_repeat("k", 32));
      set_transient("formguard_keys", array("e2e" => FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_publickey($kp))), DAY_IN_SECONDS);
      $f = array();
      foreach (json_decode(base64_decode("${Buffer.from(JSON.stringify(fields)).toString('base64')}"), true) as $x) {
        $f[] = array("n" => $x[0], "t" => $x[1], "h" => FormGuard\\Sdk\\Hash::forField($x[1], $x[2]), "s" => $x[3], "r" => $x[4]);
      }
      $p = array_merge(array("v" => 1, "kid" => "e2e", "sk" => "fg_pub_e2etest", "iat" => time(), "exp" => time() + 1800, "f" => $f),
        json_decode(base64_decode("${Buffer.from(JSON.stringify(extra)).toString('base64')}"), true) ?: array());
      $j = wp_json_encode($p);
      echo FormGuard\\Sdk\\Base64Url::encode($j) . "." . FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_detached($j, sodium_crypto_sign_secretkey($kp)));'`);
    wp(`eval 'FormGuard\\WP\\Options::update(array("site_key" => "fg_pub_e2etest"));'`);
    try {
      let tok = mint([['your-email', 'email', 'Jane.Doe@Example.com', 'invalid', ['no_mx']]]);
      let json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'Jane.Doe@Example.com', formguard_token: tok });
      assert.strictEqual(json.status, 'validation_failed', JSON.stringify(json));
      assert.match(json.invalid_fields[0].message, /can’t receive email/);
      tok = mint([['your-email', 'email', 'jane@example.com', 'valid', []], ['your-tel', 'phone', '+31 6 12345678', 'valid', []]]);
      json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@example.com', 'your-tel': '+31 6 12345678', formguard_token: tok });
      assert.strictEqual(json.status, 'mail_sent', JSON.stringify(json));
      // token for a good address, submitted with a disposable one: binding fails, local check rejects
      json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@mailinator.com', formguard_token: tok });
      assert.strictEqual(json.status, 'validation_failed');
      // token for another site's key: ignored, local checks decide (a no_mx verdict is not applied)
      tok = mint([['your-email', 'email', 'jane@example.com', 'invalid', ['no_mx']]], { sk: 'fg_pub_other' });
      json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@example.com', formguard_token: tok });
      assert.strictEqual(json.status, 'mail_sent');
      // fail closed: no token at all -> fixable "submit again" message
      wp(`eval 'FormGuard\\WP\\Options::update(array("fail_mode" => "closed"));'`);
      json = await directPost(page.request, { 'your-name': 'Jane', 'your-email': 'jane@example.com' });
      assert.strictEqual(json.status, 'validation_failed');
      assert.match(json.invalid_fields[0].message, /submit again/);
    } finally {
      wp(`eval 'FormGuard\\WP\\Options::update(array("site_key" => "", "fail_mode" => "open")); delete_transient("formguard_keys");'`);
    }
  });

  await step('no request ever left this site (no site key: zero API traffic)', async () => {
    assert.deepStrictEqual(external, []);
    assert.deepStrictEqual(leaked, []);
  });

  await browser.close();
  console.log(results.join('\n'));
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();

// End-to-end checks for Fluent Forms, Forminator, Ninja Forms and Formidable (free versions)
// on a real WordPress. For each: a mistyped email shows the form plugin's own inline field
// error with FormGuard's message (browser script blocked, so the server path is tested), a
// valid submission passes, and a direct POST with a disposable address (what a bot does: no
// browser, no script, no token) is rejected server-side. Plus the browser script's own
// message on a live form and the per-form opt-out marker.
//
// Usage (see README.md):
//   eval "$(DIR=… tests/e2e/setup-formbuilders.sh | tail -1 | tr ' ' '\n' | sed 's/^/export /')"
//   BASE=… WP="wp --path=…" node tests/e2e/formbuilders.e2e.js
'use strict';
let pw;
try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const { execSync } = require('child_process');
const assert = require('assert');

const BASE = process.env.BASE;
const WP = process.env.WP;
const { FF_PAGE, FMN_PAGE, NF_PAGE, FRM_PAGE, FMN_FORM } = process.env;
const wp = (cmd) => execSync(`${WP} ${cmd}`, { encoding: 'utf8' }).trim();
const settings = (php) => wp(`eval 'FormGuard\\WP\\Options::update(array(${php}));'`);
const TYPO = /Did you mean jan@gmail\.com\?/;
const DISPOSABLE = /temporary inbox/;
const SCRIPT = /\/formguard[^/]*\.js(\?.*)?$/; // the browser script and its lazy chunks

let passed = 0;
const results = [];
async function step(name, fn) {
  try { await fn(); passed++; results.push(`PASS ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`); }
}

/** A fresh page; the FormGuard browser script is blocked unless withScript. */
async function open(browser, pageId, withScript = false) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  // The core script is served with ?ver=…, so a plain '**/formguard*.js' glob would miss it.
  if (!withScript) await page.route(SCRIPT, (r) => r.abort());
  await page.goto(`${BASE}/?page_id=${pageId}`);
  return { ctx, page };
}

/** Hidden inputs of the first form on a page, as name => value. */
function hiddenInputs(html) {
  const out = {};
  for (const m of html.matchAll(/<input\b[^>]*>/g)) {
    const tag = m[0];
    if (!/type=["']hidden["']/.test(tag)) continue;
    const name = /name=["']([^"']+)["']/.exec(tag);
    const value = /value=["']([^"']*)["']/.exec(tag);
    if (name) out[name[1]] = value ? value[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"') : '';
  }
  return out;
}

/** Put a token into the form the way the browser script does (hidden formguard_token). */
async function inject(page, formSel, token) {
  if (!token) return;
  await page.$eval(formSel, (f, t) => {
    const i = document.createElement('input');
    i.type = 'hidden'; i.name = 'formguard_token'; i.value = t;
    f.appendChild(i);
  }, token);
}

// Verdict tokens without an API: a scratch Ed25519 key signs them and its public key goes
// into the plugin's key cache, exactly as the cache holds keys.json (same as cf7.e2e.js).
function mint(fields) {
  return wp(`eval '
    $kp = sodium_crypto_sign_seed_keypair(str_repeat("k", 32));
    set_transient("formguard_keys", array("e2e" => FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_publickey($kp))), DAY_IN_SECONDS);
    $f = array();
    foreach (json_decode(base64_decode("${Buffer.from(JSON.stringify(fields)).toString('base64')}"), true) as $x) {
      $f[] = array("n" => $x[0], "t" => $x[1], "h" => FormGuard\\Sdk\\Hash::forField($x[1], $x[2]), "s" => $x[3], "r" => $x[4]);
    }
    $j = wp_json_encode(array("v" => 1, "kid" => "e2e", "sk" => "fg_pub_e2etest", "iat" => time(), "exp" => time() + 1800, "f" => $f));
    echo FormGuard\\Sdk\\Base64Url::encode($j) . "." . FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_detached($j, sodium_crypto_sign_secretkey($kp)));'`);
}

/** Submit the plugin's form in the browser with a token for an address the API calls "no MX". */
async function tokenStep(label, pageId, fieldName, fill, errSel) {
  await step(`${label}: a signed verdict posted with the form reaches the server (API "invalid" blocks)`, async () => {
    settings('"site_key" => "fg_pub_e2etest"');
    try {
      const tok = mint([[fieldName, 'email', 'jane@example.com', 'invalid', ['no_mx']]]);
      const { ctx, page } = await open(browser, pageId);
      await fill(page, 'jane@example.com', tok);
      const err = page.locator(errSel).first();
      await err.waitFor({ timeout: 15000 });
      assert.match(await err.textContent(), /can’t receive email/);
      await ctx.close();
    } finally {
      settings('"site_key" => ""');
      wp('eval \'delete_transient("formguard_keys");\'');
    }
  });
}

let browser;
(async () => {
  settings('"mode" => "active", "excluded_forms" => "", "site_key" => ""');
  browser = await pw.chromium.launch();

  // ---------------------------------------------------------------- Fluent Forms
  if (FF_PAGE) {
    const fill = async (page, email, token) => {
      await page.fill('input[name="names[first_name]"]', 'Jan');
      if (await page.$('input[name="names[last_name]"]')) await page.fill('input[name="names[last_name]"]', 'Jansen');
      await page.fill('input[name="email"]', email);
      await page.fill('input[name="subject"]', 'Hello');
      await page.fill('textarea[name="message"]', 'Message text');
      await inject(page, 'form.frm-fluent-form', token);
      await page.click('form.frm-fluent-form button[type=submit]');
    };
    await step('Fluent Forms: typo shows its inline field error with our suggestion', async () => {
      const { ctx, page } = await open(browser, FF_PAGE);
      await fill(page, 'jan@gmial.com');
      const err = page.locator('.ff-el-group.ff-el-is-error .error, .ff-el-is-error .text-danger').first();
      await err.waitFor({ timeout: 15000 });
      assert.match(await err.textContent(), TYPO);
      // the error sits in the email field's own group
      assert.ok(await page.$('.ff-el-is-error input[name="email"]'), 'error not at the email field');
      await ctx.close();
    });
    await step('Fluent Forms: valid address is accepted', async () => {
      const { ctx, page } = await open(browser, FF_PAGE);
      await fill(page, 'jan@example.com');
      await page.waitForSelector('.ff-message-success', { timeout: 15000 });
      await ctx.close();
    });
    await tokenStep('Fluent Forms', FF_PAGE, 'email', fill, '.ff-el-is-error .error, .ff-el-is-error .text-danger');
    await step('Fluent Forms: direct POST with a disposable address is rejected server-side', async () => {
      const { ctx, page } = await open(browser, FF_PAGE);
      const html = await (await page.request.get(`${BASE}/?page_id=${FF_PAGE}`)).text();
      const hidden = hiddenInputs(html);
      const data = new URLSearchParams({ ...hidden, 'names[first_name]': 'Bot', 'names[last_name]': 'Bot', email: 'bot@mailinator.com', subject: 'x', message: 'y' }).toString();
      const res = await page.request.post(`${BASE}/wp-admin/admin-ajax.php`, { form: { action: 'fluentform_submit', form_id: '1', data } });
      const body = await res.text();
      assert.ok(res.status() >= 400, `HTTP ${res.status()}: ${body.slice(0, 300)}`);
      assert.match(body, DISPOSABLE);
      assert.match(body, /"email"/);
      await ctx.close();
    });
  }

  // ---------------------------------------------------------------- Forminator
  if (FMN_PAGE) {
    const fill = async (page, email, token) => {
      await page.waitForSelector('form.forminator-custom-form', { state: 'visible', timeout: 15000 });
      const first = (await page.$('input[name="name-1-first-name"]')) ? 'input[name="name-1-first-name"]' : 'input[name^="name-1"]';
      await page.fill(first, 'Jan');
      await page.fill('input[name="email-1"]', email);
      await inject(page, 'form.forminator-custom-form', token);
      await page.click('form.forminator-custom-form button.forminator-button-submit');
    };
    await step('Forminator: typo shows its inline field error with our suggestion', async () => {
      const { ctx, page } = await open(browser, FMN_PAGE);
      await fill(page, 'jan@gmial.com');
      const err = page.locator('.forminator-field.forminator-has_error .forminator-error-message').first();
      await err.waitFor({ timeout: 15000 });
      assert.match(await err.textContent(), TYPO);
      assert.ok(await page.$('.forminator-has_error input[name="email-1"]'), 'error not at the email field');
      await ctx.close();
    });
    await step('Forminator: valid address is accepted', async () => {
      const { ctx, page } = await open(browser, FMN_PAGE);
      await fill(page, 'jan@example.com');
      await page.waitForSelector('.forminator-response-message.forminator-success, .forminator-success', { timeout: 15000 });
      await ctx.close();
    });
    await tokenStep('Forminator', FMN_PAGE, 'email-1', fill, '.forminator-field.forminator-has_error .forminator-error-message');
    await step('Forminator: direct POST with a disposable address is rejected server-side', async () => {
      const { ctx, page } = await open(browser, FMN_PAGE);
      const html = await (await page.request.get(`${BASE}/?page_id=${FMN_PAGE}`)).text();
      const hidden = hiddenInputs(html);
      const res = await page.request.post(`${BASE}/wp-admin/admin-ajax.php`, {
        multipart: { ...hidden, action: 'forminator_submit_form_custom-forms', form_id: FMN_FORM, 'name-1': 'Bot', 'name-1-first-name': 'Bot', 'email-1': 'bot@mailinator.com' },
      });
      const json = await res.json();
      assert.strictEqual(json.data && json.data.success, false, JSON.stringify(json).slice(0, 300));
      assert.match(JSON.stringify(json.data.errors), DISPOSABLE);
      assert.match(JSON.stringify(json.data.errors), /email-1/);
      await ctx.close();
    });
  }

  // ---------------------------------------------------------------- Ninja Forms
  if (NF_PAGE) {
    const fill = async (page, email, token) => {
      await page.waitForSelector('#nf-field-2', { timeout: 15000 });
      await page.fill('#nf-field-1', 'Jan');
      await page.fill('#nf-field-2', email);
      await page.fill('#nf-field-3', 'Message text');
      await inject(page, '#nf-form-1-cont form', token);
      await page.click('#nf-field-4');
    };
    await step('Ninja Forms: typo shows its inline field error with our suggestion', async () => {
      const { ctx, page } = await open(browser, NF_PAGE);
      await fill(page, 'jan@gmial.com');
      const err = page.locator('#nf-error-2 .nf-error-msg, .nf-field-container.email-container .nf-error-msg').first();
      await err.waitFor({ timeout: 15000 });
      assert.match(await err.textContent(), TYPO);
      await ctx.close();
    });
    await step('Ninja Forms: valid address is accepted', async () => {
      const { ctx, page } = await open(browser, NF_PAGE);
      await fill(page, 'jan@example.com');
      await page.waitForSelector('.nf-response-msg', { state: 'visible', timeout: 15000 });
      await ctx.close();
    });
    await tokenStep('Ninja Forms', NF_PAGE, 'nf-field-2-email', fill, '#nf-error-2 .nf-error-msg');
    await step('Ninja Forms: direct POST with a disposable address is rejected server-side', async () => {
      const { ctx, page } = await open(browser, NF_PAGE);
      const html = await (await page.request.get(`${BASE}/?page_id=${NF_PAGE}`)).text();
      const nonce = /"ajaxNonce":"([^"]+)"/.exec(html)[1];
      const formData = JSON.stringify({ id: '1', fields: { 1: { id: 1, value: 'Bot' }, 2: { id: 2, value: 'bot@mailinator.com' }, 3: { id: 3, value: 'y' }, 4: { id: 4, value: '' } }, settings: {}, extra: {} });
      const res = await page.request.post(`${BASE}/wp-admin/admin-ajax.php`, { form: { action: 'nf_ajax_submit', security: nonce, formData } });
      const json = JSON.parse((await res.text()).replace(/^[^{]*/, ''));
      assert.ok(json.errors && json.errors.fields && json.errors.fields['2'], JSON.stringify(json).slice(0, 300));
      assert.match(json.errors.fields['2'], DISPOSABLE);
      await ctx.close();
    });
  }

  // ---------------------------------------------------------------- Formidable
  if (FRM_PAGE) {
    const fill = async (page, email, token) => {
      await page.fill('input[name="item_meta[1]"]', 'Jan');
      await page.fill('input[name="item_meta[2]"]', 'Jansen');
      await page.fill('input[name="item_meta[3]"]', email);
      await page.fill('input[name="item_meta[4]"]', 'Hello');
      await page.fill('textarea[name="item_meta[5]"]', 'Message text');
      await inject(page, 'form.frm-show-form', token);
      await page.click('form.frm-show-form button[type=submit], form.frm-show-form input[type=submit]');
    };
    await step('Formidable: typo shows its inline field error with our suggestion', async () => {
      const { ctx, page } = await open(browser, FRM_PAGE);
      await fill(page, 'jan@gmial.com');
      const err = page.locator('#frm_error_field_29yf4d, #frm_field_3_container .frm_error').first();
      await err.waitFor({ timeout: 15000 });
      assert.match(await err.textContent(), TYPO);
      await ctx.close();
    });
    await step('Formidable: valid address is accepted', async () => {
      const { ctx, page } = await open(browser, FRM_PAGE);
      await fill(page, 'jan@example.com');
      await page.waitForSelector('.frm_message', { timeout: 15000 });
      await ctx.close();
    });
    await tokenStep('Formidable', FRM_PAGE, 'item_meta[3]', fill, '#frm_error_field_29yf4d, #frm_field_3_container .frm_error');
    await step('Formidable: direct POST with a disposable address is rejected server-side', async () => {
      const { ctx, page } = await open(browser, FRM_PAGE);
      const html = await (await page.request.get(`${BASE}/?page_id=${FRM_PAGE}`)).text();
      const hidden = hiddenInputs(html);
      const res = await page.request.post(`${BASE}/?page_id=${FRM_PAGE}`, {
        multipart: { ...hidden, 'item_meta[1]': 'Bot', 'item_meta[2]': 'Bot', 'item_meta[3]': 'bot@mailinator.com', 'item_meta[4]': 'x', 'item_meta[5]': 'y' },
      });
      const body = await res.text();
      assert.doesNotMatch(body, /class="frm_message/, 'entry was accepted');
      assert.match(body, DISPOSABLE);
      await ctx.close();
    });
  }

  // ---------------------------------------------------------------- browser script + opt-out
  if (FF_PAGE) {
    await step('Fluent Forms with the browser script: our typo hint appears at the field while typing', async () => {
      const { ctx, page } = await open(browser, FF_PAGE, true);
      await page.fill('input[name="email"]', 'jan@gmial.com');
      await page.click('input[name="subject"]');
      const btn = page.locator('form.frm-fluent-form button[type=button]', { hasText: 'jan@gmail.com' });
      await btn.waitFor({ timeout: 15000 });
      await btn.click(); // accepting the suggestion fixes the field
      assert.strictEqual(await page.inputValue('input[name="email"]'), 'jan@gmail.com');
      await ctx.close();
    });
  }
  await step('Opt-out: skipped forms carry data-formguard="off" and are not checked server-side', async () => {
    settings(`"excluded_forms" => "fluentforms:1\\nformidable:1\\nforminator:${FMN_FORM}\\nninjaforms:1"`);
    try {
      if (FF_PAGE) assert.match(await (await fetch(`${BASE}/?page_id=${FF_PAGE}`)).text(), /<form[^>]*data-formguard="off"[^>]*id="fluentform_1"|<form[^>]*id="fluentform_1"[^>]*data-formguard="off"/);
      if (FRM_PAGE) assert.match(await (await fetch(`${BASE}/?page_id=${FRM_PAGE}`)).text(), /<form[^>]*data-formguard="off"/);
      if (FMN_PAGE) assert.match(await (await fetch(`${BASE}/?page_id=${FMN_PAGE}`)).text(), /<form data-formguard="off"\s+id="forminator-module-/);
      if (NF_PAGE) {
        const { ctx, page } = await open(browser, NF_PAGE, true);
        await page.waitForSelector('#nf-form-1-cont form[data-formguard="off"]', { state: 'attached', timeout: 15000 });
        await ctx.close();
      }
      if (FRM_PAGE) {
        const { ctx, page } = await open(browser, FRM_PAGE);
        await page.fill('input[name="item_meta[1]"]', 'Jan');
        await page.fill('input[name="item_meta[2]"]', 'Jansen');
        await page.fill('input[name="item_meta[3]"]', 'jan@mailinator.com');
        await page.fill('input[name="item_meta[4]"]', 'Hello');
        await page.fill('textarea[name="item_meta[5]"]', 'Message text');
        await page.click('form.frm-show-form button[type=submit], form.frm-show-form input[type=submit]');
        await page.waitForSelector('.frm_message', { timeout: 15000 });
        await ctx.close();
      }
    } finally {
      settings('"excluded_forms" => ""');
    }
  });

  await browser.close();
  console.log(results.join('\n'));
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();

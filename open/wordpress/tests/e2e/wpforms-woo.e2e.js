// End-to-end checks for WPForms Lite (browser + direct POST) and WooCommerce registration
// on a real WordPress. Usage: BASE=… WP="wp --path=…" WPF_PAGE=<page with [wpforms]> node wpforms-woo.e2e.js
// FormGuard checks nothing until switched on: the suite switches it on first (WP-CLI; the
// click is tested in cf7.e2e.js). The plugin has no checks of its own: the server blocks only
// on a signed API verdict. The e2e API base is a dead port, so verdict tokens are signed here by
// a scratch key whose public half goes into the plugin's key cache, and put into the form as
// the browser script would.
'use strict';
let pw;
try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const { chromium } = pw;
const { execSync } = require('child_process');
const assert = require('assert');

const BASE = process.env.BASE;
const WP = process.env.WP;
const WPF_PAGE = process.env.WPF_PAGE;
// The browser script and its lazy chunks. The core script is served with ?ver=…, which a
// plain '**/formguard*.js' glob does not match (it only blocked the chunks).
const SCRIPT = /\/formguard[^/]*\.js(\?.*)?$/;
const wp = (cmd) => execSync(`${WP} ${cmd}`, { encoding: 'utf8' }).trim();
function mint(fields) {
  return wp(`eval '
    $kp = sodium_crypto_sign_seed_keypair(str_repeat("k", 32));
    set_transient("formguard_keys", array("e2e" => FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_publickey($kp))), DAY_IN_SECONDS);
    $f = array();
    foreach (json_decode(base64_decode("${Buffer.from(JSON.stringify(fields)).toString('base64')}"), true) as $x) {
      $f[] = array("n" => $x[0], "t" => $x[1], "h" => FormGuard\\Sdk\\Hash::forField($x[1], $x[2]), "s" => $x[3], "r" => $x[4]) + ($x[1] === "email" ? array("d" => FormGuard\\Sdk\\Email::canonicalize($x[2])["domain"]) : array());
    }
    $j = wp_json_encode(array("v" => 2, "kid" => "e2e", "sd" => FormGuard\\WP\\Options::site_domain(), "iat" => time(), "exp" => time() + 1800, "f" => $f));
    echo FormGuard\\Sdk\\Base64Url::encode($j) . "." . FormGuard\\Sdk\\Base64Url::encode(sodium_crypto_sign_detached($j, sodium_crypto_sign_secretkey($kp)));'`);
}
const disposable = (name, email) => mint([[name, 'email', email, 'invalid', ['disposable']]]);
/** Put a token into a form the way the browser script does (hidden formguard_token). */
async function inject(page, formSel, token) {
  await page.$eval(formSel, (f, t) => {
    const i = document.createElement('input');
    i.type = 'hidden'; i.name = 'formguard_token'; i.value = t;
    f.appendChild(i);
  }, token);
}
// A click as a DOM event: Playwright's actionability wait (stable animation frames) times out
// on a heavily loaded box, while the click itself is all these steps need (as in cf7.e2e.js).
const tap = (page, sel) => page.locator(sel).first().dispatchEvent('click');
let passed = 0;
const results = [];
async function step(name, fn) {
  try { await fn(); passed++; results.push(`PASS ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message}`); }
}

(async () => {
  wp(`eval 'FormGuard\\WP\\Options::update(array("mode" => "active")); update_option("formguard_enabled", 1);'`);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);

  if (WPF_PAGE) {
    await step('WPForms: a "disposable" verdict shows the WPForms inline field error with our message (script blocked)', async () => {
      await page.route(SCRIPT, (r) => r.abort());
      await page.goto(`${BASE}/?page_id=${WPF_PAGE}`);
      await page.fill('input[name="wpforms[fields][1]"]', 'Jan');
      await page.fill('input[name="wpforms[fields][2]"]', 'john@mailinator.com');
      await inject(page, 'form.wpforms-form', disposable('wpforms[fields][2]', 'john@mailinator.com'));
      await tap(page, 'button[type=submit]');
      const err = page.locator('#wpforms-' + (await page.getAttribute('form.wpforms-form', 'data-formid')) + '-field_2-error, .wpforms-field-email em.wpforms-error, .wpforms-field-email label.wpforms-error');
      await err.first().waitFor({ timeout: 60000 });
      assert.match(await err.first().textContent(), /temporary inbox/);
      await page.unroute(SCRIPT);
    });

    await step('WPForms: without a verdict the submission is accepted (fail open, script blocked)', async () => {
      await page.route(SCRIPT, (r) => r.abort());
      await page.goto(`${BASE}/?page_id=${WPF_PAGE}`);
      await page.fill('input[name="wpforms[fields][1]"]', 'Jan');
      await page.fill('input[name="wpforms[fields][2]"]', 'john@mailinator.com');
      await tap(page, 'button[type=submit]');
      await page.waitForSelector('.wpforms-confirmation-container, .wpforms-confirmation-container-full', { timeout: 60000 });
      assert.match(await page.textContent('body'), /Thanks FG/);
      await page.unroute(SCRIPT);
    });

    await step('WPForms: direct POST with a "disposable" verdict token is rejected server-side', async () => {
      const html = await (await page.request.get(`${BASE}/?page_id=${WPF_PAGE}`)).text();
      const formId = /name="wpforms\[id\]" value="(\d+)"/.exec(html)[1];
      const hidden = {};
      for (const m of html.matchAll(/<input type="hidden" name="(wpforms\[[^"]+\]|page_title|page_url|url_referer|page_id)" value="([^"]*)"/g)) hidden[m[1]] = m[2];
      const res = await page.request.post(`${BASE}/wp-admin/admin-ajax.php`, {
        multipart: { ...hidden, action: 'wpforms_submit', 'wpforms[id]': formId, 'wpforms[fields][1]': 'Bot', 'wpforms[fields][2]': 'bot@mailinator.com', 'wpforms[submit]': 'wpforms-submit', formguard_token: disposable('wpforms[fields][2]', 'bot@mailinator.com') },
      });
      const json = await res.json();
      assert.strictEqual(json.success, false, JSON.stringify(json).slice(0, 300));
      assert.match(JSON.stringify(json), /temporary inbox/);
    });
  }

  await step('WooCommerce My Account registration: a "disposable" verdict gets a WooCommerce error notice', async () => {
    const acct = wp('option get woocommerce_myaccount_page_id');
    await page.route(SCRIPT, (r) => r.abort());
    await page.goto(`${BASE}/?page_id=${acct}`);
    await page.fill('#reg_email', 'shopper@mailinator.com');
    if (await page.$('#reg_password')) await page.fill('#reg_password', 'A-long-password-123!');
    await inject(page, 'form.woocommerce-form-register, form.register', disposable('email', 'shopper@mailinator.com'));
    await tap(page, 'button[name=register]');
    await page.waitForSelector('.woocommerce-error, .wc-block-components-notice-banner.is-error', { timeout: 60000 });
    assert.match(await page.textContent('.woocommerce-error, .wc-block-components-notice-banner.is-error'), /temporary inbox/);
    await page.unroute(SCRIPT);
  });

  if (process.env.PRODUCT && process.env.CHECKOUT_PAGE) {
    await step('WooCommerce classic checkout: a "disposable" verdict for the billing email gets an inline error at the field', async () => {
      await page.route(SCRIPT, (r) => r.abort());
      await page.goto(`${BASE}/?add-to-cart=${process.env.PRODUCT}`);
      await page.goto(`${BASE}/?page_id=${process.env.CHECKOUT_PAGE}`);
      const fill = async (sel, v) => { if (await page.$(sel)) await page.fill(sel, v); };
      await fill('#billing_first_name', 'Jan');
      await fill('#billing_last_name', 'Jansen');
      await fill('#billing_address_1', 'Damrak 1');
      await fill('#billing_postcode', '1012 LG');
      await fill('#billing_city', 'Amsterdam');
      await fill('#billing_phone', '+31 6 12345678');
      await fill('#billing_email', 'john@mailinator.com');
      await inject(page, 'form.checkout', disposable('billing_email', 'john@mailinator.com'));
      await page.waitForTimeout(1500);
      await tap(page, '#place_order');
      await page.waitForSelector('.woocommerce-error, .woocommerce-NoticeGroup-checkout', { timeout: 60000 });
      const notice = await page.textContent('.woocommerce-NoticeGroup-checkout, .woocommerce-error');
      assert.match(notice, /temporary inbox/);
      // WooCommerce links the error to the field via data-id (inline error support).
      assert.ok(await page.$('[data-id="billing_email"]'), 'error not linked to billing_email');
      await page.unroute(SCRIPT);
    });
  }

  await browser.close();
  wp('eval \'delete_transient("formguard_keys");\'');
  wp('option delete formguard_enabled');
  console.log(results.join('\n'));
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();

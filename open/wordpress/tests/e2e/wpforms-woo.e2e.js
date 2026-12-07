// End-to-end checks for WPForms Lite (browser + direct POST) and WooCommerce registration
// on a real WordPress. Usage: BASE=… WP="wp --path=…" WPF_PAGE=<page with [wpforms]> node wpforms-woo.e2e.js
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
let passed = 0;
const results = [];
async function step(name, fn) {
  try { await fn(); passed++; results.push(`PASS ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message}`); }
}

(async () => {
  wp(`eval 'FormGuard\\WP\\Options::update(array("mode" => "active"));'`);
  const browser = await chromium.launch();
  const page = await browser.newPage();

  if (WPF_PAGE) {
    await step('WPForms: typo shows the WPForms inline field error with our suggestion (script blocked)', async () => {
      await page.route(SCRIPT, (r) => r.abort());
      await page.goto(`${BASE}/?page_id=${WPF_PAGE}`);
      await page.fill('input[name="wpforms[fields][1]"]', 'Jan');
      await page.fill('input[name="wpforms[fields][2]"]', 'jan@gmial.com');
      await page.click('button[type=submit]');
      const err = page.locator('#wpforms-' + (await page.getAttribute('form.wpforms-form', 'data-formid')) + '-field_2-error, .wpforms-field-email em.wpforms-error, .wpforms-field-email label.wpforms-error');
      await err.first().waitFor({ timeout: 15000 });
      assert.match(await err.first().textContent(), /Did you mean jan@gmail\.com\?/);
      await page.unroute(SCRIPT);
    });

    await step('WPForms: valid address is accepted (script blocked)', async () => {
      await page.route(SCRIPT, (r) => r.abort());
      await page.goto(`${BASE}/?page_id=${WPF_PAGE}`);
      await page.fill('input[name="wpforms[fields][1]"]', 'Jan');
      await page.fill('input[name="wpforms[fields][2]"]', 'jan@example.com');
      await page.click('button[type=submit]');
      await page.waitForSelector('.wpforms-confirmation-container, .wpforms-confirmation-container-full', { timeout: 15000 });
      assert.match(await page.textContent('body'), /Thanks FG/);
      await page.unroute(SCRIPT);
    });

    await step('WPForms: direct POST of a disposable address is rejected server-side', async () => {
      const html = await (await page.request.get(`${BASE}/?page_id=${WPF_PAGE}`)).text();
      const formId = /name="wpforms\[id\]" value="(\d+)"/.exec(html)[1];
      const hidden = {};
      for (const m of html.matchAll(/<input type="hidden" name="(wpforms\[[^"]+\]|page_title|page_url|url_referer|page_id)" value="([^"]*)"/g)) hidden[m[1]] = m[2];
      const res = await page.request.post(`${BASE}/wp-admin/admin-ajax.php`, {
        multipart: { ...hidden, action: 'wpforms_submit', 'wpforms[id]': formId, 'wpforms[fields][1]': 'Bot', 'wpforms[fields][2]': 'bot@mailinator.com', 'wpforms[submit]': 'wpforms-submit' },
      });
      const json = await res.json();
      assert.strictEqual(json.success, false, JSON.stringify(json).slice(0, 300));
      assert.match(JSON.stringify(json), /temporary inbox/);
    });
  }

  await step('WooCommerce My Account registration: disposable address gets a WooCommerce error notice', async () => {
    const acct = wp('option get woocommerce_myaccount_page_id');
    await page.goto(`${BASE}/?page_id=${acct}`);
    await page.fill('#reg_email', 'shopper@mailinator.com');
    if (await page.$('#reg_password')) await page.fill('#reg_password', 'A-long-password-123!');
    await page.click('button[name=register]');
    await page.waitForSelector('.woocommerce-error, .wc-block-components-notice-banner.is-error', { timeout: 15000 });
    assert.match(await page.textContent('.woocommerce-error, .wc-block-components-notice-banner.is-error'), /temporary inbox/);
  });

  if (process.env.PRODUCT && process.env.CHECKOUT_PAGE) {
    await step('WooCommerce classic checkout: disposable billing email gets an inline error at the field', async () => {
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
      await fill('#billing_email', 'jan@mailinator.com');
      await page.waitForTimeout(1500);
      await page.click('#place_order');
      await page.waitForSelector('.woocommerce-error, .woocommerce-NoticeGroup-checkout', { timeout: 20000 });
      const notice = await page.textContent('.woocommerce-NoticeGroup-checkout, .woocommerce-error');
      assert.match(notice, /temporary inbox/);
      // WooCommerce links the error to the field via data-id (inline error support).
      assert.ok(await page.$('[data-id="billing_email"]'), 'error not linked to billing_email');
      await page.unroute(SCRIPT);
    });
  }

  await browser.close();
  console.log(results.join('\n'));
  console.log(`${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();

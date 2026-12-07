// wordpress.org screenshots 1-6 from the real plugin on the scratch WordPress (P-06 / P-26).
// Usage: BASE=... WP="wp --path=..." OUT=dir node shots.cjs [only-number]
const { chromium } = require('playwright-core');
setTimeout(() => { console.error('global timeout'); process.exit(3); }, 240000);
const { execSync } = require('child_process');
const BASE = process.env.BASE;
const OUT = process.env.OUT;
const ONLY = process.argv[2];
const wp = (cmd) => execSync(`${process.env.WP} ${cmd}`, { encoding: 'utf8' }).trim();
const settings = (php) => wp(`eval 'FormGuard\\WP\\Options::update(array(${php}));'`);
const SCRIPT = /\/formguard[^/]*\.js(\?.*)?$/;
const VIEW = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };

async function typeSlow(page, sel, text) {
  await page.click(sel);
  await page.fill(sel, '');
  await page.type(sel, text, { delay: 60 });
}
// CDP capture: Playwright's screenshot() hung on wp-admin pages here (after "fonts loaded").
async function snap(page, path) {
  const cdp = await page.context().newCDPSession(page);
  const { x, y } = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width: 1280, height: 800, scale: 2 } });
  require('fs').writeFileSync(path, Buffer.from(r.data, 'base64'));
  await cdp.detach();
}
async function shot(page, n) {
  await page.waitForTimeout(400);
  await snap(page, `${OUT}/screenshot-${n}.png`);
  console.log('screenshot', n);
}
async function login(browser) {
  const ctx = await browser.newContext(VIEW);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/wp-login.php`);
  await page.fill('#user_login', 'admin');
  await page.fill('#user_pass', 'admin-pass-123');
  await Promise.all([page.waitForNavigation(), page.click('#wp-submit')]);
  return { ctx, page };
}
const want = (n) => !ONLY || ONLY.split(',').includes(String(n));

(async () => {
  const browser0 = await chromium.launch();
  // Nothing but the demo site: no third-party fonts or avatars in the screenshots.
  const browser = {
    newContext: async (o) => { const c = await browser0.newContext(o); c.on('request', (r) => { if (!r.url().startsWith(BASE) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) console.log('EXTERNAL', r.url()); }); return c; },
    close: () => browser0.close(),
  };
  try {
    // 1. CF7 with the real browser script: the typo suggestion under the field.
    if (want(1)) {
      const ctx = await browser.newContext(VIEW);
      const page = await ctx.newPage();
      await page.goto(`${BASE}/?page_id=5`);
      await page.fill('input[name="your-name"]', 'Jan de Vries');
      await typeSlow(page, 'input[name="your-email"]', 'jan@gmial.com');
      await page.press('input[name="your-email"]', 'Tab');
      await page.waitForSelector('.fg-msg button', { timeout: 10000 });
      await page.fill('textarea[name="your-message"]', 'Hello, do you ship to Utrecht?');
      await page.locator('input[name="your-name"]').evaluate((e) => e.closest('form').scrollIntoView({ block: 'center' }));
      await shot(page, 1);
      await ctx.close();
    }
    // 2. WooCommerce classic checkout: server-side email error at the field.
    if (want(2)) {
      const ctx = await browser.newContext(VIEW);
      const page = await ctx.newPage();
      await page.goto(`${BASE}/?add-to-cart=18`);
      await page.goto(`${BASE}/?page_id=19`);
      await page.waitForSelector('#billing_email');
      const fill = async (s, v) => { if (await page.$(s)) await page.fill(s, v); };
      await fill('#billing_first_name', 'Jan');
      await fill('#billing_last_name', 'de Vries');
      await page.selectOption('#billing_country', 'NL').catch(() => {});
      await fill('#billing_address_1', 'Voorbeeldstraat 1');
      await fill('#billing_postcode', '1012 LG');
      await fill('#billing_city', 'Amsterdam');
      await fill('#billing_phone', '+31 20 123 4567');
      await typeSlow(page, '#billing_email', 'jan@mailinator.com');
      await page.press('#billing_email', 'Tab');
      await page.click('#place_order');
      await page.waitForSelector('.woocommerce-error, .woocommerce-NoticeGroup-checkout', { timeout: 20000 });
      await page.waitForTimeout(1500);
      await page.locator('.woocommerce-NoticeGroup-checkout').evaluate((e) => { e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -150); });
      await shot(page, 2);
      await ctx.close();
    }
    // 3. WPForms: its own inline error carrying our message (server path).
    if (want(3)) {
      const ctx = await browser.newContext(VIEW);
      const page = await ctx.newPage();
      await page.route(SCRIPT, (r) => r.abort());
      await page.goto(`${BASE}/?page_id=11`);
      await page.fill('#wpforms-9-field_1', 'Jan de Vries');
      await page.fill('#wpforms-9-field_2', 'jan@mailinator.com');
      await page.click('#wpforms-submit-9');
      await page.waitForSelector('#wpforms-9-field_2-error, .wpforms-error', { timeout: 20000 });
      await page.waitForTimeout(800);
      await page.locator('#wpforms-9-field_2').evaluate((e) => e.closest('form').scrollIntoView({ block: 'center' }));
      await shot(page, 3);
      await ctx.close();
    }
    // More log entries (direct submissions with the browser script blocked, test data only).
    if (want(4)) {
      const ctx = await browser.newContext(VIEW);
      const page = await ctx.newPage();
      await page.route(SCRIPT, (r) => r.abort());
      const cf7 = async (vals) => {
        console.log('cf7', JSON.stringify(vals));
        await page.goto(`${BASE}/?page_id=5`);
        for (const [k, v] of Object.entries(vals)) await page.fill(`[name="${k}"]`, v);
        await page.click('form.wpcf7-form [type=submit]');
        await page.waitForSelector('.wpcf7-response-output:not(:empty)', { timeout: 20000 });
      };
      await cf7({ 'your-name': 'Jan de Vries', 'your-email': 'jan@gmial.com', 'your-message': 'Hello' });
      await cf7({ 'your-name': 'Jan de Vries', 'your-email': 'jan@example.com', 'your-url': 'http://localhost:8080', 'your-message': 'Hello' });
      settings('"block_role" => 1');
      await cf7({ 'your-name': 'Sales team', 'your-email': 'info@example.com', 'your-message': 'Hello' });
      settings('"block_role" => 0');
      await page.goto(`${BASE}/?page_id=11`);
      await page.fill('#wpforms-9-field_1', 'Cheap pills www.example.com');
      await page.fill('#wpforms-9-field_2', 'jan@example.com');
      await page.click('#wpforms-submit-9');
      await page.waitForSelector('.wpforms-error', { timeout: 20000 });
      await ctx.close();

      console.log('login');
      const admin = await login(browser);
      const p = admin.page;
      console.log('log page');
      await p.goto(`${BASE}/wp-admin/options-general.php?page=formguard&tab=log`);
      // A false positive fixed in one click: the shared info@ address of a known partner.
      const row = p.locator('table.formguard-log tr', { hasText: 'i***@example.com' });
      await Promise.all([p.waitForNavigation(), row.locator('input[value="Allow this address"]').click()]);
      console.log('reload');
      await admin.ctx.close();
      const admin2 = await login(browser);
      const p2 = admin2.page;
      await p2.goto(`${BASE}/wp-admin/options-general.php?page=formguard&tab=log`, { waitUntil: 'domcontentloaded' });
      await p2.waitForTimeout(1500);
      console.log('snap2');
      await snap(p2, `${OUT}/screenshot-4.png`);
      console.log('done4');
      await admin2.ctx.close();
    }
    if (false) {
      const p = null, admin = null;
      await p.waitForTimeout(1500);
      console.log('snap');
      await shot(p, 4);
      await admin.ctx.close();
    }
    // 5. Settings page: rules and exactly what is sent if connected.
    if (want(5)) {
      const admin = await login(browser);
      await admin.page.goto(`${BASE}/wp-admin/options-general.php?page=formguard`, { waitUntil: 'domcontentloaded' });
      await admin.page.waitForTimeout(1500);
      await shot(admin.page, 5);
      await admin.page.evaluate(() => { const h = [...document.querySelectorAll('h2')].find((x) => x.textContent === 'Names'); if (h) h.scrollIntoView(); window.scrollBy(0, -60); });
      await admin.page.waitForTimeout(300);
      await snap(admin.page, `${OUT}/settings-names.png`);
      await admin.ctx.close();
    }
    // 6. Monitor mode: the one notice after activation.
    if (want(6)) {
      settings('"mode" => "auto"');
      wp('option update formguard_activated_at ' + Math.floor(Date.now() / 1000));
      wp('option update formguard_monitor_notice 1');
      const admin = await login(browser);
      await admin.page.goto(`${BASE}/wp-admin/index.php`, { waitUntil: 'domcontentloaded' });
      await admin.page.waitForTimeout(2500);
      await admin.page.waitForSelector('text=FormGuard is in monitor mode.');
      await shot(admin.page, 6);
      await admin.ctx.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

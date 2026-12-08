// 30-second demo video for the wordpress.org listing, recorded with Playwright on the scratch WordPress:
// a visitor types john@gmial.com in a Contact Form 7 form, FormGuard suggests john@gmail.com,
// one click fixes it, the form is sent; then the admin opens the FormGuard log.
// Usage: BASE=http://127.0.0.1:PORT OUT=/dir NODE_PATH=open/widget/node_modules node demo-video.cjs
// Writes OUT/formguard-demo.webm (1280x800). Test data only.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { BASE, OUT } = process.env;
const SIZE = { width: 1280, height: 800 };

(async () => {
  const browser = await chromium.launch();
  try {
    // Log in outside the recording; the recorded context reuses the cookies.
    const pre = await browser.newContext();
    const lp = await pre.newPage();
    await lp.goto(`${BASE}/wp-login.php`);
    await lp.fill('#user_login', 'admin');
    await lp.fill('#user_pass', 'admin-pass-123');
    await Promise.all([lp.waitForNavigation(), lp.click('#wp-submit')]);
    const state = await pre.storageState();
    await pre.close();

    const ctx = await browser.newContext({ viewport: SIZE, recordVideo: { dir: OUT, size: SIZE }, storageState: state });
    const page = await ctx.newPage();
    const t0 = Date.now();
    await page.goto(`${BASE}/?page_id=5`);
    await page.locator('form.wpcf7-form').evaluate((f) => f.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1500);
    await page.click('input[name="your-name"]');
    await page.type('input[name="your-name"]', 'John Smith', { delay: 90 });
    await page.click('input[name="your-email"]');
    await page.type('input[name="your-email"]', 'john@gmial.com', { delay: 120 });
    await page.press('input[name="your-email"]', 'Tab');
    const fix = page.locator('.fg-msg button');
    await fix.waitFor({ timeout: 10000 });
    await page.waitForTimeout(3000); // let the viewer read "Did you mean john@gmail.com?"
    await fix.hover();
    await page.waitForTimeout(700);
    await fix.click();
    await page.waitForTimeout(2000);
    await page.click('textarea[name="your-message"]');
    await page.type('textarea[name="your-message"]', 'Do you ship to Leeds?', { delay: 60 });
    await page.waitForTimeout(600);
    await page.click('form.wpcf7-form [type=submit]');
    await page.waitForSelector('form.wpcf7-form.sent', { timeout: 20000 });
    await page.locator('.wpcf7-response-output').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(3500);
    if ((await page.inputValue('input[name="your-email"]').catch(() => '')) === 'john@gmial.com') throw new Error('fix was not applied');
    await page.goto(`${BASE}/wp-admin/options-general.php?page=formguard&tab=log`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(5000);
    await page.mouse.wheel(0, 250);
    await page.waitForTimeout(Math.max(1500, 30000 - (Date.now() - t0)));
    const video = page.video();
    await ctx.close();
    const target = path.join(OUT, 'formguard-demo.webm');
    await video.saveAs(target);
    await video.delete();
    console.log('wrote', target, fs.statSync(target).size, 'bytes,', ((Date.now() - t0) / 1000).toFixed(1), 's');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

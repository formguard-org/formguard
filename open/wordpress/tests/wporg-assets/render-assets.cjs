// Renders the wordpress.org assets into open/wordpress/.wordpress-org/:
//   icon-128x128.png, icon-256x256.png  from .wordpress-org/icon.svg
//   banner-772x250.png, banner-1544x500.png from banner.html (with the REAL browser script)
// and prints the WCAG contrast of every text colour pair used.
//
// Needs the scratch WordPress (tests/e2e/setup-wp.sh) because the banner loads the plugin's
// own formguard.min.js from it:
//   BASE=http://127.0.0.1:PORT WPROOT=$DIR/wp INTER=/path/to/Inter-VariableFont.woff2 \
//   NODE_PATH=open/widget/node_modules node tests/wporg-assets/render-assets.cjs
// INTER: any copy of Inter (SIL OFL 1.1), e.g. WooCommerce's assets/fonts/Inter-VariableFont_slnt,wght.woff2.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const HERE = __dirname;
const OUT = path.resolve(HERE, '../../.wordpress-org');
const { BASE, WPROOT, INTER } = process.env;

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

(async () => {
  for (const [what, fg, bg] of [
    ['wordmark + tagline (ink on surface)', '#14202E', '#F5F7F6'],
    ['label + input text (ink on white)', '#14202E', '#FFFFFF'],
    ['hint + suggestion (hint on hint-tint)', '#8A4B00', '#FFF6E0'],
    ['input border (line-strong on white, UI 3:1)', '#7A8A86', '#FFFFFF'],
    ['icon symbol (guard on white, UI 3:1)', '#0B6B57', '#FFFFFF'],
  ]) console.log(`contrast ${ratio(fg, bg).toFixed(2)}:1  ${what}`);

  const browser = await chromium.launch();
  try {
    // Icons: the SVG rasterised by Chromium.
    const svg = fs.readFileSync(path.join(OUT, 'icon.svg'), 'utf8');
    for (const size of [128, 256, 32]) {
      const page = await browser.newPage({ viewport: { width: size, height: size } });
      await page.setContent(`<html><body style="margin:0"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`);
      const file = size === 32 ? path.join(process.env.CHECK_DIR || OUT, 'icon-32-check.png') : path.join(OUT, `icon-${size}x${size}.png`);
      await page.screenshot({ path: file });
      console.log('wrote', file);
      await page.close();
    }

    // Banner: served by the scratch WordPress so the real script and its chunks load.
    const dir = path.join(WPROOT, 'fg-banner');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(HERE, 'banner.html'), path.join(dir, 'index.html'));
    fs.copyFileSync(INTER, path.join(dir, 'Inter.woff2'));
    for (const scale of [1, 2]) {
      const ctx = await browser.newContext({ viewport: { width: 772, height: 250 }, deviceScaleFactor: scale });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/fg-banner/index.html`);
      await page.evaluate(() => document.fonts.ready);
      await page.click('#email');
      await page.type('#email', 'john@gmial.com', { delay: 30 });
      await page.press('#email', 'Tab');
      await page.waitForSelector('.fg-msg button', { timeout: 10000 });
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      const file = path.join(OUT, scale === 1 ? 'banner-772x250.png' : 'banner-1544x500.png');
      await page.locator('#banner').screenshot({ path: file, animations: 'disabled' });
      console.log('wrote', file, '|', await page.textContent('.fg-msg'));
      await ctx.close();
    }
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

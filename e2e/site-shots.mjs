// Pictures of the website's front page (docs/site/index.html) at a true 390 px phone width and at desktop width,
// in light and dark, the whole page each time. For before-and-after pictures when the front page changes.
//   node e2e/site-shots.mjs <folder for the pictures> [name prefix]
import { browserChoice } from './browser.mjs';
import { chromium } from 'playwright-core';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';

const [out = 'site-shots', prefix = 'site'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const page = pathToFileURL(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'docs', 'site', 'index.html')).href;
const browser = await chromium.launch({ ...browserChoice, headless: true });
for (const [name, width, height, scale] of [['phone', 390, 844, 2], ['desktop', 1280, 900, 1]]) {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: scheme, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto(page); await p.waitForTimeout(600);
    // Pictures further down load as the page scrolls; scroll through once so the whole-page picture has them.
    for (let y = 0; y < await p.evaluate(() => document.body.scrollHeight); y += 600) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(80); }
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(400);
    const sideways = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sideways > 0) console.log(`${name} ${scheme}: the page scrolls sideways by ${sideways} px`);
    await p.screenshot({ path: path.join(out, `${prefix}-${name}-${scheme}-top.png`) });
    await p.screenshot({ path: path.join(out, `${prefix}-${name}-${scheme}-full.png`), fullPage: true });
    await ctx.close();
  }
}
await browser.close();
console.log(`Pictures in ${out}`);

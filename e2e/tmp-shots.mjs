import { chromium } from 'playwright-core';
import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { browserChoice } from './browser.mjs';
const b = await chromium.launch({ ...browserChoice, headless: true });
const at = (f) => pathToFileURL(path.resolve('docs/site', f)).href;
for (const [n, w, h] of [['phone', 375, 812], ['ipad', 820, 1180]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  await p.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__c = t; return Promise.resolve(); } } }));
  await p.goto(at('meal-prompt.html')); await p.waitForTimeout(300);
  await p.locator('.btn.primary:visible').first().click(); await p.waitForTimeout(150);
  await p.screenshot({ path: `e2e/shots/site-things-to-ask-meal-${n}.png` });
  console.log(n, 'copied as shown', await p.evaluate(() => window.__c === document.getElementById('prompt').textContent), 'names Claude', await p.evaluate(() => /claude/i.test(window.__c + document.body.innerText)), 'wide', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1));
  await p.goto(at('index.html')); await p.waitForTimeout(300);
  await p.locator('text=Bring your own AI').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(100);
  await p.screenshot({ path: `e2e/shots/site-things-to-ask-front-${n}.png` });
  await p.locator('#price').scrollIntoViewIfNeeded(); await p.evaluate(() => document.getElementById('price').scrollIntoView()); await p.screenshot({ path: `e2e/shots/site-things-to-ask-price-${n}.png` });
}
await b.close();

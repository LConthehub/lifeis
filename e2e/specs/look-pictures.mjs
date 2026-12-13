// Pictures of the new look at phone size, in English and in Spanish, light and dark: Home, the week and the pantry.
// It checks only that each page opens with no error and nothing scrolls sideways; the pictures are for looking at.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
process.on('uncaughtException', (e) => { check(`stopped: ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`, false); process.exit(1); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, colorScheme: scheme });
  const page = await context.newPage();
  page.on('pageerror', (e) => check(`${scheme}: no page errors`, false, e.message));
  await page.goto(base + '/'); await page.waitForTimeout(1200);
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
  for (const code of ['en', 'es']) {
    await page.evaluate((c) => window.localStorage.setItem('lifeis.language', c), code);
    for (const [name, address] of [['home', '/'], ['week', '/week'], ['pantry', '/pantry'], ['groceries', '/groceries'], ['recipes', '/recipes'], ['calendar', '/calendar'], ['things', '/things'], ['money', '/money'], ['settings', '/settings']]) {
      await page.goto(base + address); await page.waitForTimeout(1800);
      check(`${scheme} ${code} ${name}: nothing scrolls sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      await page.screenshot({ path: `${shots}/look-${name}-${code}-${scheme}.png` });
    }
  }
  await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'en'));
  await context.close();
}
await browser.close();

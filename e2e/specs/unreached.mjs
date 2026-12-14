// When a tap can't reach Life Is (frontend/src/reach.js): one shared message, shown once, and not on top of a page's own;
// and buttons wait while a change is on its way, so a slow connection can't make the same thing twice. At phone width (375px).
// Pictures in shots/unreached-*.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const bars = () => page.locator('[data-unreached]').count();

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---------- Groceries, with no connection ----------
await page.goto(base + '/groceries'); await wait(1500);
const box = page.getByLabel('Add to the list');
await box.fill('Apples'); await box.press('Enter'); await wait(1200);
await box.fill('Pears');
await context.setOffline(true);
await box.press('Enter'); await wait(900);
await page.screenshot({ path: shots + '/unreached-groceries-375.png' });
const seen = (await page.locator('body').innerText()).match(/can't be reached right now/g) ?? [];
say('Groceries: an add that cannot reach Life Is says so once, on the page, with no bar as well', seen.length === 1 && (await bars()) === 0);
// Taking a line off has no message of its own, so the shared bar speaks.
await page.getByRole('button', { name: 'Remove Apples' }).click(); await wait(900);
say('a remove that cannot reach Life Is brings one bar that says so, and what to do', (await bars()) === 1 && /can't be reached right now/.test(await page.locator('[data-unreached]').innerText()));
say('and the list stays on the screen', /Apples/.test(await page.locator('main').innerText()));
await page.screenshot({ path: shots + '/unreached-remove-375.png' });
await page.locator('[data-unreached]').getByRole('button', { name: 'Close' }).click(); await wait(300);
say('Close takes the bar away', (await bars()) === 0);
await context.setOffline(false);
say('nothing was added while it could not be reached', !/Pears/.test(await page.locator('main').innerText()));

// ---------- a slow answer: the buttons wait, a second Enter is held ----------
await page.route('**/api/kitchen/grocery', async (route) => { if (route.request().method() === 'POST') { await new Promise((done) => setTimeout(done, 2500)); } await route.continue(); });
await box.fill('Plums');
await box.press('Enter'); await wait(500);
say('while it is on its way the form being sent waits, and the rest of the page is not held', (await page.evaluate(() => document.querySelector('form[data-sending]') !== null && document.documentElement.dataset.sending === undefined)));
await box.press('Enter'); await wait(200);
await wait(3500);
const plums = (await page.locator('main').innerText()).match(/Plums/g) ?? [];
say('Plums went on the list once', plums.length === 1);
say('and the wait is gone after', (await page.evaluate(() => document.querySelector('[data-sending]') === null)));

console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();

// Asking for a rating, on the phone app's own pages (dist-device), with a stand-in for the store that counts how often it was
// asked. Only on the third day of cooking, only after the cooking screen has closed, and not again the next day.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(() => {
  window.asked = 0;
  window.lifeisTryReview = () => { window.asked += 1; window.cookingWasOpen = Boolean(document.querySelector('[data-cooking], [data-done-screen]')); };
});
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const asked = () => page.evaluate(() => window.asked);
const view = page.locator('[data-cooking]');

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
const dialog = page.getByRole('dialog');
await dialog.waitFor({ timeout: 6000 }).catch(() => {});
if (await dialog.isVisible().catch(() => false)) {
  const all = dialog.getByRole('button', { name: 'Choose everything myself' });
  for (let i = 0; i < 3 && !(await all.isVisible().catch(() => false)); i += 1) { await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800); }
  await all.click(); await wait(800);
  await dialog.getByText('Food', { exact: true }).first().click();
  await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
}
await page.goto(base + '/recipes'); await wait(1200);
await page.getByRole('button', { name: '+ New' }).click(); await wait(400);
await page.getByLabel('Name *').fill('Leek soup');
await page.getByLabel(/^Ingredients/).fill('3 leeks');
await page.getByLabel(/^Method/).fill('Slice and soften the leeks.');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1500);
check('nothing is asked while setting up', (await asked()) === 0);

/** Opens the recipe `days` from now, cooks it to the end, and says how often the store was asked before and after the pause. */
const start = Date.now();
async function cookOn(days) {
  await page.clock.setFixedTime(start + days * 86_400_000);
  await page.goto(base + '/recipes'); await wait(1200);
  if (!(await page.getByRole('button', { name: 'Start cooking' }).count())) { await page.getByText('Leek soup').first().click(); await wait(1200); }
  await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
  await view.getByRole('button', { name: 'Done cooking', exact: true }).first().click(); await wait(500);
  const during = await asked();
  await page.getByRole('button', { name: 'Skip', exact: true }).click(); await wait(400);
  const atOnce = await asked();
  await wait(2600);
  return { during, atOnce, after: await asked() };
}
const days = [];
for (const n of [0, 1, 2, 3]) days.push(await cookOn(n));
const said = JSON.stringify(days);
check('the first two days of cooking ask nothing', days[0].after === 0 && days[1].after === 0, said);
check('the third day asks once, a moment after the cooking screen has closed', days[2].during === 0 && days[2].atOnce === 0 && days[2].after === 1, said);
check('the day after asks nothing', days[3].after === 0, said);
await browser.close();

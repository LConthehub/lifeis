// Cooking on the iPhone's Lock Screen when the phone keeps its own data (dist-device), with a stand-in that records what the page
// hands over. A timer stays through Leave and coming back, and Hide now takes everything away.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(() => {
  try { localStorage.setItem('lifeis.cookLock', 'on'); } catch { /* blank page */ }
  window.shown = [];
  window.lifeisTryWatch = { showHome: async () => {}, addListener: async () => ({ remove() {} }), show: async ({ cook, watch, lock }) => { window.shown.push({ ...JSON.parse(cook), toWatch: watch, lock }); } };
});
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const last = () => page.evaluate(() => window.shown[window.shown.length - 1]);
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
await page.goto(base + '/settings/account'); await wait(1400);
await page.locator('[data-hide-now-setting]').check(); await wait(300);
await page.goto(base + '/recipes'); await wait(1200);
await page.getByRole('button', { name: '+ New' }).click(); await wait(400);
await page.getByLabel('Name *').fill('Leek soup');
await page.getByLabel(/^Ingredients/).fill('3 leeks');
await page.getByLabel(/^Method/).fill('Slice the leeks.\n\nSoften them for 12 minutes.');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1500);
if (!(await page.getByRole('button', { name: 'Start cooking' }).count())) { await page.getByText('Leek soup').first().click(); await wait(1200); }
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(500);
await view.getByRole('button', { name: /^Start 12 min/ }).first().click(); await wait(800);
check('a timer is on the Lock Screen', (await last())?.timers.length === 1 && (await last()).dishes.length === 1, JSON.stringify(await last()));
const ends = (await last()).timers[0]?.ends;
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(600);
check('Leave keeps the timer there', (await last()).timers.length === 1 && (await last()).dishes.length === 0);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
check('cooking again still has the timer, on the screen and on the Lock Screen, ending at the same time', (await view.locator('[data-timer]').count()) === 1 && (await last()).timers[0]?.ends === ends, JSON.stringify(await last()));
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(600);
await page.getByRole('button', { name: 'Hide now' }).click(); await wait(600);
check('Hide now takes the timer off the Lock Screen', /^\s*Show Life Is\s*$/.test(await page.locator('body').innerText()) && (await last()).timers.length === 0 && (await last()).dishes.length === 0, JSON.stringify(await last()));
await browser.close();

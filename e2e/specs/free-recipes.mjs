import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
// The phone app before the unlock: 25 free recipes, a quiet line from 20, the unlock offered at 25, and cooking mode open in the trial.
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('lifeis.try-google-stand-in', 'on'); } catch {} });
const page = await context.newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = () => page.locator('body').innerText();
const firstRun = async (patience = 6000) => {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: patience }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    for (let i = 0; i < 3 && await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false) === false && await dialog.getByRole('button', { name: 'Next', exact: true }).isVisible().catch(() => false); i += 1) {
      await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800);
    }
    if (await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Choose everything myself' }).click(); await wait(800); }
    await dialog.getByText('Food', { exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
  }
};
const addOne = async (name) => {
  await page.goto(base + '/recipes'); await wait(500);
  await page.getByRole('button', { name: '+ New recipe' }).click(); await wait(300);
  const form = page.getByRole('dialog');
  await form.getByLabel('Name *').fill(name);
  await form.getByRole('button', { name: 'Save' }).click(); await wait(900);
};

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();

for (let n = 1; n <= 19; n += 1) await addOne('Soup ' + n);
await page.goto(base + '/recipes'); await wait(1200);
say('19 recipes: no line about free recipes', (await page.locator('[data-recipes-left]').count()) === 0);
await addOne('Soup 20');
await page.goto(base + '/recipes'); await wait(1200);
say('20 recipes: "5 free recipes left" with a link to the unlock', /5 free recipes left/.test(await page.locator('[data-recipes-left]').innerText()) && (await page.locator('[data-recipes-left] a').count()) === 1);
for (let n = 21; n <= 24; n += 1) await addOne('Soup ' + n);
await page.goto(base + '/recipes'); await wait(1200);
say('24 recipes: "1 free recipe left"', /1 free recipe left/.test(await page.locator('[data-recipes-left]').innerText()));
await addOne('Soup 25');
await page.goto(base + '/recipes'); await wait(1200);
say('25 recipes: the line is gone', (await page.locator('[data-recipes-left]').count()) === 0);
await page.getByRole('button', { name: '+ New recipe' }).click(); await wait(600);
const full = page.locator('[data-recipes-full]');
say('at 25, adding opens the note with the unlock buttons, not a form', (await full.isVisible()) && /You have your 25 free recipes\. All of them stay yours to open, change and cook\./.test(await full.innerText()) && (await full.locator('[data-unlock-buttons]').count()) === 1 && (await page.getByLabel('Name *').count()) === 0);
await page.screenshot({ path: shots + '/free-recipes-full-375.png' });
await page.keyboard.press('Escape'); await wait(400);

// Cooking mode is open while the trial has not ended, and the trial does not lift the limit.
await page.getByText('Soup 1', { exact: true }).first().click(); await wait(1200);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1500);
say('cooking mode opens in the trial', await page.locator('[data-cooking]').isVisible());
await page.keyboard.press('Escape'); await wait(500);

// Unlock: the limit comes off.
await page.goto(base + '/settings/data'); await wait(1500);
await page.getByRole('button', { name: 'Unlock Life Is' }).first().click(); await wait(1500);
await page.goto(base + '/recipes'); await wait(1200);
await page.getByRole('button', { name: '+ New recipe' }).click(); await wait(500);
say('after the unlock the form opens again', (await page.getByLabel('Name *').count()) === 1);

if (bad.length) bad.forEach((b) => say(b, false));
await browser.close();
process.exit(bad.length ? 1 : 0);

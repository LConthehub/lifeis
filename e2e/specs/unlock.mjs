import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 900 } });
const page = await context.newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = () => page.locator('body').innerText();
const note = () => page.locator('[data-access]').first();
const firstRun = async (patience = 6000) => {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: patience }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    // A brand-new person is met by the two-minute start; the full checklist is one step in.
    // The first question (what bugs you most) comes before the steps: Next passes it by.
    for (let i = 0; i < 3 && await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false) === false && await dialog.getByRole('button', { name: 'Next', exact: true }).isVisible().catch(() => false); i += 1) {
      await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800);
    }
    if (await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Choose everything myself' }).click(); await wait(800); }
    await dialog.getByText('Cooking and groceries', { exact: true }).first().click();
    await dialog.getByText('Projects', { exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
  }
};

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();

// ---------- a project, then the trial ends ----------
await page.goto(base + '/projects'); await wait(1200);
await page.getByRole('button', { name: /\+ New/ }).click(); await wait(400);
let form = page.getByRole('dialog');
await form.getByLabel('What it is *').fill('Shirt dress');
await form.getByRole('button', { name: /Save|Add|Create/ }).first().click(); await wait(1800);
if (!/What it costs/.test(await text())) { await page.getByRole('link', { name: 'Shirt dress' }).first().click(); await wait(1200); }
const budget = page.locator('[data-budget]');
const add = async (what, cost) => {
  await budget.getByLabel('What the money is for').fill(what);
  await budget.getByLabel('Planned cost').fill(cost);
  await budget.getByRole('button', { name: 'Add' }).click(); await wait(700);
};
await add('Linen', '45');
await page.evaluate(() => window.lifeisDevice.saved());
const backdate = () => page.evaluate(() => {
  for (const key of Object.keys(localStorage)) if (key.includes('trial_started')) { localStorage.setItem(key, JSON.stringify(new Date(Date.now() - 15 * 86400000).toISOString())); return key; }
  return null;
});
say('the trial is made to have begun 15 days ago', Boolean(await backdate()));
await page.reload(); await wait(2500);
const ended = page.locator('[data-access="ended"]').first();
say('the trial has ended and the note offers both buttons', await ended.isVisible() && await ended.getByRole('button', { name: 'Unlock Life Is' }).isVisible() && await ended.getByRole('button', { name: 'Restore my purchase' }).isVisible());
const small = await ended.locator('button').evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44).length);
const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
say('the buttons are 44px tall and nothing scrolls sideways', small === 0 && wide);
say('it says what happens: Google Play, no account, nothing sent', /through Google Play/.test(await ended.innerText()) && /No account with us/.test(await ended.innerText()) && /nothing about you is sent/.test(await ended.innerText()));
await page.screenshot({ path: shots + '/unlock-trial-ended-375.png' });
await add('Buttons', '8');
say('while locked, changing the project is refused', /has ended/.test(await budget.innerText()) && !/Buttons/.test(await page.locator('[data-budget] ul').innerText()));

// ---------- unlock with the stand-in for Google ----------
await ended.getByRole('button', { name: 'Unlock Life Is' }).click(); await wait(1500);
say('after Unlock the note is gone', (await page.locator('[data-access]').count()) === 0);
await add('Buttons', '8');
say('and the project can be changed again', /Buttons/.test(await page.locator('[data-budget] ul').innerText()));
await page.goto(base + '/settings/data'); await wait(1500);
let card = page.locator('[data-access]').filter({ hasText: 'unlocked' }).first();
say('settings say Life Is is unlocked', (await card.getAttribute('data-access')) === 'unlocked' && !(await page.getByRole('button', { name: 'Unlock Life Is' }).count()));
await page.screenshot({ path: shots + '/unlock-unlocked-375.png' });

// ---------- a refund: locked again at the next check ----------
await page.evaluate(() => localStorage.removeItem('lifeis.stand-in-google-purchase'));
say('nothing changes before the next check', (await page.evaluate(() => window.lifeisApp.unlock.unlocked())) === true);
await page.evaluate(() => window.lifeisApp.unlock.check()); await wait(1200);
await page.goto(base + '/settings/data'); await wait(1500);
card = page.locator('[data-access]').filter({ hasText: 'Unlocking Life Is' }).first();
say('after the check the app is locked again, and what was entered is still there', (await card.getAttribute('data-access')) === 'ended' && /Nothing you entered has been hidden or removed/.test(await card.innerText()));
await page.goto(base + '/projects'); await wait(1200);
await page.getByRole('link', { name: 'Shirt dress' }).first().click(); await wait(1200);
await add('Zip', '4');
say('changing is refused again, reading still works', /Linen/.test(await text()) && !/Zip/.test(await page.locator('[data-budget] ul').innerText()));

// ---------- restore (Google still has no purchase, then it does) ----------
await page.goto(base + '/settings/data'); await wait(1500);
await page.getByRole('button', { name: 'Restore my purchase' }).click(); await wait(1200);
say('restore with no purchase says so and changes nothing', /no purchase of Life Is/.test(await text()) && (await page.locator('[data-access="ended"]').count()) > 0);
await page.screenshot({ path: shots + '/unlock-nothing-to-restore-375.png' });
await page.evaluate(() => localStorage.setItem('lifeis.stand-in-google-purchase', 'bought'));
await page.getByRole('button', { name: 'Restore my purchase' }).click(); await wait(1500);
say('restore with a purchase unlocks again', (await page.locator('[data-access="unlocked"]').count()) > 0);
await page.screenshot({ path: shots + '/unlock-restored-375.png' });
console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') :'no page errors');
await browser.close();

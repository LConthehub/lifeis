import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import { codeFor, codeMatches, isPcNumber, newPcNumber } from '../../frontend/src/device/pcCode.js';
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('lifeis.try-google-stand-in', 'on'); } catch {} });
let page = await context.newPage();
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
    await dialog.getByText('Food', { exact: true }).first().click();
    await dialog.getByText('Projects', { exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
  }
};

await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();

// The message after the unlock goes through: which one, and closing it.
const said = () => page.locator('[data-unlocked-said]');
const saidHow = async () => ((await said().count()) ? said().getAttribute('data-unlocked-said') : null);
const done = async () => { await page.getByRole('dialog', { name: 'Life Is is unlocked' }).getByRole('button', { name: 'Done' }).click(); await wait(400); };
const row = () => page.locator('[data-unlock-row]');
const line = () => page.locator('[data-home-unlock]');
const tidy = async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('[data-home-unlock] a, [data-home-unlock] button, [data-unlock-row], [data-unlocked-said] button')].every((b) => b.getBoundingClientRect().height >= 44));

// ---------- easy to find: the first row in Settings, and the line on Home ----------
say('no line on Home before the trial starts', (await line().count()) === 0);
await page.goto(base + '/settings'); await wait(1200);
say('Settings starts with Unlock Life Is and the price', /^Unlock Life Is\s+\$14\.99, once\. No subscription\./.test(await row().innerText()) && await tidy());
await row().click(); await wait(1800);
say('it opens the unlock, with its button on the screen', await page.getByRole('button', { name: 'Unlock Life Is' }).evaluate((b) => { const at = b.getBoundingClientRect(); return at.top > 0 && at.bottom < innerHeight; }));
const words = async () => (await page.locator('[data-unlock-words]').innerText()).replace(/\s+/g, ' ');
say('before the trial it says how to try it, when the days start and what comes after', /Try the unlock free for 14 days: all of it but the extra recipes and themes\. The days start when you first add something there\. After that you can still read what you added, but adding or changing in those parts needs the unlock\. You're never charged automatically\.$/.test(await words()));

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
const project = page.url();
await page.goto(base + '/'); await wait(1800);
say('Home says the days left, with the way to unlock', /Free trial: 14 days left\. Unlock for \$14\.99/.test((await line().innerText()).replace(/\s+/g, ' ')) && await tidy());
await page.screenshot({ path: shots + '/unlock-home-line-375.png' });
await line().getByRole('button', { name: 'Hide this' }).click(); await page.reload(); await wait(1800);
say('closed, it stays closed', (await line().count()) === 0);
await page.goto(base + '/settings/data'); await wait(1500);
say('during the trial Settings says the days left and what comes after, and no longer offers to try it', /Your free trial has 14 days left\. After that you can still read what you added/.test(await words()) && !/Try the unlock/.test(await words()));
await page.goto(project); await wait(1500);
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
say('it says what happens: Google Play, no account, nothing sent', /through Google Play/.test(await ended.innerText()) && /No account needed/.test(await ended.innerText()) && /nothing about you is sent/.test(await ended.innerText()));
await page.screenshot({ path: shots + '/unlock-trial-ended-375.png' });
await add('Buttons', '8');
say('while locked, changing the project is refused', /has ended/.test(await budget.innerText()) && !/Buttons/.test(await page.locator('[data-budget] ul').innerText()));
// The refusal also opens the one unlock dialog.
const dialog = page.locator('[data-trial-ended]');
say('the refusal opens the unlock dialog', await dialog.isVisible());

// ---------- unlock with the stand-in for Google, from the dialog ----------
await dialog.getByRole('button', { name: 'Unlock Life Is' }).click(); await wait(1500);
say('unlocking from the dialog closes it, and a message says it went through', (await dialog.count()) === 0 && (await saidHow()) === 'bought' && /Your purchase went through\. Thank you\.\s+Your unlock is yours on this device, for good\./.test(await said().innerText()));
await page.screenshot({ path: shots + '/unlock-said-375.png' });
await page.evaluate(() => window.lifeisApp.unlock.check()); await wait(3000);
say('the keyboard and a screen reader stay in the message', await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')?.querySelector('[data-unlocked-said]'))));
say('the message stays until it is closed, and fits', (await saidHow()) === 'bought' && await tidy());
await page.keyboard.press('Escape'); await wait(400);
say('Escape closes it', (await saidHow()) === null);
say('after Unlock the note is gone', (await page.locator('[data-access]').count()) === 0);
await add('Buttons', '8');
say('and the project can be changed again', /Buttons/.test(await page.locator('[data-budget] ul').innerText()));
await page.goto(base + '/settings/data'); await wait(1500);
let card = page.locator('[data-access]').filter({ hasText: 'unlocked' }).first();
say('settings say Life Is is unlocked', (await card.getAttribute('data-access')) === 'unlocked' && !(await page.getByRole('button', { name: 'Unlock Life Is' }).count()));
await page.screenshot({ path: shots + '/unlock-unlocked-375.png' });
await page.goto(base + '/settings'); await wait(1200);
say('the row in Settings says Unlocked', /^Unlocked\s+Your unlock is yours on this device\./.test(await row().innerText()));
await page.goto(base + '/'); await wait(1800);
say('and Home has no line, and the message is not said again', (await line().count()) === 0 && (await saidHow()) === null);
await page.goto(base + '/settings/data'); await wait(1500);

// ---------- a refund: locked again at the next check ----------
await page.evaluate(() => localStorage.removeItem('lifeis.stand-in-google-purchase'));
say('nothing changes before the next check', (await page.evaluate(() => window.lifeisApp.unlock.unlocked())) === true);
await page.evaluate(() => window.lifeisApp.unlock.check()); await wait(1200);
say('one empty answer from Google Play does not lock a paid phone', (await page.evaluate(() => window.lifeisApp.unlock.unlocked())) === true);
// A refund stays empty: the phone locks once the answers have been empty for 3 days (the first empty answer is made 4 days old here).
await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('empty_since')) localStorage.setItem(k, JSON.stringify(new Date(Date.now() - 4 * 86400000).toISOString())); });
await page.evaluate(async () => { await window.lifeisApp.unlock.check(); await window.lifeisApp.unlock.check(); }); await wait(1200);
await page.goto(base + '/settings/data'); await wait(1500);
card = page.locator('[data-access]').filter({ hasText: 'Unlocking Life Is' }).first();
say('after the check the app is locked again, and what was entered is still there', (await card.getAttribute('data-access')) === 'ended' && /You can still read what you added/.test(await card.innerText()));
say('Settings says what is free, what the unlock adds, and that there is no subscription', /Free for good: 25 recipes/.test(await card.innerText()) && /\$14\.99, once: more recipes, color themes, cooking mode/.test(await card.innerText()) && /No subscription/.test(await card.innerText()));
await page.goto(base + '/'); await wait(1800);
say('closed during the trial, the line on Home comes back once it has ended', /Your trial has ended\. Unlock for \$14\.99/.test((await line().innerText()).replace(/\s+/g, ' ')));
await page.goto(base + '/projects'); await wait(1200);
await page.getByRole('link', { name: 'Shirt dress' }).first().click(); await wait(1200);
await add('Zip', '4');
say('changing is refused again, reading still works', /Linen/.test(await text()) && !/Zip/.test(await page.locator('[data-budget] ul').innerText()));

// ---------- restore (Google still has no purchase, then it does) ----------
await page.goto(base + '/settings/data'); await wait(1500);
await page.getByRole('button', { name: 'Restore my purchase' }).click(); await wait(1200);
say('restore with no purchase says so and changes nothing', /No purchase of Life Is was found with Google Play/.test(await text()) && (await page.locator('[data-access="ended"]').count()) > 0);
await page.screenshot({ path: shots + '/unlock-nothing-to-restore-375.png' });
await page.evaluate(() => localStorage.setItem('lifeis.stand-in-google-purchase', 'bought'));
await page.getByRole('button', { name: 'Restore my purchase' }).click(); await wait(1500);
say('restore with a purchase unlocks again, and says so', (await page.locator('[data-access="unlocked"]').count()) > 0 && (await saidHow()) === 'restored' && /Your purchase is back\./.test(await said().innerText()));
await done();
await page.screenshot({ path: shots + '/unlock-restored-375.png' });
// ---------- the Windows add-on is paused (Dec 15, 2026): an unlocked phone does not offer it ----------
await page.goto(base + '/settings/data'); await wait(1500);
say('an unlocked phone does not offer "Add the Windows version" or $5', (await page.getByRole('button', { name: 'Add the Windows version' }).count()) === 0 && !/Add the Windows version|\$5/.test(await text()));
await page.screenshot({ path: shots + '/unlock-unlocked-no-windows-375.png', fullPage: true });

// ---------- the Windows side: a separate copy, with no stand-in for Google ----------
const winContext = await browser.newContext({ viewport: { width: 375, height: 900 } });
const win = await winContext.newPage();
win.on('pageerror', (e) => bad.push('windows page error: ' + e.message));
const phonePage = page;
page = win;
await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();
await page.goto(base + '/projects'); await wait(1200);
await page.getByRole('button', { name: /\+ New/ }).click(); await wait(400);
form = page.getByRole('dialog');
await form.getByLabel('What it is *').fill('Windows project');
await form.getByRole('button', { name: /Save|Add|Create/ }).first().click(); await wait(1800);
if (!/What it costs/.test(await text())) { await page.getByRole('link', { name: 'Windows project' }).first().click(); await wait(1200); }
const wbudget = page.locator('[data-budget]');
const wadd = async (what, cost) => {
  await wbudget.getByLabel('What the money is for').fill(what);
  await wbudget.getByLabel('Planned cost').fill(cost);
  await wbudget.getByRole('button', { name: 'Add' }).click(); await wait(700);
};
await wadd('Wood', '20');
await page.evaluate(() => window.lifeisDevice.saved());
await backdate(); await page.reload(); await wait(2500);
const wnote = page.locator('[data-access="ended"]').first();
say('on Windows the trial has ended', await wnote.isVisible());
const pcNumber = (await page.locator('[data-pc-number]').first().innerText()).trim();
say('Windows shows a PC number, 8 characters in groups of 4: ' + pcNumber, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(pcNumber));
say('Windows has no buy button and no free unlock', (await page.getByRole('button', { name: /Unlock Life Is|Restore my purchase|Add the Windows version/ }).count()) === 0 && await page.getByLabel('Code from your phone').isVisible());
const free = await page.evaluate(async () => ({ bought: await window.lifeisApp.unlock.buy(), restored: await window.lifeisApp.unlock.restore(), checked: await window.lifeisApp.unlock.check() }));
say('buying, restoring and checking do nothing off a phone', !free.bought.bought && !free.restored.unlocked && !free.checked.unlocked && (await page.locator('[data-access="ended"]').count()) > 0);
await wadd('Nails', '5');
say('so the Windows copy stays locked', /has ended/.test(await wbudget.innerText()));
await page.keyboard.press('Escape'); await wait(300);
await page.screenshot({ path: shots + '/unlock-windows-pc-375.png', fullPage: true });
const wide2 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tall = await page.locator('[data-unlock-windows] button, [data-unlock-windows] input').evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44).length);
say('the Windows screen fits 375px with 44px controls', wide2 && tall === 0);

// ---------- a code for that PC number (the phone no longer makes it; the same maths runs here) ----------
const code = await codeFor(pcNumber);
say('a code is 12 characters in groups of 4: ' + code, /^([A-HJKMNP-Z2-9]{4}-){2}[A-HJKMNP-Z2-9]{4}$/.test(code));

// ---------- typed on the Windows side ----------
page = win;
const field = page.getByLabel('Code from your phone');
const wrong = code.slice(0, -1) + (code.endsWith('2') ? '3' : '2');
await field.fill(wrong); await page.getByRole('button', { name: 'Unlock with this code' }).click(); await wait(800);
say('a wrong code is refused, in words', /does not match this PC/.test(await text()) && (await page.locator('[data-access="ended"]').count()) > 0);
await field.fill(code.toLowerCase().replace(/-/g, ' ')); await page.getByRole('button', { name: 'Unlock with this code' }).click(); await wait(1500);
say('the right code, typed in lower case with spaces, unlocks the PC, and says so', (await page.locator('[data-access]').count()) === 0 && (await saidHow()) === 'code');
await done();
await wadd('Nails', '5');
say('and the Windows copy can be changed', /Nails/.test(await page.locator('[data-budget] ul').innerText()));
await page.reload(); await wait(2500);
await page.goto(base + '/settings/data'); await wait(1500);
say('it stays unlocked after reopening, with no buy buttons', (await page.locator('[data-access="unlocked"]').count()) > 0 && (await page.getByRole('button', { name: /Unlock Life Is|Add the Windows version/ }).count()) === 0);
await page.screenshot({ path: shots + '/unlock-windows-unlocked-375.png' });
await winContext.close();

// ---------- the code maths, by itself ----------
const other = await codeFor('ZZZZ-2222');
say('a code made for one PC number is not the code for another', other !== code && !(await codeMatches('ZZZZ-2222', code)));
say('case, spaces and dashes are forgiven', await codeMatches(pcNumber, code.toLowerCase()) && await codeMatches(pcNumber, code.replace(/-/g, ' ')) && await codeMatches(pcNumber.toLowerCase(), ' ' + code.replace(/-/g, '') + ' '));
say('a wrong or short code is refused', !(await codeMatches(pcNumber, wrong)) && !(await codeMatches(pcNumber, code.slice(0, 8))) && !(await codeMatches(pcNumber, '')));
say('made PC numbers are valid and not all the same', isPcNumber(newPcNumber()) && newPcNumber() !== newPcNumber() && !isPcNumber('K7QM-2XW0'));
console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();

// The free trial on the iPhone: it starts with a tap, never by itself, and nothing typed is lost whichever button is tapped.
// The app tried out in a browser acts as the iPhone through a pretend App Store (frontend/src/device/unlock.js, APPLE_SWITCH in where.js).
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const bad = [];
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
let page;
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = () => page.locator('body').innerText();
const step = () => page.locator('[data-trial-start]');
const store = (says) => page.evaluate((v) => { if (v) localStorage.setItem('lifeis.stand-in-store-says', v); else localStorage.removeItem('lifeis.stand-in-store-says'); }, says);
const keptDay = () => page.evaluate(() => { const key = Object.keys(localStorage).find((k) => k.includes('trial_started')); return key ? localStorage.getItem(key) : null; });
const tap = async (name) => { await step().getByRole('button', { name, exact: true }).click(); await wait(1200); };

/** A new phone, opened and set up. `before` is what the page's storage holds first. */
async function newPhone(before) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript((held) => {
    try { if (!localStorage.getItem('walk.ready')) { for (const [k, v] of Object.entries(held)) localStorage.setItem(k, v); localStorage.setItem('walk.ready', '1'); } } catch { /* no storage on a blank page */ }
  }, before);
  page = await context.newPage();
  page.on('pageerror', (e) => bad.push('page error: ' + e.message));
  await page.goto(base + '/'); await wait(1500);
  await page.getByRole('button', { name: /Start on this phone|Empezar en este/ }).click(); await wait(2500);
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 6000 }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    for (let i = 0; i < 3 && !(await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) && await dialog.getByRole('button', { name: 'Next', exact: true }).isVisible().catch(() => false); i += 1) {
      await dialog.getByRole('button', { name: 'Next', exact: true }).click(); await wait(800);
    }
    if (await dialog.getByRole('button', { name: 'Choose everything myself' }).isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Choose everything myself' }).click(); await wait(800); }
    await dialog.getByText('Food', { exact: true }).first().click();
    await dialog.getByText('Projects', { exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Set up Life Is', exact: true }).click(); await wait(2000);
  }
  return context;
}
/** Fills in a new project and taps Save. */
async function saveProject(name) {
  await page.goto(base + '/projects'); await wait(1200);
  await page.getByRole('button', { name: /\+ New/ }).click(); await wait(400);
  await page.getByLabel('What it is *').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: /Save|Add|Create/ }).first().click(); await wait(1200);
}
const typed = () => page.getByLabel('What it is *').inputValue().catch(() => null);
const APPLE = { 'lifeis.try-apple-stand-in': 'on' };

// ---------- nothing starts by itself ----------
let phone = await newPhone(APPLE);
await page.goto(base + '/projects'); await wait(1200);
say('projects say the trial waits to be started', /Free to try for 14 days, once you start the trial/.test(await text()));
await saveProject('Shirt dress');
say('the first change opens the step, and starts nothing', await step().isVisible() && (await keptDay()) === null);
const words = await step().innerText();
say('it says how long, what it covers, what stops, the price, and what stays free', /free for 14 days/.test(words) && /It covers belongings, upkeep/.test(words) && /In the kitchen it covers cooking mode/.test(words) && /adding or changing in those parts needs the unlock: \$14\.99, once/.test(words) && /still be read and backed up/.test(words) && /Finishing things still works/.test(words) && /kitchen basics are yours for good/.test(words) && /does not add more recipes or themes/.test(words));
say('it names no part this app hides', !/medicine|care for|checkup|check-in|measure/i.test(words));
say('it names only the App Store', /App Store/.test(words) && !/Google/.test(await text()));
const sizes = await step().locator('button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height));
say('three buttons, each 44px tall, and nothing scrolls sideways', sizes.length === 3 && sizes.every((h) => h >= 44) && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.screenshot({ path: shots + '/trial-iphone-step-375.png' });

// ---------- nothing is lost ----------
await tap('Not now');
say('Not now closes the step, keeps the form and every word, and says it is not saved', (await step().count()) === 0 && (await typed()) === 'Shirt dress' && /Not saved yet/.test(await text()) && (await keptDay()) === null);
const again = () => page.getByRole('dialog').getByRole('button', { name: /Save|Add|Create/ }).first().click().then(() => wait(1000));
await again();
await page.keyboard.press('Escape'); await wait(500);
say('Escape closes only the step, never the form under it', (await step().count()) === 0 && (await typed()) === 'Shirt dress');
await again();
await store('cancel'); await tap('Start free trial');
say('backing out in the App Store starts nothing and says what to do', /The trial did not start\. Tap Start free trial when you are ready/.test(await step().innerText()) && (await keptDay()) === null);
await store('pending'); await tap('Start free trial');
say('waiting for approval is said plainly', /waiting for approval in the App Store/.test(await step().innerText()) && (await keptDay()) === null);
await store('unreachable'); await tap('Start free trial');
say('so is an App Store that cannot be reached', /could not be reached/.test(await step().innerText()) && /Try again in a few minutes/.test(await step().innerText()) && (await keptDay()) === null);
await page.screenshot({ path: shots + '/trial-iphone-unreachable-375.png' });
say('and the words typed are still in the form', (await typed()) === 'Shirt dress');

// ---------- started: the held change is made ----------
await store(null); await tap('Start free trial'); await wait(1000);
say('Start free trial starts it, and the project that waited is saved', (await step().count()) === 0 && (await keptDay()) !== null && /Shirt dress/.test(await text()) && (await page.getByLabel('What it is *').count()) === 0);
await page.goto(base + '/projects'); await wait(1200);
say('it is there once, with 14 days left', (await page.getByRole('link', { name: 'Shirt dress' }).count()) === 1 && /14 days left/.test(await text()));
await saveProject('Curtains');
say('the next change asks nothing', (await step().count()) === 0 && /Curtains/.test(await text()));
await page.goto(base + '/settings/data'); await wait(1500);
say('having the trial does not unlock, and Settings no longer offers to start it', (await page.locator('[data-access="trial"]').count()) > 0 && (await page.getByRole('button', { name: 'Start free trial' }).count()) === 0 && await page.getByRole('button', { name: 'Unlock Life Is' }).first().isVisible());
await phone.close();

// ---------- from Settings ----------
phone = await newPhone(APPLE);
await page.goto(base + '/settings/data'); await wait(1500);
const card = page.locator('section[data-access]').first();
say('Settings has the button beside the unlock', await card.getByRole('button', { name: 'Start free trial' }).isVisible() && await card.getByRole('button', { name: 'Unlock Life Is' }).isVisible());
const short = await card.innerText();
say('and says how long, what stops and the price first', /Try the unlock free for 14 days/.test(short) && /adding or changing in those parts needs the unlock/.test(short) && /\$14\.99, once/.test(short) && /never charged automatically/.test(short));
const parts = ['more recipes', 'color themes', 'cooking mode', 'scanning', 'belongings', 'upkeep', 'projects', 'calendar', 'money', 'printing', 'plan 2 weeks', 'leftovers', 'prep reminders', 'recipes from a file or photo', 'store prices', 'preserving', 'house manual', 'home services', 'keys', 'recalls', 'routines', 'garden', 'plans', 'mail', 'media', 'shared costs', 'savings pots', 'tags outside recipes'];
say('and names every part the trial covers', parts.every((p) => short.includes(p)));
say('the price is said once, and nothing calls it all of Life Is or names an add-on', short.split('$14.99').length === 2 && !/all of Life Is|every part|everything|wardrobe|garage|sewing|\$4\.99|\$24\.99/i.test(short));
await page.screenshot({ path: shots + '/trial-iphone-settings-375.png', fullPage: true });
await card.getByRole('button', { name: 'Start free trial' }).click(); await wait(1200);
say('it starts from there too', (await card.getAttribute('data-access')) === 'trial' && /Your free trial started/.test(await card.innerText()));
say('once it has started, the long list goes and the days left show', (await card.locator('[data-unlock-also]').count()) === 0 && /Your free trial has 14 days left/.test(await card.innerText()));
await phone.close();

// ---------- unlocking from the step ----------
phone = await newPhone(APPLE);
await saveProject('Bench');
await tap('Unlock Life Is'); await wait(1000);
say('Unlock Life Is from the step saves the change as well, with no trial', (await step().count()) === 0 && /Bench/.test(await text()) && (await keptDay()) === null);
say('and a message says the purchase went through', /Your purchase went through/.test(await page.locator('[data-unlocked-said]').innerText()));
await phone.close();

// ---------- after a reinstall: Apple still holds the trial, from 10 days ago ----------
phone = await newPhone({ ...APPLE, 'lifeis.stand-in-apple-trial': new Date(Date.now() - 10 * 86400000).toISOString() });
await page.goto(base + '/projects'); await wait(1500);
say('a reinstall carries on from the first day: 4 days left, not 14', /4 days left/.test(await text()));
await page.goto(base + '/settings/data'); await wait(1500);
await page.getByRole('button', { name: 'Restore my purchase' }).click(); await wait(1200);
say('Restore finds the trial but no unlock, and says so', /No unlock was found for this account/.test(await text()) && (await page.locator('[data-access="trial"]').count()) > 0);
await phone.close();

// ---------- cooking mode asks before it opens ----------
phone = await newPhone(APPLE);
await page.goto(base + '/recipes'); await wait(1200);
await page.getByRole('button', { name: '+ New' }).click(); await wait(400);
await page.getByLabel('Name *').fill('Leek soup');
await page.getByLabel(/^Ingredients/).fill('3 leeks');
await page.getByLabel(/^Method/).fill('Slice the leeks.\n\nSoften them.');
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1500);
say('the free kitchen never meets the step', (await step().count()) === 0 && /Leek soup/.test(await text()));
if (!(await page.getByRole('button', { name: 'Start cooking' }).count())) { await page.getByText('Leek soup').first().click(); await wait(1200); }
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
say('cooking mode asks first', await step().isVisible() && (await page.locator('[data-cooking]').count()) === 0);
await tap('Not now');
say('Not now goes back to the recipe', (await page.locator('[data-cooking]').count()) === 0 && /Leek soup/.test(await text()));
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
await tap('Start free trial');
say('and Start opens it', await page.locator('[data-cooking]').isVisible());
await phone.close();

// ---------- in Spanish ----------
phone = await newPhone(APPLE);
await page.evaluate(() => localStorage.setItem('lifeis.language', 'es'));
await page.goto(base + '/settings/data'); await wait(1500);
say('the words are in Spanish too', /Prueba el desbloqueo gratis durante 14 días/.test(await text()) && await page.getByRole('button', { name: 'Empezar prueba gratis' }).isVisible() && !/Start free trial/.test(await text()));
say('and name no hidden part there either', !/medicina|cuidas|medidas/i.test(await page.locator('[data-unlock-words]').innerText()));
await page.screenshot({ path: shots + '/trial-iphone-settings-es-375.png', fullPage: true });
await phone.close();

// ---------- Android is as it was ----------
phone = await newPhone({ 'lifeis.try-google-stand-in': 'on' });
await saveProject('Shelf');
say('on Android the first change just saves and starts the trial', (await step().count()) === 0 && /Shelf/.test(await text()) && (await keptDay()) !== null);
await page.goto(base + '/settings/data'); await wait(1500);
say('and Android never offers a trial to buy', (await page.getByRole('button', { name: 'Start free trial' }).count()) === 0 && /Google Play/.test(await text()));
await phone.close();

console.log(bad.length ? 'FAIL page errors:\n' + [...new Set(bad)].join('\n') : 'ok   no page errors');
await browser.close();

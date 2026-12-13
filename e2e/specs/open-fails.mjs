// A phone whose database won't open gets a way out (frontend/src/device/CouldNotOpen.jsx). The phone is stood in for by the
// browser stand-in, which a walk-through can make fail to open (window.lifeisTryOpenFails). It checks: the screen and its words,
// that "Try again" tries again, that "Start fresh" never touches the old database, that the first screen then comes back and a
// new empty Life Is starts, that the old data is still there when the old name is taken back, and that a new database failing
// too is said in words. At 375px.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
const page = await context.newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = (p = page) => p.locator('body').innerText();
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
const files = (p) => p.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('lifeis-device', 1);
  open.onsuccess = () => { const all = open.result.transaction('files').objectStore('files').getAllKeys(); all.onsuccess = () => resolve(all.result); all.onerror = () => reject(all.error); };
  open.onerror = () => reject(open.error);
}));
const nameKey = (p) => p.evaluate(() => Object.keys(localStorage).find((k) => k.includes('database_name')) ?? null);

// ---------- a phone with something kept on it ----------
await page.goto(base + '/'); await wait(1500);
await page.getByRole('button', { name: /Start on this phone/ }).click(); await wait(2500);
await firstRun();
await page.goto(base + '/recipes'); await wait(1200);
await firstRun(2500);
await page.getByRole('button', { name: '+ New' }).click(); await wait(400);
const form = page.getByRole('dialog');
await form.getByLabel('Name *').fill('Old kept soup');
await form.getByLabel(/^Ingredients/).fill('2 leeks');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
await page.evaluate(() => window.lifeisDevice.saved());
say('something is kept on the phone first', /Old kept soup/.test(await text()));
say('and no other database name is remembered yet', (await nameKey(page)) === null);
const before = await files(page);

// ---------- it won't open ----------
const broken = await context.newPage();
broken.on('pageerror', (e) => bad.push('page error: ' + e.message));
await broken.addInitScript(() => { window.lifeisTryOpenFails = true; });
await broken.goto(base + '/'); await broken.waitForTimeout(2000);
let t = await text(broken);
say('the screen says what happened, with the detail small underneath', /Life Is couldn't open what's kept on this phone\./.test(t) && /Try-out: this database could not be opened\./.test(t));
say('it says plainly, before the button, that the old data stays, is never deleted, and can be taken back from the first screen',
  /What is kept now stays on the phone and is never deleted\./.test(t) && /Use my old data again/.test(t));
say('an open that fails is not called an update that failed', !/update to what is kept here didn't finish/.test(t));
say('it offers Try again and Start fresh on this phone', await broken.getByRole('button', { name: 'Try again', exact: true }).isVisible() && await broken.getByRole('button', { name: 'Start fresh on this phone', exact: true }).isVisible());
say('it fits 375px with every button at least 44px tall', await broken.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('button')].every((b) => b.getBoundingClientRect().height >= 44)));
await broken.screenshot({ path: shots + '/app-could-not-open-375.png', fullPage: true });
await broken.getByRole('button', { name: 'Try again', exact: true }).click(); await broken.waitForTimeout(2000);
say('Try again reloads and, while it still fails, shows the same screen', /couldn't open what's kept on this phone/.test(await text(broken)));

// ---------- start fresh ----------
await broken.getByRole('button', { name: 'Start fresh on this phone', exact: true }).click(); await broken.waitForTimeout(3500);
t = await text(broken);
say('after starting fresh the first screen is back', /Start on this phone/.test(t) && /I have a backup/.test(t) && /I host my own Life Is/.test(t));
say('a new database name is remembered', (await nameKey(broken)) !== null);
const after = await files(broken);
say('the old database is still there, untouched: ' + JSON.stringify(after), before.includes('database') && after.includes('database'));
await broken.getByRole('button', { name: /Start on this phone/ }).click(); await broken.waitForTimeout(2500);
await broken.goto(base + '/recipes'); await broken.waitForTimeout(1500);
say('a new, empty Life Is starts: the old recipe is not in it', !/Old kept soup/.test(await text(broken)));
await broken.close();

// ---------- the old file is really still readable ----------
// The person is back at the first screen (as after a fresh start), and takes the old data again from there.
await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('place')) localStorage.removeItem(k); });
await page.goto(base + '/'); await wait(2000);
say('the first screen offers "Use my old data again"', await page.getByRole('button', { name: 'Use my old data again', exact: true }).isVisible());
await page.getByRole('button', { name: 'Use my old data again', exact: true }).click(); await wait(2500);
await page.goto(base + '/recipes'); await wait(2000);
say('with the old data taken again, the old recipe is still there', /Old kept soup/.test(await text()));

// ---------- a new database that won't open either ----------
const worse = await context.newPage();
worse.on('pageerror', (e) => bad.push('page error: ' + e.message));
await worse.addInitScript(() => { window.lifeisTryOpenFails = 'always'; });
await worse.goto(base + '/'); await worse.waitForTimeout(2000);
await worse.getByRole('button', { name: 'Start fresh on this phone', exact: true }).click(); await worse.waitForTimeout(1500);
t = await text(worse);
say('when a new one will not open either, it says so in words and offers to try again', /couldn't start a new one either/.test(t) && await worse.getByRole('button', { name: 'Start fresh on this phone', exact: true }).isEnabled());
await worse.close();

console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();

// SNAP tags at phone width (375px): nothing about SNAP shows while the setting is off; a person in charge turns it on in Settings;
// grocery lines get a small SNAP tag from the general rules; a hand fix on a food (Counts, Doesn't count, the usual rule) changes
// it; the buggy's total splits into SNAP and Other; the pantry shows the tag. Pictures in shots/snap-tags-*.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const flat = (s) => s.replace(/\s+/g, ' ');
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); return t ? JSON.parse(t) : null; }, [method, address, body]);
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push(((await el.innerText().catch(() => '')).slice(0, 20)) + ' ' + Math.round(box.height)); } }
  return small;
};
const lineOf = async (label) => { const g = (await send('GET', '/api/kitchen/grocery')).find((x) => x.label.toLowerCase() === label); return g ? (await send('GET', '/api/shopping')).lines.find((l) => l.id === g.id) : null; };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

for (const label of ['bananas', 'ground beef', 'paper towels', 'thingamajig']) await send('POST', '/api/kitchen/grocery', { label });
await send('PUT', '/api/kitchen/pantry', { name: 'rice', quantity: 2, unit: 'lb' });

// ---------- Off to begin with: nothing about SNAP anywhere ----------
await page.goto(base + '/groceries'); await wait(1500);
const bodyText = () => page.evaluate(() => document.body.innerText);
say('with SNAP tags off, no tag and no word SNAP on Groceries', (await page.locator('[data-snap-tag]').count()) === 0 && !/SNAP/.test(await bodyText()));
await page.getByRole('button', { name: /bananas: where and what size/ }).click(); await wait(500);
say('with SNAP tags off, the food sheet has no SNAP choice', (await dialog.locator('[data-snap-choice]').count()) === 0 && !/SNAP/.test(await dialog.innerText()));
await page.keyboard.press('Escape'); await wait(300);
await page.goto(base + '/pantry'); await wait(1200);
say('with SNAP tags off, the pantry shows no tag and no word SNAP', (await page.locator('[data-snap-tag]').count()) === 0 && !/SNAP/.test(await bodyText()));

// ---------- Turned on in Settings ----------
await page.goto(base + '/settings/home#snap'); await wait(1500);
const box = page.locator('input[name="snap-on"]');
say('Settings has SNAP / EBT, unchecked', (await box.count()) === 1 && !(await box.isChecked()));
await box.evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/snap-tags-1-setting-off-375.png' });
await box.click(); await wait(900);
say('the setting is kept for the household', (await send('GET', '/api/shopping/snap')).on === true);
say('the words say it is household-wide and rules differ by state and store', /whole household/.test(await page.locator('[data-snap-words]').innerText()) && /state and store/.test(await page.locator('[data-snap-words]').innerText()));
await page.screenshot({ path: shots + '/snap-tags-2-setting-on-375.png' });
await noSideways('Settings with the SNAP section');

// ---------- Tags on the grocery lines ----------
await page.goto(base + '/groceries'); await wait(1500);
const banana = await lineOf('bananas');
const towels = await lineOf('paper towels');
const odd = await lineOf('thingamajig');
say('bananas count, paper towels do not, and an unknown food is not guessed: ' + JSON.stringify([banana.snap, towels.snap, odd.snap]), banana.snap === 'yes' && towels.snap === 'no' && odd.snap === null);
say('the page shows SNAP on the food that counts only (two of the four foods show it)', (await page.locator('[data-snap-tag]').count()) === 2 && (await page.locator('li', { hasText: 'paper towels' }).locator('[data-snap-tag]').count()) === 0);
await page.screenshot({ path: shots + '/snap-tags-3-lines-375.png' });

// ---------- The hand fix ----------
await page.getByRole('button', { name: /thingamajig: where and what size/ }).click(); await wait(500);
say('the food sheet offers Counts, Doesn\'t count and the usual rule, and the register line', (await dialog.locator('[data-snap-choice] input').count()) === 3 && /check at the register/.test(await dialog.innerText()));
const small = await tooSmall([dialog.locator('[data-snap-choice] label')]);
say('the choices are 44px tall: ' + JSON.stringify(small), small.length === 0);
await page.screenshot({ path: shots + '/snap-tags-4-fix-375.png' });
await dialog.locator('[data-snap-fix="yes"]').check();
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
say('"Counts" is kept on the food and the tag shows', (await lineOf('thingamajig')).snap === 'yes' && (await lineOf('thingamajig')).snap_fix === 'yes');
await page.getByRole('button', { name: /bananas: where and what size/ }).click(); await wait(500);
await dialog.locator('[data-snap-fix="no"]').check();
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
say('"Doesn\'t count" wins over the usual rule', (await lineOf('bananas')).snap === 'no');
await page.getByRole('button', { name: /bananas: where and what size/ }).click(); await wait(500);
await dialog.locator('[data-snap-fix="usual"]').check();
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
say('"Use the usual rule" takes the fix away', (await lineOf('bananas')).snap === 'yes' && (await lineOf('bananas')).snap_fix === null);

// ---------- The buggy's total splits ----------
await send('PUT', '/api/shopping/prices/' + banana.id, { cents: 300 });
await send('PUT', '/api/shopping/prices/' + towels.id, { cents: 500 });
for (const l of [banana, towels]) await send('POST', `/api/kitchen/grocery/${l.id}/tick`, { done: true, put_away: false });
await page.goto(base + '/groceries'); await wait(1500);
const snapTotal = await page.locator('[data-snap-total]').innerText();
const otherTotal = await page.locator('[data-other-total]').innerText();
say('the trip card splits into SNAP and Other: ' + snapTotal + ' / ' + otherTotal, snapTotal === '$3.00' && otherTotal === '$5.00');
await page.locator('[data-trip-money]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/snap-tags-5-split-375.png' });
await noSideways('the Groceries page with the split');

// ---------- Pantry ----------
await page.goto(base + '/pantry'); await wait(1200);
say('the pantry shows SNAP on rice', (await page.locator('li', { hasText: 'rice' }).locator('[data-snap-tag]').count()) === 1);
await page.locator('li', { hasText: 'rice' }).getByRole('button').first().click(); await wait(500);
await dialog.getByRole('button', { name: 'Edit food' }).click(); await wait(500);
say('the pantry food editor has the SNAP choice', (await dialog.locator('[data-snap-choice]').count()) === 1);
await dialog.locator('[data-snap-fix="no"]').check();
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
say('a fix from the pantry editor is kept: rice no longer shows SNAP', (await page.locator('li', { hasText: 'rice' }).locator('[data-snap-tag]').count()) === 0);

// ---------- Off again: everything goes ----------
await send('PUT', '/api/shopping/snap', { on: false });
await page.goto(base + '/groceries'); await wait(1500);
say('turned off again, nothing about SNAP shows', (await page.locator('[data-snap-tag]').count()) === 0 && !/SNAP/.test(await bodyText()));

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();

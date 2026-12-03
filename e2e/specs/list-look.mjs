// The look before the grocery list is made, on a phone: what the week needs as to buy, not sure and already in
// the house; one food said two ways is one line; cups are set against pounds; a near name is asked about once.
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
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monday = (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
const day = (plus) => { const d = new Date(monday); d.setDate(d.getDate() + plus); return iso(d); };
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const group = (name) => dialog.locator(`[data-look-group="${name}"]`);

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

for (const [name, quantity, unit] of [['flour', 5, 'lb'], ['eggs', 12, null], ['onions', 3, null], ['olive oil', null, null], ['ricotta', 500, 'g']]) {
  await send('PUT', '/api/kitchen/pantry', { name, quantity, unit });
}
const bread = await send('POST', '/api/kitchen/recipes', { title: 'Sandwich bread', servings: 8, ingredients_text: '4 cups all-purpose flour\n2 large eggs, beaten\n1 cup water\n1 packet yeast', steps_text: 'Bake.' });
const salad = await send('POST', '/api/kitchen/recipes', { title: 'Tomato salad', servings: 4, ingredients_text: '1 red onion, thinly sliced\n4 tomatoes\n2 tbsp olive oil\n1 egg', steps_text: 'Toss.' });
const shells = await send('POST', '/api/kitchen/recipes', { title: 'Stuffed shells', servings: 4, ingredients_text: '2 cups ricotta\n1 lb pasta shells', steps_text: 'Bake.' });
await send('POST', '/api/kitchen/plan', { day: day(0), meal: 'dinner', recipe_id: bread.id });
await send('POST', '/api/kitchen/plan', { day: day(1), meal: 'dinner', recipe_id: salad.id });
await send('POST', '/api/kitchen/plan', { day: day(2), meal: 'dinner', recipe_id: shells.id });

await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'Make the grocery list' }).click(); await wait(1200);
let buy = flat(await group('buy').innerText());
let unsure = flat(await group('unsure').innerText());
let have = flat(await group('have').innerText());
say('to buy: what the pantry does not have', /tomatoes/.test(buy) && /pasta shells/.test(buy) && /yeast/.test(buy));
say('eggs said two ways are one line, and the pantry covers them', /eggs.*3.*You have 12/.test(have) && !/eggs/.test(buy));
say('4 cups of flour is set against 5 lb, and water is never bought', /flour.*4 cups.*You have 5 lb/.test(have) && /water.*Never bought/.test(have));
say('not sure: "some" olive oil, ricotta in grams, and the red onion question', /olive oil.*You have some/.test(unsure) && /ricotta.*can't be compared/.test(unsure) && /Your pantry has onions: 3\. Is that the same thing\?/.test(unsure));
say('nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const small = [];
for (const el of await dialog.locator('button, label').all()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText()).slice(0, 30)); }
say('every control is at least 44px tall' + (small.length ? ': ' + small.join(' | ') : ''), small.length === 0);
await page.screenshot({ path: shots + '/list-look-1.png' });
await dialog.locator('[data-look-ask]').scrollIntoViewIfNeeded(); await wait(300);
await page.screenshot({ path: shots + '/list-look-2-ask.png' });

await dialog.getByRole('button', { name: 'Same' }).click(); await wait(1200);
have = flat(await group('have').innerText());
say('"Same" joins red onion into onions, which the pantry has', /onions\s*\(red onion\).*You have 3/.test(have) && !/Is that the same thing/.test(flat(await dialog.innerText())));
await page.screenshot({ path: shots + '/list-look-3-after-same.png' });

await dialog.getByLabel('Put ricotta on the list').uncheck();
await dialog.getByLabel('Put eggs on the list').check();
await dialog.locator('button', { hasText: 'Make the list' }).scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/list-look-4-bottom.png' });
await dialog.locator('button', { hasText: 'Make the list' }).click(); await wait(1500);
const list = (await send('GET', '/api/kitchen/grocery')).map((g) => g.label).sort();
say('the list has what was decided: eggs added, ricotta left off: ' + list.join(', '), list.join() === 'eggs,pasta shells,tomatoes,yeast');
await page.screenshot({ path: shots + '/list-look-5-groceries.png' });

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();

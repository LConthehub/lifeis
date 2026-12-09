// Two shopping lists, at phone width (375px). Cold food last: on the grocery list the fridge foods come after every aisle
// and the freezer foods after those, each kept in the store's own aisle order, a food known cold from the pantry's place
// or else its aisle, with a setting to turn it off and one short line why. The next-trip list: a line moves off today's
// list with one tap, a sale end day is typed or read from the savings book, a sale that ends before the next trip gets a
// short warning, and the list joins today's list once the trip is done (the after-trip card says so).
// Pictures in shots/shopping-lists-*.png.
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
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const dark = async (on) => page.evaluate((v) => document.documentElement.classList.toggle('dark', v), on);
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const idOf = async (label) => (await send('GET', '/api/kitchen/grocery')).find((g) => g.label.toLowerCase() === label)?.id;
// The groups of the list, in order, each with the lines in it.
const groups = () => page.evaluate(() => [...document.querySelectorAll('main h2')].filter((h) => h.nextElementSibling?.tagName === 'UL' && h.parentElement.className.includes('mb-3'))
  .map((h) => ({ name: h.childNodes[0].textContent.trim(), lines: [...h.nextElementSibling.querySelectorAll('li > span:first-of-type')].map((s) => s.innerText.split('\n')[0].trim()) })));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---------- cold and frozen last ----------
const foods = [['plums', 'Produce'], ['rye bread', 'Bakery'], ['lentils', 'Pantry'], ['salmon', 'Meat'], ['kefir', 'Dairy'], ['edamame', 'Frozen'], ['sorbet', 'Frozen']];
for (const [label] of foods) await send('POST', '/api/kitchen/grocery', { label });
const known = await send('GET', '/api/kitchen/ingredients');
for (const [name, aisle] of foods) await send('PUT', `/api/kitchen/ingredients/${known.find((i) => i.name === name).id}`, { aisle });
// The pantry says where two of them live; the others are told by their aisle.
await send('PUT', '/api/kitchen/pantry', { name: 'kefir', quantity: 1, location: 'fridge' });
await send('PUT', '/api/kitchen/pantry', { name: 'edamame', quantity: 1, location: 'freezer' });
const stores = await send('POST', '/api/shopping/stores', { name: 'Cold Test Mart' });
const mart = stores.find((s) => s.name === 'Cold Test Mart');
await send('PUT', `/api/shopping/stores/${mart.id}/aisles`, { aisles: ['Produce', 'Bakery', 'Pantry', 'Meat', 'Dairy', 'Frozen'] });
await send('PUT', '/api/shopping/settings', { store: 'Cold Test Mart' });
await page.goto(base + '/groceries'); await wait(1800);
let g = await groups();
const names = g.map((x) => x.name);
say('the groups end with Fridge, then Freezer: ' + names.join(' > '), names.slice(-2).join() === 'Fridge,Freezer');
say('the aisles before them keep the store order: ' + names.join(' > '), ['Produce', 'Bakery', 'Pantry'].every((a, i, all) => names.indexOf(a) >= 0 && (i === 0 || names.indexOf(a) > names.indexOf(all[i - 1]))));
const fridge = g.find((x) => x.name === 'Fridge').lines.map((l) => l.replace(/\s+(Meat|Dairy).*/, ''));
say('the fridge foods keep the store order inside (salmon, then kefir): ' + JSON.stringify(g.find((x) => x.name === 'Fridge').lines), fridge[0].startsWith('salmon') && fridge[1].startsWith('kefir'));
say('the freezer comes very last, and a food the pantry keeps in the freezer is there: ' + JSON.stringify(g.at(-1).lines), g.at(-1).lines.some((l) => l.startsWith('edamame')) && g.at(-1).lines.some((l) => l.startsWith('sorbet')));
const why = await page.locator('[data-cold-last]').innerText();
say('one short line says why: ' + flat(why), /Fridge and freezer foods go at the end, so they stay cold/.test(why));
await page.locator('[data-cold-last]').scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-lists-1-cold-last-375.png' });
const listCard = page.locator('main h2', { hasText: 'Fridge' }).first();
await listCard.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-lists-2-cold-groups-375.png' });
await noSideways('the list with cold food last');
const small0 = await tooSmall([page.locator('[data-cold-last] label'), page.locator('main li button'), page.locator('main li input:not([type=checkbox])')]);
say('its controls are 44px: ' + JSON.stringify(small0), small0.length === 0);
// Turned off: the aisles run in the store order alone, with no Fridge or Freezer group.
await page.locator('[data-cold-last] input').click(); await wait(900);
g = await groups();
say('turned off, there is no Fridge or Freezer group', !g.some((x) => x.name === 'Fridge' || x.name === 'Freezer') && g.some((x) => x.name === 'Dairy') && g.some((x) => x.name === 'Frozen'));
await page.reload(); await wait(1500);
say('and it stays off after a reload', (await page.locator('[data-cold-last] input').isChecked()) === false);
await page.locator('[data-cold-last] input').click(); await wait(900);
say('turned on again', (await groups()).some((x) => x.name === 'Freezer'));

// ---------- the next-trip list ----------
await page.locator('[data-next-trip-add="rye bread"]').scrollIntoViewIfNeeded();
await page.locator('[data-next-trip-add="rye bread"]').click(); await wait(1200);
say('one tap moves a line off today\'s list', !(await idOf('rye bread')) && (await page.locator('[data-next-item="rye bread"]').count()) === 1);
const said = flat(await page.locator('main p[class*="bg-life-50"]').first().innerText().catch(() => ''));
say('and says when it comes back: ' + said, /It joins this list once this trip is done/.test(said));
// Typed in, with the day its sale ends.
await send('POST', '/api/kitchen/next-trip', { label: 'coffee beans', sale_until: day(1) });
await send('POST', '/api/kitchen/next-trip', { label: 'tea bags', sale_until: day(-1) });
await send('POST', '/api/kitchen/next-trip', { label: 'olive oil', sale_until: day(90) });
await send('POST', '/api/shopping/book', { store: 'Cold Test Mart', text: 'Oat milk 1.00', starts_on: day(-1), expires_on: day(2) });
await page.getByLabel('Add to the next-trip list').fill('oat milk'); await page.getByRole('button', { name: 'Keep', exact: true }).click(); await wait(1200);
const view = await send('GET', '/api/kitchen/next-trip');
const section = page.locator('[data-next-trip]');
const t = flat(await section.innerText());
say('the rule is on the screen: ' + t.slice(0, 90), /They join the list once this trip is done/.test(t));
const soon = view.likely_day > day(1);
say('a sale that ends before the next trip gets a warning: ' + (await section.locator('[data-next-item="coffee beans"] [data-next-sale]').innerText()), soon === ((await section.locator('[data-next-item="coffee beans"] [data-next-sale]').getAttribute('data-next-sale')) === 'warn'));
say('a sale that has ended says so', /Sale ended/.test(await section.locator('[data-next-item="tea bags"] [data-next-sale]').innerText()));
say('a sale far off is no warning', (await section.locator('[data-next-item="olive oil"] [data-next-sale]').getAttribute('data-next-sale')) === 'ok');
say('a food with a savings-book deal takes its end day', /savings book/.test(await section.locator('[data-next-item="oat milk"]').innerText()));
await section.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-lists-3-next-trip-375.png' });
const small1 = await tooSmall([section.locator('button'), section.locator('label'), section.locator('input')]);
say('the next-trip list has 44px controls: ' + JSON.stringify(small1), small1.length === 0);
await noSideways('the next-trip list');
await dark(true);
await section.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-lists-4-next-trip-dark-375.png' });
await dark(false);
await section.locator('[data-next-item="olive oil"]').getByLabel(/Day the sale ends/).fill(day(120)); await wait(900);
say('a sale day can be changed', (await send('GET', '/api/kitchen/next-trip')).items.find((i) => i.label === 'olive oil').sale.until === day(120));
await section.locator('[data-next-item="tea bags"] [data-next-now]').click(); await wait(1200);
say('one can go on the list right now', !!(await idOf('tea bags')) && (await section.locator('[data-next-item="tea bags"]').count()) === 0);
await section.getByRole('button', { name: 'Take olive oil off the next-trip list' }).click(); await wait(900);
say('or be taken off', (await section.locator('[data-next-item="olive oil"]').count()) === 0);

// ---------- once this trip is done ----------
for (const [label, cents] of [['plums', 300], ['lentils', 200]]) {
  const id = await idOf(label);
  await send('POST', `/api/kitchen/grocery/${id}/tick`, { done: true, put_away: false });
  await send('PUT', `/api/shopping/prices/${id}`, { cents, assumed: false });
}
await page.goto(base + '/groceries'); await wait(1500);
await page.locator('[data-done-at="Cold Test Mart"]').click(); await wait(600);
await dialog.locator('[data-trip-total]').fill('5.00');
await dialog.locator('[data-trip-save]').click(); await wait(1800);
const after = page.locator('[data-trip-after]');
const card = flat(await after.innerText());
say('the card says what joined the list: ' + card.slice(card.indexOf('Now on')), /Now on the list from your next-trip list: .*coffee beans/.test(card) && /oat milk/.test(card));
const onList = (await send('GET', '/api/kitchen/grocery')).map((x) => x.label);
say('the next-trip things are on the list, and the next-trip list is empty', ['coffee beans', 'oat milk'].every((x) => onList.includes(x)) && (await send('GET', '/api/kitchen/next-trip')).items.length === 0);
await after.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-lists-5-after-trip-375.png' });
await noSideways('the page after the trip');

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();

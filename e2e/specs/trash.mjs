// The trash: a recipe and a place are deleted, wait in Settings > Your data > Trash, and come back whole (the recipe's
// lines, and the rice that was in the place goes back in it). One is deleted for good. At phone width (375px), with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
const outside = new Set();
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && u.protocol.startsWith('http')) outside.add(u.host); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = (name) => page.screenshot({ path: `${shots}/trash-${name}-375.png`, fullPage: true });
const trash = page.locator('[data-trash]');
// A fresh page each time: going to the same address with only a # does not load it again.
const openTrash = async () => { await page.goto(base + '/'); await wait(500); await page.goto(base + '/settings/data#trash'); await wait(1200); };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---------- An empty trash ----------
await openTrash();
say('an empty trash says so', /Nothing in the trash\./.test(await trash.innerText()));

// ---------- A recipe and a place are deleted ----------
const bread = await send('POST', '/api/kitchen/recipes', { title: 'Banana bread', ingredients_text: '3 bananas\n2 cups flour\n1 tsp baking soda' });
const shelf = (await send('POST', '/api/things/places', { name: 'Top shelf' })).find((p) => p.name === 'Top shelf');
await send('PUT', '/api/kitchen/pantry', { name: 'Rice', quantity: 2, unit: 'bag', place_id: shelf.id });
await send('DELETE', `/api/kitchen/recipes/${bread.id}`);
await send('DELETE', `/api/things/places/${shelf.id}`);
const rice = () => send('GET', '/api/kitchen/pantry').then((all) => (Array.isArray(all) ? all : all.items ?? []).find((p) => /rice/i.test(p.name)));
say('the rice is no longer in a place once the place is deleted', (await rice())?.place_id == null);
const listed = await send('GET', '/api/trash');
say('the trash address lists both: ' + JSON.stringify(listed).slice(0, 200), Array.isArray(listed) && listed.length === 2);

await openTrash();
let t = await trash.innerText();
say('both wait in the trash, newest first, with where they were and when they go for good: ' + JSON.stringify(t.slice(0, 200)),
  /Top shelf[\s\S]*Places · Deleted [A-Z][a-z]{2} \d+ · Gone for good [A-Z][a-z]{2} \d+[\s\S]*Banana bread[\s\S]*Recipes/.test(t));
say('it says only you see it', /Only visible to you\./.test(t));
await trash.scrollIntoViewIfNeeded();
await shot('two');

// ---------- Bring back ----------
await page.getByRole('button', { name: 'Bring back Banana bread' }).click(); await wait(800);
t = await trash.innerText();
say('bringing it back says where it went', /"Banana bread" is back in Recipes\./.test(t));
const back = await send('GET', `/api/kitchen/recipes/${bread.id}`);
say('the recipe is back with the same id and all three lines', back?.title === 'Banana bread' && (back.lines ?? back.ingredients ?? []).length >= 3);
await page.getByRole('button', { name: 'Bring back Top shelf' }).click(); await wait(800);
say('the rice is back in the place', (await rice())?.place_id === shelf.id);
say('the trash is empty again', /Nothing in the trash\./.test(await trash.innerText()));

// ---------- Delete for good ----------
const toast = await send('POST', '/api/kitchen/recipes', { title: 'Toast', ingredients_text: '2 slices bread' });
await send('DELETE', `/api/kitchen/recipes/${toast.id}`);
await openTrash();
await page.getByRole('button', { name: 'Delete Toast for good' }).click(); await wait(300);
say('deleting for good asks first and says it cannot come back', /Delete "Toast" for good\? It can't be brought back\./.test(await trash.innerText()));
await shot('for-good');
await page.getByRole('button', { name: 'Yes, delete it' }).click(); await wait(800);
t = await trash.innerText();
say('then it is gone, and the trash says so', /"Toast" is deleted for good\./.test(t) && /Nothing in the trash\./.test(t));

say('Settings fits 375px with no sideways scroll', await noSideways());
say('controls are at least 44px tall: ' + JSON.stringify(await tooSmall([trash.locator('button')])), (await tooSmall([trash.locator('button')])).length === 0);
say('the browser itself never talked to anyone but Life Is: ' + ([...outside].join(', ') || 'no one'), outside.size === 0);
console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();

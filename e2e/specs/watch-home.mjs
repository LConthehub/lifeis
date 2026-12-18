// The grocery list, today's meals and "add a grocery item" on the watch, in a browser. There is no watch here: the page
// is handed a stand-in (window.lifeisTryWatch) that keeps every home picture it is shown and lets this walk-through
// send what the watch would (a check, an added line). It checks the page's side only: what the watch is handed, that a
// check and an added line are applied through the same addresses the Groceries page uses, that a check for a line that
// is gone does nothing and fails nothing, and that a fresh picture follows. The watch app and the iPhone's own code are
// not run here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const standIns = () => {
  const watch = { homes: [], listeners: [] };
  window.lifeisTryWatch = {
    show: async () => {},
    showHome: async ({ home }) => { watch.homes.push(JSON.parse(home)); },
    addListener: async (name, handler) => { const entry = { name, handler }; watch.listeners.push(entry); return { remove: () => { watch.listeners = watch.listeners.filter((e) => e !== entry); } }; },
  };
  window.playWatch = { last: () => watch.homes[watch.homes.length - 1] ?? null, count: () => watch.homes.length, send: (m) => watch.listeners.filter((e) => e.name === 'fromWatch').forEach((e) => e.handler(m)) };
};
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(standIns);
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const last = () => page.evaluate(() => window.playWatch.last());
const count = () => page.evaluate(() => window.playWatch.count());
const listed = async () => (await send('GET', '/api/kitchen/grocery')).filter((g) => /^Watch walk /.test(g.label));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);

// ---- Sent after sign-in ----
let pic = await last();
check('a home picture is sent to the watch after sign-in, with the watch\'s words', Boolean(pic) && Array.isArray(pic.groceries) && Array.isArray(pic.today) && pic.words?.groceries === 'Groceries' && pic.words.today === 'Today' && pic.at > 0, JSON.stringify(pic).slice(0, 300));

// ---- The list and today's meals ----
const today = await page.evaluate(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
await send('POST', '/api/kitchen/grocery', { label: 'Watch walk oats' });
await send('POST', '/api/kitchen/grocery', { label: 'Watch walk limes' });
const meal = await send('POST', '/api/kitchen/plan', { day: today, meal: 'dinner', title: 'Watch walk Tomato Stew' });
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1200);
pic = await last();
const oats = pic.groceries.find((g) => /^Watch walk oats/.test(g.text));
const limes = pic.groceries.find((g) => /^Watch walk limes/.test(g.text));
check('when the page is shown again, the picture holds the grocery lines (id, text, done)', Boolean(oats && limes) && Number.isInteger(oats.id) && oats.done === false, JSON.stringify(pic.groceries.slice(0, 4)));
check('and today\'s planned meal, with its meal name', pic.today.some((m) => m.label === 'Dinner' && m.title === 'Watch walk Tomato Stew'), JSON.stringify(pic.today));
check('the list is capped at 150 lines', pic.groceries.length <= 150);

// ---- A check on the watch ----
let before = await count();
await page.evaluate(([id]) => window.playWatch.send({ kind: 'grocery', id, done: true, at: Date.now() }), [oats.id]);
await wait(1500);
const afterCheck = await listed();
check('a check from the watch checks the line off in Life Is', afterCheck.find((g) => g.id === oats.id)?.done === true && afterCheck.find((g) => g.id === limes.id)?.done === false, JSON.stringify(afterCheck.map((g) => [g.label, g.done])));
pic = await last();
check('a fresh picture is sent after it, showing the line checked', (await count()) > before && pic.groceries.find((g) => g.id === oats.id)?.done === true);

// An older check for the same line does not undo a newer one.
await page.evaluate(([id]) => window.playWatch.send({ kind: 'grocery', id, done: false, at: Date.now() - 60_000 }), [oats.id]);
await wait(1000);
check('an older check for the same line changes nothing', (await listed()).find((g) => g.id === oats.id)?.done === true);

// ---- A line added on the watch ----
before = await count();
await page.evaluate(() => window.playWatch.send({ kind: 'addGrocery', text: 'Watch walk dish soap', at: Date.now() }));
await wait(1500);
check('a line typed or spoken on the watch is added to the list', (await listed()).some((g) => g.label === 'Watch walk dish soap'), JSON.stringify((await listed()).map((g) => g.label)));
check('and a fresh picture follows with it', (await count()) > before && (await last()).groceries.some((g) => /^Watch walk dish soap/.test(g.text)));
await page.evaluate(() => window.playWatch.send({ kind: 'addGrocery', text: '   ', at: Date.now() })); await wait(500);

// ---- A check for a line that is gone ----
const failedBefore = bad.length;
before = await count();
await page.evaluate(() => window.playWatch.send({ kind: 'grocery', id: 99999999, done: true, at: Date.now() }));
await page.evaluate(() => window.playWatch.send({ kind: 'place', id: 1, step: 1, cs: [], at: Date.now() }));   // not ours: ignored
await wait(1500);
check('a check for a line that no longer exists does nothing and causes no failed request', bad.length === failedBefore, bad.slice(failedBefore).join('; '));
check('a fresh picture is sent afterwards', (await count()) > before);
check('lines are all still unchanged', (await listed()).length === 3);

// ---- "We're out of it" ----
const food = await send('PUT', '/api/kitchen/pantry', { name: 'Watch walk rice', quantity: 2 });
const lowFood = await send('PUT', '/api/kitchen/pantry', { name: 'Watch walk beans', quantity: 1, low_at: 3 });
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1200);
pic = await last();
const rice = (pic.pantry ?? []).find((p) => p.name === 'Watch walk rice');
const beans = (pic.pantry ?? []).find((p) => p.name === 'Watch walk beans');
check('the picture carries pantry names (id and name only), capped at 150', Array.isArray(pic.pantry) && pic.pantry.length <= 150 && Boolean(rice && beans) && Number.isInteger(rice.id) && Object.keys(rice).every((k) => ['id', 'name', 'onList'].includes(k)), JSON.stringify((pic.pantry ?? []).slice(0, 3)));
check('foods running low come before the others', pic.pantry.findIndex((p) => p.id === beans.id) < pic.pantry.findIndex((p) => p.id === rice.id));
check('the watch\'s words for it are in the picture', pic.words.outTitle === "We're out of it" && pic.words.onList === 'On the list' && Boolean(pic.words.noPantry));
before = await count();
const pantryBefore = await send('GET', '/api/kitchen/pantry');
await page.evaluate(([id]) => window.playWatch.send({ kind: 'outOf', id, at: Date.now() }), [rice.id]);
await wait(1500);
check('"out of it" puts the food on the grocery list', (await send('GET', '/api/kitchen/grocery')).some((g) => g.label === 'Watch walk rice' && !g.done));
const pantryAfter = await send('GET', '/api/kitchen/pantry');
check('and changes nothing in the pantry', JSON.stringify(pantryAfter.items.map((p) => [p.id, p.quantity])) === JSON.stringify(pantryBefore.items.map((p) => [p.id, p.quantity])));
check('a fresh picture follows, showing the food as on the list', (await count()) > before && (await last()).pantry.find((p) => p.id === rice.id)?.onList === true);
await page.evaluate(([id]) => window.playWatch.send({ kind: 'outOf', id, at: Date.now() + 5 }), [rice.id]);
await wait(1000);
check('the same food again does not add a second line', (await send('GET', '/api/kitchen/grocery')).filter((g) => g.label === 'Watch walk rice').length === 1);
const failedOut = bad.length;
await page.evaluate(() => window.playWatch.send({ kind: 'outOf', id: 99999999, at: Date.now() }));
await wait(1200);
check('"out of it" for a food that does not exist does nothing and causes no failed request', bad.length === failedOut, bad.slice(failedOut).join('; '));
check('project steps are not on the watch yet: the picture has no projects key', !('projects' in (await last())));

// ---- Tidy up ----
for (const g of (await send('GET', '/api/kitchen/grocery')).filter((x) => x.label === 'Watch walk rice')) await send('DELETE', `/api/kitchen/grocery/${g.id}`);
await send('DELETE', `/api/kitchen/pantry/${food.id}`);
await send('DELETE', `/api/kitchen/pantry/${lowFood.id}`);
// ---- Tidy up the rest ----
for (const g of await listed()) await send('DELETE', `/api/kitchen/grocery/${g.id}`);
await send('DELETE', `/api/kitchen/plan/${meal.id}`);
check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();

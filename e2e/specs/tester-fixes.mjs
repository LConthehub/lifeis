// What the first closed testers found: a blank screen while Life Is opens, Spanish weekdays among English
// words on a phone set to Spanish, and the bottom bar riding up on top of the keyboard.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
process.on('uncaughtException', (e) => { check(`stopped: ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`, false); process.exit(1); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, locale: 'es-ES' })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));

// Life Is is slow to answer the first time: something is on the screen meanwhile.
let release;
const held = new Promise((done) => { release = done; });
await page.route('**/api/auth/status', async (route) => { await held; await route.continue(); });
await page.goto(base + '/'); await page.waitForTimeout(800);
check('while Life Is opens, the screen says so, in the phone\'s own Spanish', await page.getByText('Abriendo…').isVisible());
await page.screenshot({ path: `${shots}/tester-opening.png` });
release();
// Someone who picks English on a phone set to Spanish gets English all through, dates too.
await page.waitForTimeout(800);
await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'en'));
await page.reload(); await page.waitForTimeout(1500);

await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);

await page.goto(`${base}/week`); await page.waitForTimeout(1500);
// A tester: "you must scroll to reach today". This week starts with today, and the days gone by come after the rest.
{
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = new Date(), gone = (now.getDay() + 6) % 7;
  const keys = () => page.locator('section[data-day]').evaluateAll((els) => els.map((e) => e.dataset.day));
  const seen = await keys();
  check('this week starts with today and still has all seven days', seen[0] === iso(now) && new Set(seen).size === 7, seen.join());
  check("today is on the first screen", (await page.locator(`section[data-day="${iso(now)}"]`).boundingBox()).y < 600);
  await page.screenshot({ path: `${shots}/week-opens-on-today.png`, fullPage: false });
  if (gone) {
    check('the days gone by are under their own heading', await page.locator('[data-earlier]').innerText() === 'Earlier this week');
    await page.locator('[data-next-week]').click(); await page.waitForTimeout(800);
    const next = await keys();
    check('Next week shows Monday to Sunday', next.length === 7 && next[0] > iso(now) && next.join() === [...next].sort().join(), next.join());
    await page.getByRole('button', { name: 'This week' }).click(); await page.waitForTimeout(800);
  }
}
const week = await page.locator('main').innerText();
check('a phone set to Spanish still gets English weekdays', /Monday|Tuesday|Wednesday/.test(week) && !/lunes|martes|miércoles/i.test(week), week.slice(0, 200));
await page.screenshot({ path: `${shots}/tester-week.png` });

// A week with only typed-in meals: the list says why it is empty, and what the meals need can be added on the spot.
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
for (const line of await send('GET', '/api/kitchen/grocery')) await send('DELETE', `/api/kitchen/grocery/${line.id}`);
await send('POST', '/api/kitchen/plan', { day: today, meal: 'dinner', title: 'Taco night' });
await page.goto(`${base}/groceries`); await page.waitForTimeout(1500);
const empty = await page.locator('[data-empty-list]').innerText();
check('an empty list names the typed-in meal and says to add what it needs', /Taco night has no recipe, so nothing was added for it\. Add what it needs in the box above\./.test(empty), empty);
await page.screenshot({ path: `${shots}/tester-typed-groceries.png` });
await page.goto(`${base}/week`); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Make the grocery list' }).click(); await page.waitForTimeout(1200);
const look = page.getByRole('dialog');
const said = await look.locator('[data-typed-meals]').innerText();
check('before the list: the typed-in meal is named, with why', /Taco night has no recipe, so Life Is can't tell what it needs\./.test(said), said);
await look.getByLabel('Add to the list').fill('tortillas');
await look.getByRole('button', { name: 'Add', exact: true }).click(); await page.waitForTimeout(800);
check('what was added is said back', /On the list: tortillas\./.test(await look.locator('[data-typed-added]').innerText()));
const short = [];
for (const el of await look.locator('button, input').all()) { const box = await el.boundingBox(); if (box && box.height < 43.5) short.push(await el.evaluate((n) => n.outerHTML.slice(0, 60))); }
check('every control there is at least 44px tall', short.length === 0, short.join(' | '));
check('nothing scrolls sideways there', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.screenshot({ path: `${shots}/tester-typed-look.png` });
await look.getByRole('button', { name: 'Go to the grocery list' }).click(); await page.waitForTimeout(1500);
check('it lands on Groceries with the item on the list', /\/groceries$/.test(page.url()) && /tortillas/.test(await page.locator('main').innerText()));
for (const line of await send('GET', '/api/kitchen/grocery')) await send('DELETE', `/api/kitchen/grocery/${line.id}`);
for (const meal of await send('GET', `/api/kitchen/plan?start=${today}&days=1`)) if (meal.title === 'Taco night') await send('DELETE', `/api/kitchen/plan/${meal.id}`);

// The other way round: the app in Spanish writes its dates in Spanish.
await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'es'));
await page.goto(`${base}/week`); await page.waitForTimeout(1500);
const semana = await page.locator('main').innerText();
check('the app in Spanish gets Spanish weekdays', /lunes|martes|miércoles/i.test(semana) && !/Monday|Tuesday|Wednesday/.test(semana), semana.slice(0, 200));
await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'en'));

await page.goto(`${base}/groceries`); await page.waitForTimeout(1500);
const bar =page.getByRole('navigation', { name: 'Home and sections' });
check('the bar is along the bottom', await bar.isVisible());
await page.locator('main input:not([type]), main input[type=text], main textarea').first().click();
check('a box with the focus and no keyboard keeps the bar', await bar.isVisible());
await page.setViewportSize({ width: 393, height: 480 }); await page.waitForTimeout(300);
check('with the keyboard up, the bar is out of the way', await bar.isHidden());
await page.screenshot({ path: `${shots}/tester-keyboard.png` });
await page.setViewportSize({ width: 393, height: 852 }); await page.waitForTimeout(300);
check('keyboard closed, the box still focused: the bar is back', await bar.isVisible());

await browser.close();

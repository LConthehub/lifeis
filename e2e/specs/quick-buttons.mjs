// The quick buttons and the find box. On Home, in the top bar (beside "Life is home" from 768px up, a second line on a phone):
// Shop, Cook, and the project being worked on. On every
// other page one gold button opens the same three. Shop opens the list ready for the store, Cook opens cooking mode at
// today's meal, and the find box and the top search both find a line on the grocery list.
// Pictures in e2e/shots: quick-*.png, at phone and tablet size, light and dark.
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
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const snap = (name) => page.screenshot({ path: `${shots}/quick-${name}.png` });
const dark = (on) => page.evaluate((d) => document.documentElement.classList.toggle('dark', d), on);
const size = async (width, height) => { await page.setViewportSize({ width, height }); await wait(300); };
const row = page.locator('[data-quick-row]');
const gold = page.locator('[data-quick-gold] > button');
const menu = page.locator('[data-quick-menu]');
/** The bar: everything in its first line sits on one line and inside the screen, and the page does not scroll sideways. */
const bar = () => page.evaluate(() => {
  const line = document.querySelector('[data-bar-line]');
  const parts = [...line.querySelectorAll('a, button')].filter((el) => el.offsetParent !== null && !el.closest('[data-quick-menu]') && !(window.innerWidth < 768 && el.closest('[data-quick-row]'))).map((el) => el.getBoundingClientRect());
  const mid = parts.map((r) => (r.top + r.bottom) / 2);
  return { one: Math.max(...mid) - Math.min(...mid) < 8, inside: parts.every((r) => r.left >= 0 && r.right <= window.innerWidth + 0.5), wide: document.documentElement.scrollWidth <= window.innerWidth,
    apart: parts.every((r, i) => i === 0 || r.left >= parts[i - 1].right - 0.5) };
});
const barOk = async (what) => { const b = await bar(); say(`${what}: the bar is one line, inside the screen, nothing overlapping ${JSON.stringify(b)}`, b.one && b.inside && b.wide && b.apart); };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---------- With nothing open ----------
say('Home has Shop and Cook, and nothing else while no project is open: ' + flat(await row.innerText()), flat(await row.innerText()) === 'Shop Cook');
await row.locator('[data-quick="cook"]').click(); await wait(1000);
say('with no meal planned, Cook opens the recipes', /\/recipes$/.test(page.url()));

const stew = await send('POST', '/api/kitchen/recipes', { title: 'Chicken and rice skillet', servings: 4, ingredients_text: '2 lb chicken thighs\n2 cups rice', steps_text: 'Brown the chicken.\nAdd the rice and simmer.' });
const now = await page.evaluate(() => { const d = new Date(); return { day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, hour: d.getHours() }; });
await send('POST', '/api/kitchen/plan', { day: now.day, meal: now.hour < 11 ? 'breakfast' : now.hour < 16 ? 'lunch' : 'dinner', recipe_id: stew.id });
const fix = await send('POST', '/api/projects', { name: 'Dishwasher repair', activity: 'Home repair', status: 'active' });
for (const name of ['Costco', 'Grocery Outlet', 'Walmart']) await send('POST', '/api/shopping/stores', { name });
for (const label of ['12 eggs', '5 lb rice', '2 lb chicken thighs', 'butter', 'jalapeño', 'paper towels', 'crackers', 'oat milk']) await send('POST', '/api/kitchen/grocery', { label });
const lines = await send('GET', '/api/kitchen/grocery');
const idOf = (label) => lines.find((g) => g.label === label).id;
for (const [label, store] of [['eggs', 'Costco'], ['rice', 'Costco'], ['chicken thighs', 'Costco'], ['butter', 'Costco'], ['jalapeño', 'Grocery Outlet'], ['crackers', 'Grocery Outlet'], ['oat milk', 'Walmart']]) await send('PUT', `/api/shopping/move/${idOf(label)}`, { store });
await send('POST', '/api/kitchen/next-trip', { label: 'olive oil' });

// ---------- Home ----------
await page.goto(base + '/'); await wait(1500);
say('Home shows the open project beside Shop and Cook: ' + flat(await row.innerText()), flat(await row.innerText()) === 'Shop Cook Dishwasher repair');
say('there is no gold button on Home', (await gold.count()) === 0);
const small = await row.locator('a, button').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
say('the row is one line of 44px buttons', small === 0 && await row.evaluate((el) => new Set([...el.children].map((c) => Math.round(c.getBoundingClientRect().top))).size === 1));
await barOk('Home at 375');
const beside = () => page.evaluate(() => { const a = document.querySelector('[data-life-sentence]').getBoundingClientRect(); const b = document.querySelector('[data-quick-row]').getBoundingClientRect(); return Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 8 && b.left >= a.right - 0.5; });
say('on a phone they are on a line of their own', !(await beside()));
for (const [width, height] of [[768, 1024], [834, 1194], [1194, 834]]) { await size(width, height); say(`at ${width} they sit beside Life is home`, await beside()); await barOk(`Home at ${width}`); }
await size(375, 812);
await snap('home-phone-light'); await dark(true); await snap('home-phone-dark'); await dark(false);
await size(820, 1180); await snap('home-ipad-light'); await dark(true); await snap('home-ipad-dark'); await dark(false);
await size(320, 640); await barOk('Home at 320'); await size(375, 812);
await row.locator('[data-quick="open"]').click(); await wait(900);
say('the third button opens the project', page.url().endsWith(`/projects/${fix.id}`));

// ---------- Every other page ----------
for (const to of ['/week', '/media', '/settings', '/things/upkeep']) {
  await page.goto(base + to); await wait(900);
  for (const width of [320, 360, 375, 390, 430]) { await size(width, 812); await barOk(`${to} at ${width}`); }
  // With Hide now on, one more button is in the bar.
  await page.evaluate(() => { localStorage.setItem('lifeis.hide-now', '1'); }); await page.reload(); await wait(900);
  for (const width of [360, 375, 390, 430]) { await size(width, 812); await barOk(`${to} at ${width} with Hide now`); }
  await page.evaluate(() => { localStorage.removeItem('lifeis.hide-now'); }); await page.reload(); await wait(700);
  await size(375, 812);
  if (to === '/media') await snap('entertaining-phone-light');
}
await page.goto(base + '/week'); await wait(1000);
say('another page has the gold button and no row', (await gold.count()) === 1 && (await row.count()) === 0);
await snap('page-phone-light');
await gold.click(); await wait(500);
say('it opens the same three: ' + flat(await menu.innerText()), flat(await menu.innerText()) === 'Shop Cook Dishwasher repair');
say('the menu is inside the screen', await menu.evaluate((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; }));
const under = () => page.evaluate(() => { const b = document.querySelector('[data-quick-gold] > button').getBoundingClientRect(); const m = document.querySelector('[data-quick-menu]').getBoundingClientRect(); return m.left >= 0 && m.right <= window.innerWidth && m.left <= b.left && m.right >= b.right - 0.5 && m.top >= b.bottom - 2 && m.top - b.bottom < 12; });
say('and it is right under the button', await under());
await snap('menu-phone-light'); await dark(true); await snap('menu-phone-dark'); await dark(false);
await page.keyboard.press('Escape'); await wait(200);
say('Escape closes it and goes back to the button', (await menu.count()) === 0 && await gold.evaluate((el) => el === document.activeElement));
await gold.click(); await wait(200); await page.locator('main').click({ position: { x: 20, y: 300 } }); await wait(200);
say('a tap elsewhere closes it', (await menu.count()) === 0);
await size(820, 1180); await gold.click(); await wait(400); await barOk('The week at 820');
await snap('menu-ipad-light'); await dark(true); await snap('menu-ipad-dark'); await dark(false); await page.keyboard.press('Escape');
await size(1194, 834); await gold.click(); await wait(400); await barOk('The week at 1194'); say('at 1194 the menu is under the button', await under()); await snap('menu-ipad-landscape-light'); await page.keyboard.press('Escape'); await size(375, 812);
// Every theme: the words on the gold and the green can be read (4.5 to 1).
const contrast = (el) => el.evaluate((node) => {
  const nums = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
  const lum = (c) => { const [r, g, b] = nums(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const s = getComputedStyle(node); const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x); return Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10;
});
await page.goto(base + '/'); await wait(1000);
const poor = [];
for (const theme of ['', 'plain', 'cyber', 'school', 'term', 'cute']) {
  for (const night of [false, true]) {
    await page.evaluate(([th, d]) => { if (th) document.documentElement.dataset.theme = th; else delete document.documentElement.dataset.theme; document.documentElement.classList.toggle('dark', d); }, [theme, night]);
    await wait(150);
    for (const which of ['shop', 'cook', 'open']) { const c = await contrast(row.locator(`[data-quick="${which}"]`)); if (c < 4.5) poor.push(`${theme || 'classic'} ${night ? 'dark' : 'light'} ${which} ${c}`); }
  }
}
say('the buttons read well in every theme ' + poor.join(', '), poor.length === 0);
await page.reload(); await wait(1000);

// ---------- Cook ----------
await row.locator('[data-quick="cook"]').click(); await wait(1500);
const kitchen = page.getByRole('dialog').filter({ hasText: 'Chicken and rice skillet' });
say('Cook opens cooking mode at the meal planned for now', await kitchen.first().isVisible());
await snap('cook-phone-light');
await page.keyboard.press('Escape'); await wait(600);
say('and closing it comes back to Home', (await row.count()) === 1);

// ---------- Shop ----------
await row.locator('[data-quick="shop"]').click(); await wait(1200);
const main = page.locator('main');
say('Shop opens the list for the store, with the stores to tap', await page.locator('[data-shopping]').isVisible() && (await page.locator('[data-stores] button').allInnerTexts()).slice(0, 3).join() === 'Costco,Grocery Outlet,Walmart');
await page.locator('[data-stores]').getByRole('button', { name: 'Costco' }).click(); await wait(900);
const shown = async () => page.locator('[data-shop-line]').evaluateAll((els) => els.map((el) => el.getAttribute('data-shop-line')).sort().join());
say('tapping a store shows its lines, and the ones with no store: ' + await shown(), await shown() === 'butter,chicken thighs,eggs,paper towels,rice');
say('the store is kept', (await send('GET', '/api/shopping')).store === 'Costco');
await page.getByRole('button', { name: 'Prices', exact: true }).click(); await wait(300); await page.getByLabel('Price of eggs').fill('6.49'); await page.getByLabel('Got eggs').click(); await wait(900);
say('checking a line puts it in the buggy at its price', /\$6\.49/.test(await page.locator('[data-buggy-bar]').innerText()) && await page.locator('[data-got="eggs"]').isVisible());
say('Done at Costco is there to finish', await page.locator('[data-shopping-tools] [data-done-at="Costco"]').isVisible());
say('the shopping view fits 375px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.evaluate(() => window.scrollTo(0, 0)); await wait(200);
await snap('shop-phone-light'); await dark(true); await snap('shop-phone-dark'); await dark(false);
await size(820, 1180); await snap('shop-ipad-light'); await dark(true); await snap('shop-ipad-dark'); await dark(false); await size(375, 812);

// ---------- The find box ----------
// Shop hides the find box on a short list; it shows from nine lines up.
await page.evaluate(async () => { for (let i = 1; i <= 9; i += 1) await fetch('/api/kitchen/grocery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'filler ' + i }) }); });
await page.reload(); await wait(1200);
const find = page.getByRole('searchbox', { name: 'Find on this list' });
await find.fill('jalapeno'); await wait(300);
say('the find box looks through every store, no accent needed: ' + await shown(), await shown() === 'jalapeño' && /Grocery Outlet/.test(await page.locator('[data-found]').innerText()));
await snap('find-phone-light');
await find.fill('egg'); await wait(300);
say('what is in the buggy says so', await page.locator('[data-find-got]').isVisible() && await page.locator('[data-got="eggs"]').isVisible());
await find.fill('olive'); await wait(300);
say('what waits for the next trip says so', /next-trip list: olive oil/.test(await page.locator('[data-find-next]').innerText()));
await find.fill('dish soap'); await wait(300);
await page.locator('[data-find-add]').click(); await wait(900);
say('what is not on the list can be added right there', await shown() === 'dish soap');
await page.getByRole('button', { name: 'Clear what you typed' }).click(); await wait(300);
say('clearing it brings the list back', (await page.locator('[data-found]').count()) === 0 && await page.locator('[data-list]').isVisible());
await page.locator('[data-stores]').getByRole('button', { name: 'Whole list' }).click(); await wait(400);
say('Whole list shows every store', (await shown()).includes('oat milk') && (await shown()).includes('butter'));
await page.locator('[data-shopping-done]').click(); await wait(800);
say('Done goes back to the full list', page.url().endsWith('/groceries') && await page.getByLabel('Add to the list').isVisible() && await find.isVisible());

// ---------- The top search ----------
await page.goto(base + '/week'); await wait(900);
await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await wait(300);
await page.getByLabel('Search everything', { exact: true }).fill('crackers'); await wait(1200);
say('the top search finds a grocery line: ' + flat(await page.getByRole('list', { name: 'What was found' }).innerText()), /crackers Grocery list/.test(flat(await page.getByRole('list', { name: 'What was found' }).innerText())));
await snap('search-phone-light');
await page.getByLabel('Search everything', { exact: true }).press('Enter'); await wait(1200);
say('and opens the list at that line', /\/groceries\?find=crackers$/.test(page.url()) && (await find.inputValue()) === 'crackers' && /crackers/.test(await page.locator('[data-found]').innerText()));

// ---------- Spanish, and the project finished ----------
await send('PUT', `/api/projects/${fix.id}`, { name: 'Dishwasher repair', activity: 'Home repair', status: 'done' });
await page.goto(base + '/'); await wait(1200);
say('a finished project leaves the row', flat(await row.innerText()) === 'Shop Cook');
say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();

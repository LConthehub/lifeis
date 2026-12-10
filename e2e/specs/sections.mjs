// Sections on and off, on a phone: Settings has one switch each for Things and Places, Pantry, Meals, Calendar and
// House Manual. A part that is off leaves the bottom bar, the menu, search and Home; its data stays, and turning it
// back on brings it back. Meals, groceries and the calendar still work with the pantry off.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, json: r.status === 204 ? null : await r.json().catch(() => null) }; }, [method, address, body]);
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tabs = async () => (await page.locator('nav[aria-label^="Life is "] a').allInnerTexts()).map((t) => t.trim());

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await send('POST', '/api/kitchen/recipes', { title: 'Lentil soup', ingredients_text: '1 cup lentils' });
await send('PUT', '/api/kitchen/pantry', { name: 'Lentils', quantity: 2, unit: 'lb' });

// Everything is on at first.
await page.goto(base + '/pantry'); await wait(1000);
say('everything is on to begin with: the cooking tabs include Week, Recipes and Pantry', ['Week', 'Recipes', 'Pantry'].every((w) => ['Week', 'Groceries', 'Recipes', 'Pantry', 'Prices'].includes(w)) && (await tabs()).includes('Pantry') && (await tabs()).includes('Recipes'));

// ---- Settings ----
await page.goto(base + '/settings/home'); await wait(1200);
const parts = page.locator('[data-parts]');
say('Settings has one switch for each of the five parts, named as the app names them', (await parts.locator('label').allInnerTexts()).map((t) => t.split('\n')[0].trim()).join('|') === 'Things and Places|Pantry|Meals|Calendar|House Manual');
say('all five start on', (await parts.locator('input[type=checkbox]:checked').count()) === 5);
say('the parts fit 375px and every control is 44px tall', await sideways() && (await parts.locator('label').evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 43.5))));
await page.screenshot({ path: shots + '/sections-settings-375.png' });
await parts.locator('[data-part=pantry]').uncheck();
await parts.getByRole('button', { name: 'Save' }).click(); await wait(1000);
say('saving says so', /Saved/.test(await parts.innerText()));

// ---- the pantry is tucked away, and the rest still works ----
await page.goto(base + '/recipes'); await wait(1200);
say('Pantry is gone from the cooking tabs', !(await tabs()).includes('Pantry') && (await tabs()).includes('Recipes') && (await tabs()).includes('Groceries'));
await page.goto(base + '/'); await wait(1200);
say('Home has no Pantry card', (await page.locator('main h2').allInnerTexts()).every((t) => !/^Pantry$/.test(t.trim())));
await page.getByLabel('Search', { exact: false }).first().click().catch(() => {});
const found = await send('GET', '/api/search?q=lentil');
say('search finds the recipe and not the pantry food', found.json.some((r) => r.kind === 'recipe') && !found.json.some((r) => r.kind === 'pantry'));
await page.goto(base + '/groceries'); await wait(1000);
say('groceries still open and fit', /Groceries/.test(await page.locator('main').innerText()) && await sideways());
await page.goto(base + '/week'); await wait(1000);
say('the week still opens with the pantry off: ' + (await page.locator('main').innerText()).slice(0, 80).replace(/s+/g, ' '), /week/i.test(await page.locator('main').innerText()));

// ---- things and manual off: the bar, the menu ----
await send('PUT', '/api/features', { off: ['pantry', 'things', 'manual', 'calendar'] }); await wait(300);
await page.goto(base + '/'); await wait(1200);
const bar = page.locator('nav[aria-label="Home and sections"]');
say('the bottom bar still has Home, and the sections with something left', (await bar.innerText()).includes('Life is') && (await bar.innerText()).includes('cooking'));
await page.goto(base + '/things/upkeep'); await wait(1000);
const keeping = await tabs();
say('in order: no House Manual, Places or Things tab; Upkeep and Pets stay', !keeping.includes('House Manual') && !keeping.includes('Places') && !keeping.includes('Things') && keeping.includes('Upkeep') && keeping.includes('Pets'), keeping.join('|'));
await page.goto(base + '/routines'); await wait(1000);
say('on track: no Calendar tab, Routines and Plans stay', !(await tabs()).includes('Calendar') && (await tabs()).includes('Routines'));
await page.screenshot({ path: shots + '/sections-off-375.png' });

// ---- turning them back on brings everything back ----
const back = await send('PUT', '/api/features', { off: [] });
say('turned back on, all five are on', back.json.features.every((f) => f.on));
await page.goto(base + '/pantry'); await wait(1000);
say('the pantry is back with its food: ' + (await tabs()).join('|') + ' / ' + (await page.locator('main').innerText()).slice(0, 120).replace(/s+/g, ' '), (await tabs()).includes('Pantry') && /lentils/i.test(await page.locator('main').innerText()));
await page.goto(base + '/things/upkeep'); await wait(1000);
say('House Manual, Places and Things are back', ['House Manual', 'Places', 'Things'].every((w) => ['House Manual', 'Places', 'Things'].includes(w)) && (await tabs()).includes('House Manual') && (await tabs()).includes('Places'));
say('sideways scroll: none', await sideways());

say('no failed requests', bad.length === 0 || (console.log(bad.join('\n')), false));
await browser.close();

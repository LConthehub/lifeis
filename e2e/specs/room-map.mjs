// A room's map: make a 4 x 3 grid, add two spots and place them by tapping, keep a thing and a House Manual note in one, tap it, search.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8051';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Skip, show me everything' }).click(); await page.waitForTimeout(1500); }

const api = (method, url, body) => page.evaluate(([m, u, b]) => fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json()), [method, url, body]);
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// A room, and its page.
const room = (await api('POST', '/api/things/places', { name: 'Garage' })).find((p) => p.name === 'Garage').id;
await page.goto(`${base}/things/places/${room}`); await page.waitForTimeout(1000);
const mapLink = page.getByRole('link', { name: 'Map', exact: true });
check('the room page has a Map button', await mapLink.isVisible());
await mapLink.click(); await page.waitForTimeout(800);
check('it opens the map page, with no map yet', page.url().endsWith(`/things/places/${room}/map`) && await page.getByRole('button', { name: 'Make the map' }).isVisible());

// A 4 x 3 grid.
await page.getByLabel('Across').fill('4');
await page.getByLabel('Down').fill('3');
const inputHeight = await page.getByLabel('Across').evaluate((e) => e.getBoundingClientRect().height);
check('the size boxes are easy to tap', inputHeight >= 44, `${inputHeight}px`);
await page.screenshot({ path: `${shots}/room-map-new-375.png`, fullPage: true });
await page.getByRole('button', { name: 'Make the map' }).click(); await page.waitForTimeout(800);
const grid = await api('GET', `/api/things/places/${room}/map`);
check('the grid is 4 across and 3 down', grid.grid && grid.grid.cols === 4 && grid.grid.rows === 3, JSON.stringify(grid.grid));

// Two spots, added from the map, placed by tapping two corners.
await page.getByRole('button', { name: 'Edit map' }).click(); await page.waitForTimeout(300);
await page.getByPlaceholder('Tool shelf').fill('Tool shelf');
await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.waitForTimeout(900);
check('a spot added from the map becomes a place inside the room', (await api('GET', '/api/things/places')).some((p) => p.path === 'Garage › Tool shelf'));
await page.getByRole('button', { name: /Box, column 1, row 1/ }).click();
await page.getByRole('button', { name: /Box, column 2, row 1/ }).click(); await page.waitForTimeout(600);
check('two taps place the spot over two boxes', (await api('GET', `/api/things/places/${room}/map`)).spots[0]?.box?.w === 2);
await page.getByPlaceholder('Tool shelf').fill('Blue bin');
await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.waitForTimeout(900);
await page.getByRole('button', { name: /Box, column 4, row 3/ }).click();
await page.getByRole('button', { name: /Box, column 4, row 3/ }).click(); await page.waitForTimeout(600);
const placed = (await api('GET', `/api/things/places/${room}/map`)).spots.map((s) => `${s.name}:${s.box ? `${s.box.x},${s.box.y},${s.box.w},${s.box.h}` : 'none'}`).sort();
check('the second spot takes one box', placed.join(' ') === 'Blue bin:3,2,1,1 Tool shelf:0,0,2,1', placed.join(' '));
check('the edit page fits the phone with no sideways scroll', await fits());
await page.screenshot({ path: `${shots}/room-map-edit-375.png`, fullPage: true });
const tall = await page.evaluate(() => Math.min(...[...document.querySelectorAll('main button, main input')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height)));
check('every control is at least 44px tall', tall >= 43.5, `${tall}px`);
await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300);

// A thing and a House Manual note on the shelf.
const spots = (await api('GET', '/api/things/places')).filter((p) => p.parent_id === room);
const shelf = spots.find((p) => p.name === 'Tool shelf').id;
const kind = (await api('POST', '/api/things/kinds', { name: 'Tools' }))[0].id;
await api('POST', '/api/things/items', { kind_id: kind, name: 'Hammer', place_id: shelf });
await api('POST', '/api/manual/entries', { section: 'house', title: 'Breaker key', body: 'Hangs behind the hammer.', place_id: shelf });
await page.reload(); await page.waitForTimeout(1000);

// Tap the shelf.
await page.locator('[data-spot="Tool shelf"]').click(); await page.waitForTimeout(600);
const panel = (await page.locator('[data-spot-panel]').innerText()).replace(/\s+/g, ' ');
check('tapping the shelf shows the hammer and the manual note', /Hammer/.test(panel) && /Breaker key/.test(panel) && /Hangs behind the hammer/.test(panel), panel);
check('tapping the bin shows nothing is there', await (async () => { await page.locator('[data-spot="Blue bin"]').click(); await page.waitForTimeout(500); return /Nothing is kept here yet/.test(await page.locator('[data-spot-panel]').innerText()); })());
await page.locator('[data-spot="Tool shelf"]').click(); await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/room-map-spot-375.png`, fullPage: true });

// Search lights the shelf, not the bin.
await page.getByLabel('Find something on this map').fill('hammer'); await page.waitForTimeout(900);
check('searching lights the spot that holds the hammer', await page.locator('[data-spot="Tool shelf"][data-lit="yes"]').count() === 1 && await page.locator('[data-spot="Blue bin"][data-lit="yes"]').count() === 0);
check('it says what was found', /Found Hammer in Tool shelf/.test(await page.getByRole('status').innerText()));
await page.screenshot({ path: `${shots}/room-map-search-375.png`, fullPage: true });
await page.getByLabel('Find something on this map').fill('nothing like this'); await page.waitForTimeout(900);
check('a search with no match lights nothing', await page.locator('[data-lit="yes"]').count() === 0);
check('the map page fits the phone with no sideways scroll', await fits());

// The main search links to the map.
await page.goto(`${base}/things`); await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await page.waitForTimeout(300);
await page.getByLabel('Search everything', { exact: true }).fill('hammer'); await page.waitForTimeout(1200);
await page.getByRole('link', { name: 'Show on the room map' }).click(); await page.waitForTimeout(1200);
check('a search result links to the room map with its spot lit', page.url().includes(`/things/places/${room}/map`) && await page.locator('[data-spot="Tool shelf"][data-lit="yes"]').count() === 1);

// The House Manual points to rooms that have a map.
await page.goto(`${base}/manual`); await page.waitForTimeout(1000);
check('the House Manual has a link to the room map', await page.getByRole('link', { name: 'Garage', exact: true }).isVisible());

await browser.close();

// The demo that runs in a visitor's own browser (scripts/build-browser-demo.mjs): the built folder is served as plain
// files under /demo/ by a tiny file server with no rewrite rules (like GitHub Pages), and opened at phone width.
// Started full of the sample household, no sign-in, nothing leaves the page's own host, a refresh works anywhere,
// and Start over puts the sample data back.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';

// The runner hands in the folder to serve (instead of the address of a running Life Is).
const [folder, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' (' + extra + ')' : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/gzip', '.txt': 'text/plain' };
// Plain files only: a path with no file behind it is a plain 404, as on a host with no rewrite rules.
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const inside = url.pathname.startsWith('/demo/') ? decodeURIComponent(url.pathname.slice('/demo/'.length)) : null;
  const file = inside === null ? null : path.join(folder, inside === '' ? 'index.html' : inside);
  if (!file || !file.startsWith(folder) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const demo = `${origin}/demo/`;

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const hosts = new Set();
const missing = [];
const bad = [];
page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') || u.protocol === 'ws:' || u.protocol === 'wss:') hosts.add(u.host); });
page.on('response', (r) => { if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) bad.push('console error: ' + m.text()); });
const wait = (ms = 900) => page.waitForTimeout(ms);
const main = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const keep = () => page.evaluate(() => window.lifeisDevice?.saved?.());

// ---- the front page, filled on first open ----
const began = Date.now();
await page.goto(demo);
await page.getByText(/(Good (morning|afternoon|evening)|Up late), Charlie/).waitFor({ timeout: 60000 });
const opened = Date.now() - began;
console.log(`ok   first open (filling the sample year in the browser) took ${(opened / 1000).toFixed(1)} s`);
console.log('ok   steps (ms since the page began): ' + JSON.stringify(await page.evaluate(() => window.lifeisDemo.times)));
await wait(1200);
const home = await main();
check('the front page greets Charlie', /(Good (morning|afternoon|evening)|Up late), Charlie/.test(home));
check('the front page has the sample household on it', ['Sheet-pan chicken tacos', 'Change the furnace filter', 'Dentist'].every((t) => home.includes(t)), home.slice(0, 160));
// The sample year is filled in the page itself (about 55,000 small database steps), so the first open takes a few seconds.
check('first open is ready within 10 seconds', opened < 10000, `${(opened / 1000).toFixed(1)} s`);
check('no sign-in, no setup questions', !(await page.getByRole('dialog').isVisible().catch(() => false)) && !/Sign in|Set up Life Is/.test(home));
const note = (await page.locator('[data-demo-banner]').innerText()).replace(/\s+/g, ' ');
check('the demo note says it is made up, in this browser, and how long it lasts', /made up/.test(note) && /your own browser/.test(note) && /goes nowhere/.test(note) && /Start over/.test(note) && /clear your browser/.test(note), note.slice(0, 120));
const get = page.locator('[data-demo-get]');
const getBox = await get.boundingBox();
check('the demo note leads back to the page to get the app, and the button is 44px tall', (await get.getAttribute('href')) === 'https://lifeis.living/get' && getBox.height >= 43.5 && getBox.y + getBox.height < 812, JSON.stringify(getBox));
check('no trial or unlock note', (await page.locator('[data-access]').count()) === 0 && !/Unlock|trial|Windows code/i.test(home));
check('the first page does not scroll sideways', (await sideways()) <= 0);
await page.screenshot({ path: `${shots}/browser-demo-home-375.png` });

// ---- other pages, opened by their address after the # ----
for (const [where, text, shot] of [['#/recipes', 'Leek and potato soup', 'recipes'], ['#/calendar', 'Dentist', 'calendar'], ['#/things', 'Television', 'things'], ['#/money', 'Farmers market', 'money']]) {
  await page.goto(demo + where); await wait(1600);
  const body = await main();
  check(`${where} opens with data`, body.includes(text), body.slice(0, 80));
  check(`${where} has the button to get the app`, await page.locator('[data-demo-get]').isVisible());
  check(`${where} does not scroll sideways`, (await sideways()) <= 0, String(await sideways()));
  await page.screenshot({ path: `${shots}/browser-demo-${shot}-375.png` });
}

// ---- the pantry is stocked, each food in its spot ----
await page.goto(demo + '#/pantry'); await wait(1600);
const spots = await page.locator('[data-spot]').evaluateAll((els) => els.map((el) => el.getAttribute('data-spot')));
check('the pantry has food in the fridge, the freezer and on the shelf, and none without a spot', spots.length === 3 && ['Fridge', 'Freezer', 'Pantry shelf'].every((s) => spots.includes(s)), spots.join(', '));
check('the pantry does not scroll sideways', (await sideways()) <= 0, String(await sideways()));
await page.screenshot({ path: `${shots}/browser-demo-pantry-375.png`, fullPage: true });
await page.goto(demo + '#/week'); await wait(1600);
check('the week does not scroll sideways', (await sideways()) <= 0, String(await sideways()));
await page.screenshot({ path: `${shots}/browser-demo-week-375.png`, fullPage: true });

// ---- a grocery line survives a refresh ----
await page.goto(demo + '#/groceries'); await wait(1400);
await page.getByLabel('Add to the list').fill('Oat milk, 2 cartons');
await page.getByRole('button', { name: 'Add', exact: true }).click(); await wait(900);
check('the new grocery line shows', (await main()).includes('Oat milk'));
await keep();
await page.reload(); await wait(2000);
check('the grocery line is still there after a refresh', (await main()).includes('Oat milk'));
await page.screenshot({ path: `${shots}/browser-demo-groceries-375.png` });

// ---- a refresh on an inner page, and opening one straight from its address ----
await page.goto(demo + '#/things/places'); await wait(1600);
await page.reload(); await wait(2000);
const places = await main();
check('a refresh on an inner page stays on it', page.url().endsWith('/demo/#/things/places') && /Garage/.test(places), page.url());
const fresh = await context.newPage();
fresh.on('pageerror', (e) => bad.push('page error: ' + e.message));
await fresh.goto(demo + '#/recipes'); await fresh.waitForTimeout(2200);
check('a recipes address opened in a new tab works', (await fresh.locator('main').innerText()).includes('Leek and potato soup'));
await fresh.close();

// ---- Start over ----
await page.goto(demo + '#/groceries'); await wait(1400);
await page.getByRole('button', { name: 'Start over', exact: true }).click(); await wait(400);
check('Start over asks first', await page.getByRole('button', { name: 'Yes, start over' }).isVisible());
await page.getByRole('button', { name: 'No, keep it' }).click(); await wait(300);
check('saying no keeps what was added', (await main()).includes('Oat milk'));
await page.getByRole('button', { name: 'Start over', exact: true }).click(); await wait(300);
await page.getByRole('button', { name: 'Yes, start over' }).click();
await page.getByText(/(Good (morning|afternoon|evening)|Up late), Charlie/).waitFor({ timeout: 60000 }); await wait(1500);
check('Start over opens the front page again', /Charlie/.test(await main()) && !page.url().includes('#/groceries'), page.url());
await page.goto(demo + '#/groceries'); await wait(1400);
const groceries = await main();
check('Start over put the sample data back', !groceries.includes('Oat milk') && groceries.includes('Tortillas'), groceries.slice(0, 120));
await page.screenshot({ path: `${shots}/browser-demo-startover-375.png` });

// ---- settings: nothing to turn on that reaches outside ----
await page.goto(demo + '#/settings'); await wait(1600);
const settings = await main();
check('settings open, with no Unlock or Windows-code screen', settings.length > 100 && !/Unlock Life Is|PC number|Windows code/i.test(settings));
check('settings do not scroll sideways', (await sideways()) <= 0);

// ---- the search example on the website's front page is found in the demo, in a box ----
const example = /^intro: Type "([^"]+)"/m.exec(readFileSync(new URL('../../docs/home.md', import.meta.url), 'utf8'))[1];
await page.goto(demo); await wait(1600);
await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await wait(300);
await page.getByLabel('Search everything', { exact: true }).fill(example); await wait(1500);
const found = (await page.getByRole('dialog', { name: 'Search' }).innerText()).replace(/\s+/g, ' ');
check(`the website's search example, "${example}", is found in a box`, found.toLowerCase().includes(example.toLowerCase()) && /Box \d/.test(found), found.slice(0, 200));
await page.screenshot({ path: `${shots}/browser-demo-search-375.png` });
await page.keyboard.press('Escape'); await wait(300);

// ---- reaching nowhere ----
const own = new URL(origin).host;
check('every request stayed on the page\'s own host', [...hosts].every((h) => h === own), [...hosts].join(', '));
check('no file was missing', missing.length === 0, missing.slice(0, 3).join(' | '));
check('no page error', bad.length === 0, bad.slice(0, 3).join(' | '));
await browser.close();
server.close();

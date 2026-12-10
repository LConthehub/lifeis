// The Collection's Shelves view: a room with two shelves (one on a room map), three films and a book put on them with formats,
// the view by spot and from A to Z, a search that shows the shelf, moving one up, and adding a loose title to a shelf.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8135';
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
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const api = (method, url, body) => page.evaluate(([m, u, b]) => fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json()), [method, url, body]);
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const titlesIn = async (section) => (await page.locator(`[data-spot="${section}"] [data-copy] a > span:first-child`).allInnerTexts()).map((t) => t.replace(/\s*\(\d{4}\)$/, ''));

// A room with two shelves; the tall one is on the room's map.
const room = (await api('POST', '/api/things/places', { name: 'Den' })).find((p) => p.name === 'Den').id;
await api('POST', '/api/things/places', { name: 'Tall shelf', parent_id: room });
const places = await api('POST', '/api/things/places', { name: 'Low shelf', parent_id: room });
const tall = places.find((p) => p.path === 'Den › Tall shelf').id;
const low = places.find((p) => p.path === 'Den › Low shelf').id;
await api('PUT', `/api/things/places/${room}/map`, { cols: 4, rows: 3 });
await api('PUT', `/api/things/places/${room}/map/spot`, { spot_id: tall, x: 0, y: 0, w: 2, h: 1 });

// Three films and a book, with formats, and one with no place.
await api('POST', '/api/media', { type: 'film', title: 'Cedar Road', copy: { format: 'Blu-ray', place_id: low } });
await api('POST', '/api/media', { type: 'film', title: 'Blue Kettle', copy: { format: 'VHS', place_id: tall } });
await api('POST', '/api/media', { type: 'film', title: 'Apple Harbor', copy: { format: 'DVD', place_id: tall } });
await api('POST', '/api/media', { type: 'book', title: 'Garden Atlas', creator: 'Dana Fox', copy: { format: 'Hardcover', place_id: low } });
await api('POST', '/api/media', { type: 'film', title: 'Loose Tape', copy: { format: 'VHS' } });

await page.goto(`${base}/media`); await page.waitForTimeout(1200);
check('the Collection has a Shelves button', await page.getByRole('button', { name: 'Shelves', exact: true }).isVisible());
await page.getByRole('button', { name: 'Shelves', exact: true }).click(); await page.waitForTimeout(900);
check('there is one section for each spot and one for no spot', await page.locator('[data-spot]').count() === 3 && await page.locator('[data-spot="No spot yet"]').isVisible());
check('the tall shelf lists its films in title order', (await titlesIn('Den › Tall shelf')).join(',') === 'Apple Harbor,Blue Kettle', (await titlesIn('Den › Tall shelf')).join(','));
const body = await page.locator('main').innerText();
check('each item shows its type and format', /Film · DVD/.test(body) && /Book · Hardcover/.test(body) && /Film · Blu-ray/.test(body));
check('the loose title is under No spot yet', (await titlesIn('No spot yet')).join(',') === 'Loose Tape');
check('a spot on a room map has a link to it', await page.locator('[data-spot="Den › Tall shelf"]').getByRole('link', { name: 'Show on the room map' }).count() === 1 && await page.locator('[data-spot="Den › Low shelf"]').getByRole('link', { name: 'Show on the room map' }).count() === 0);
check('the shelves fit the phone with no sideways scroll', await fits());
await page.screenshot({ path: `${shots}/media-shelf-spots-375.png`, fullPage: true });

// A to Z.
await page.getByRole('button', { name: 'A to Z', exact: true }).click(); await page.waitForTimeout(400);
const az = (await page.locator('[data-copy] a > span:first-child').allInnerTexts()).map((t) => t.trim());
check('A to Z is one list sorted by title', az.join(',') === 'Apple Harbor,Blue Kettle,Cedar Road,Garden Atlas,Loose Tape', az.join(','));
check('each row in A to Z says its shelf', (await page.locator('[data-where]').allInnerTexts()).join('|').includes('On Den › Low shelf') && /No spot yet/.test(await page.locator('main').innerText()));
await page.screenshot({ path: `${shots}/media-shelf-az-375.png`, fullPage: true });

// Search shows the shelf, and links to the room map.
await page.getByLabel('Find on the shelves').fill('kettle'); await page.waitForTimeout(400);
check('search finds a title and says which shelf', /Blue Kettle/.test(await page.locator('main').innerText()) && /On Den › Tall shelf/.test(await page.locator('main').innerText()) && await page.locator('[data-copy]').count() === 1);
await page.getByRole('link', { name: 'Show on the room map' }).click(); await page.waitForTimeout(1200);
check('Show on the room map opens the map with the spot lit', page.url().includes(`/things/places/${room}/map`) && await page.locator('[data-spot="Tall shelf"][data-lit="yes"]').count() === 1);
await page.goBack(); await page.waitForTimeout(1000);
if (!(await page.getByLabel('Find on the shelves').isVisible().catch(() => false))) await page.getByRole('button', { name: 'Shelves', exact: true }).click();
await page.waitForTimeout(500);
await page.getByLabel('Find on the shelves').fill('hardcover'); await page.waitForTimeout(400);
check('search by format shows the shelf of the match', /Garden Atlas/.test(await page.locator('main').innerText()) && /Den › Low shelf/.test(await page.locator('main').innerText()));
await page.screenshot({ path: `${shots}/media-shelf-search-375.png`, fullPage: true });
await page.getByLabel('Find on the shelves').fill('');

// Move one up.
await page.getByRole('button', { name: 'By shelf', exact: true }).click(); await page.waitForTimeout(400);
const upButton = page.getByRole('button', { name: 'Move Blue Kettle up' });
check('Up and Down are easy to tap', (await upButton.evaluate((e) => e.getBoundingClientRect().height)) >= 44);
await upButton.click(); await page.waitForTimeout(700);
check('Up moves Blue Kettle above Apple Harbor', (await titlesIn('Den › Tall shelf')).join(',') === 'Blue Kettle,Apple Harbor', (await titlesIn('Den › Tall shelf')).join(','));
await page.reload(); await page.waitForTimeout(1000);
if (!(await page.getByLabel('Find on the shelves').isVisible().catch(() => false))) { await page.getByRole('button', { name: 'Shelves', exact: true }).click(); await page.waitForTimeout(700); }
check('the order is kept', (await titlesIn('Den › Tall shelf')).join(',') === 'Blue Kettle,Apple Harbor');

// Add a loose title to a shelf.
await page.locator('[data-spot="Den › Low shelf"]').getByRole('button', { name: 'Add to this shelf' }).click(); await page.waitForTimeout(500);
await page.getByLabel('Find a title to add').fill('loose'); await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/media-shelf-add-375.png`, fullPage: true });
await page.getByRole('button', { name: 'Put Loose Tape on this shelf' }).click(); await page.waitForTimeout(700);
check('the title is put on the shelf and leaves the list', await page.getByText('Every copy has a spot.').isVisible());
await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(400);
check('it is now last on the low shelf, and No spot yet is gone', (await titlesIn('Den › Low shelf')).join(',') === 'Cedar Road,Garden Atlas,Loose Tape' && await page.locator('[data-spot="No spot yet"]').count() === 0, (await titlesIn('Den › Low shelf')).join(','));

// The Titles list shows where each title is.
await page.getByRole('button', { name: 'Titles', exact: true }).click(); await page.waitForTimeout(800);
check('the Titles list shows the shelf under a title', /Den › Tall shelf/.test(await page.locator('main').innerText()));
check('the Titles list fits the phone', await fits());
await browser.close();

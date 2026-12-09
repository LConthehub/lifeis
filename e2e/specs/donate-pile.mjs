// The donate pile: mark a thing to donate (it stays in Things with a tag), pick or type a place, the To donate list by place,
// "Dropped off" onto the Donated list, and undo. At phone width.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8041';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' - ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const ids = await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const kind = (await post('/api/things/kinds', { name: 'Household', icon: '🏠' }))[0].id;
  const attic = (await post('/api/things/places', { name: 'Attic' }))[0].id;
  const lamp = (await post('/api/things/items', { kind_id: kind, name: 'Brass lamp', place_id: attic })).id;
  const coat = (await post('/api/things/items', { kind_id: kind, name: 'Winter coat', place_id: attic })).id;
  const toaster = (await post('/api/things/items', { kind_id: kind, name: 'Toaster' })).id;
  return { lamp, coat, toaster };
});
const noSideways = async (what) => check(`${what} fits 375px wide with no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const text = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');

// Donate from the thing's page: a new place with a note.
await page.goto(`${base}/things/${ids.lamp}`); await page.waitForTimeout(1200);
const donateBtn = page.getByRole('button', { name: 'Donate', exact: true });
check('a thing has a Donate button at least 44px tall', (await donateBtn.boundingBox()).height >= 44);
await donateBtn.click(); await page.waitForTimeout(500);
await page.getByLabel('Name of the place').fill('Goodwill on Main');
await page.getByLabel('A note (if you want one)').fill('Back door, closed Sundays');
await page.screenshot({ path: `${shots}/donate-picker.png` });
await page.getByRole('button', { name: 'Mark to donate' }).click(); await page.waitForTimeout(1200);
let main = await text();
check('the thing page says To donate with the place and note', main.includes('To donate: Goodwill on Main') && main.includes('Back door, closed Sundays'), main.slice(0, 300));
check('it is still in its place', main.includes('Attic'));
await noSideways('the thing page');

// Places typed before are offered again.
await page.goto(`${base}/things/${ids.coat}`); await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Donate', exact: true }).click(); await page.waitForTimeout(500);
const offered = await page.getByLabel('Where it is going').locator('option').allInnerTexts();
check('the place typed before is offered again', offered.includes('Goodwill on Main'), offered.join(','));
await page.getByRole('button', { name: 'Mark to donate' }).click(); await page.waitForTimeout(1200);
// A second place for the third thing.
await page.goto(`${base}/things/${ids.toaster}`); await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Donate', exact: true }).click(); await page.waitForTimeout(500);
await page.getByLabel('Where it is going').selectOption({ label: 'A new place...' });
await page.getByLabel('Name of the place').fill('Library sale');
await page.getByRole('button', { name: 'Mark to donate' }).click(); await page.waitForTimeout(1200);

// In Things: still there, with the tag, and found by search.
await page.goto(`${base}/things`); await page.waitForTimeout(1500);
main = await text();
check('the things stay in Things with a To donate tag', main.includes('Brass lamp') && main.includes('To donate: Goodwill on Main') && main.includes('To donate: Library sale'), main.slice(0, 400));
const found = await page.evaluate(async () => (await fetch('/api/things/items?q=lamp').then((r) => r.json())).map((t) => t.name));
check('search still finds a thing marked to donate', JSON.stringify(found) === '["Brass lamp"]');
await page.screenshot({ path: `${shots}/donate-tag.png`, fullPage: true });

// The To donate list, by place, with the note.
await page.getByRole('button', { name: /^To donate/ }).click(); await page.waitForTimeout(1000);
main = await text();
check('the To donate list groups by place with each place\'s note', main.includes('Goodwill on Main') && main.includes('Back door, closed Sundays') && main.includes('Library sale') && main.includes('Brass lamp') && main.includes('Winter coat'), main.slice(0, 500));
const tall = await page.locator('[data-donate-pile] button, [data-donate-pile] a').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect().height));
check('the buttons in the list are at least 44px tall', tall.length > 0 && tall.every((h) => h >= 44), tall.join(','));
await noSideways('the To donate list');
await page.screenshot({ path: `${shots}/donate-list.png`, fullPage: true });

// Edit a place's note there.
await page.locator('[data-donate-place]').filter({ hasText: 'Library sale' }).getByRole('button', { name: 'Edit place' }).click(); await page.waitForTimeout(500);
await page.getByLabel('A note (if you want one)').fill('Ask at the front desk');
await page.getByRole('button', { name: 'Keep it' }).click(); await page.waitForTimeout(1000);
check('a place can be edited in the list', (await text()).includes('Ask at the front desk'));

// Change a thing's place, then drop one off.
await page.locator('li').filter({ hasText: 'Toaster' }).getByRole('button', { name: 'Change place' }).click(); await page.waitForTimeout(500);
await page.getByLabel('Where it is going').selectOption({ label: 'Goodwill on Main' });
await page.getByRole('button', { name: 'Change place' }).last().click(); await page.waitForTimeout(1000);
check('changing the place moves it into the other group', (await page.locator('[data-donate-place]').filter({ hasText: 'Goodwill on Main' }).innerText()).includes('Toaster'));
await page.locator('li').filter({ hasText: 'Winter coat' }).getByRole('button', { name: 'Dropped off' }).click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Done', exact: true }).click(); await page.waitForTimeout(1000);
check('dropped off leaves the To donate list', !(await text()).includes('Winter coat'));

// Gone from Things, on the Donated list with place and date, and undo brings it back.
await page.getByRole('button', { name: /^To donate/ }).click(); await page.waitForTimeout(800);
check('it left Things', !(await text()).includes('Winter coat'));
await page.getByRole('button', { name: 'More' }).click().catch(() => {}); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Donated', exact: true }).click(); await page.waitForTimeout(1000);
main = await text();
check('the Donated list keeps the name, place and date', main.includes('Winter coat') && main.includes('Goodwill on Main') && new RegExp(String(new Date().getFullYear())).test(main), main.slice(0, 300));
await page.screenshot({ path: `${shots}/donate-donated.png`, fullPage: true });
await page.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(1000);
check('undo takes it off the Donated list', (await text()).includes('Nothing dropped off yet'));
const back = await page.evaluate(async (id) => (await fetch(`/api/things/items/${id}`).then((r) => r.json())), ids.coat);
check('undo puts it back in Things, still marked to donate', back.gone === null && back.donate?.dropped_on === null && back.place === 'Attic');

// Take the mark off from its page.
await page.goto(`${base}/things/${ids.lamp}`); await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Take the mark off' }).click(); await page.waitForTimeout(1000);
check('taking the mark off leaves the thing alone', !(await text()).includes('To donate:') && (await text()).includes('Attic'));
await browser.close();

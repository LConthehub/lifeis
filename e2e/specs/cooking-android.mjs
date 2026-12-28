// Cooking on an Android phone's Lock Screen, in a browser. There is no phone here: the page is handed stand-ins for the
// card (window.lifeisTryCookCard) and for the phone's notifications. It checks the page's side: nothing shows until the
// switch is on, what the card says, that hiding the dish and step leaves no name in it, and when it goes away.
// CookCard.java, which draws the card, is not run here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
await context.addInitScript(() => {
  window.cards = [];
  window.lifeisTryCookCard = { show: async ({ card }) => { window.cards.push(JSON.parse(card)); }, clear: async () => { window.cards.push(null); } };
  const say = () => ({ display: localStorage.getItem('test.refuse') ? 'denied' : 'granted' });
  window.lifeisTryNotifications = { checkPermissions: async () => say(), requestPermissions: async () => say(), registerActionTypes: async () => {}, addListener: async () => ({ remove() {} }), cancel: async () => {}, schedule: async () => {}, getPending: async () => ({ notifications: [] }) };
});
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const last = () => page.evaluate(() => window.cards[window.cards.length - 1]);
const count = () => page.evaluate(() => window.cards.length);
const view = page.locator('[data-cooking]');
const row = page.locator('[data-cook-lock-setting]');
const settings = async () => { await page.goto(base + '/settings/connections#cooking-lock-screen'); await page.reload(); await wait(1500); };
const cook = async (id) => { await page.goto(`${base}/recipes/${id}`); await wait(900); await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200); };
const leave = async () => { await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(400); };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
const pie = await send('POST', '/api/kitchen/recipes', { title: 'Skillet Corn Pie', servings: 4, ingredients_text: '1 cup cornmeal', steps_text: '1. Warm the skillet.\n\n2. Stir in the chili sauce and simmer for 10 minutes.\n\n3. Bake until golden.' });

await cook(pie.id);
check('nothing shows on the Lock Screen until it is turned on', (await count()) === 0, String(await count()));
await leave();
await settings();
check('Settings on Android has the Lock Screen row, off, and no Apple Watch row', (await row.count()) === 1 && !(await row.getByRole('checkbox').isChecked()) && (await page.locator('[data-watch-setting]').count()) === 0);
const words = await row.innerText();
check('it says what shows, where, on what else, and that the dish and step can be hidden, with no word of iPhone', /this phone's Lock Screen and at the top of the screen, where others can see them/.test(words) && /watch paired with this phone/.test(words) && /You can hide the dish and step/.test(words) && !/iPhone|iOS|Apple/.test(words), words);
await page.evaluate(() => localStorage.setItem('test.refuse', '1'));
await row.getByRole('checkbox').click(); await wait(500);
check('if the phone refuses notifications, one line says so and where to allow them', /not letting Life Is show notifications/.test(await row.locator('[data-notices-off]').innerText()));
await page.evaluate(() => localStorage.removeItem('test.refuse'));
await settings();
check('once allowed, the line is gone and the switch is still on, with names shown', (await row.locator('[data-notices-off]').count()) === 0 && (await row.getByRole('checkbox', { name: 'Show the dish and step' }).isChecked()));
check('the row fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await row.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/cooking-android-switch.png` });

await page.goto(base + '/what-this-app-sends'); await wait(1500);
const sent = page.locator('[data-connection="cooking-lock-screen"]');
check('What this app sends lists it as on, in the words for Android, with no Apple Watch', (await sent.count()) === 1 && (await sent.getAttribute('data-state')) === 'on' && /this phone's Lock Screen/.test(await sent.innerText()) && !/iPhone|Apple/.test(await sent.innerText()) && (await page.locator('[data-connection="apple-watch"]').count()) === 0, (await sent.count()) ? await sent.innerText() : 'no row');

await cook(pie.id);
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(500);
let card = await last();
check('the card says the step once, its words, the dish, and "2/3" for the top of the screen', card?.title === 'Step 2 of 3' && card.text === 'Stir in the chili sauce and simmer for 10 minutes.' && card.dish === 'Skillet Corn Pie' && card.chip === '2/3' && card.cooking === true && card.timers.length === 0, JSON.stringify(card));
check("it has the theme's button color as its accent", card.color === '#8c5a33', card.color);
await view.getByRole('button', { name: /^Start 10 min/ }).first().click(); await wait(900);
card = await last();
check('a timer goes on the card, with when it ends', card.timers.length === 1 && card.timers[0] > Date.now() + 9 * 60_000, JSON.stringify(card));
await leave();
card = await last();
check('leaving with a timer running keeps the timer, by its name, without the dish', card?.cooking === false && card.title === 'Cooking' && card.timers.length === 1 && card.dish === '' && /^Stir in the chili sauce/.test(card.text), JSON.stringify(card));

await settings();
await row.getByRole('checkbox', { name: 'Show the dish and step' }).click(); await wait(300);
await cook(pie.id);
card = await last();
check('with the dish and step hidden, the card holds only the step number and the timer', card.title === 'Step 2 of 3' && card.text === '' && card.dish === '' && card.timers.length === 1 && !/chili|Corn/.test(JSON.stringify(card)), JSON.stringify(card));
for (const one of await send('GET', '/api/cooking/timers')) await send('DELETE', `/api/cooking/timers/${one.id}`);
await cook(pie.id);
await leave();
check('leaving with no timer takes the card away', (await last()) === null, JSON.stringify(await last()));
await settings();
await row.getByRole('checkbox', { name: 'Show cooking on the Lock Screen' }).click(); await wait(300);
check('turning it off takes the card away at once', (await last()) === null);
const before = await count();
await cook(pie.id); await leave();
check('and nothing is shown after that', (await page.evaluate(() => window.cards.length)) === 0, String(before));
await send('DELETE', `/api/cooking/places/${pie.id}`);
check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();

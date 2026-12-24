// "Send a card" on Android: the grocery list, one line of it, an event, a recipe and a dinner vote as a picture in the
// theme picked, with the same thing in words. There is no Android phone here: the page is handed a stand-in
// (window.lifeisTryCards) that keeps what it is given, the way the share sheet would. It also checks that nothing of this
// shows in an ordinary browser, on an event marked "just me", and that nothing leaves until Send is pressed.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('/api/auth')) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const dayOf = (plus) => { const d = new Date(); d.setDate(d.getDate() + plus); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

await page.goto(base + '/'); await wait(1200);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);
bad.length = 0;

await send('POST', '/api/kitchen/grocery', { label: 'Card walk oats', quantity: 2, unit: 'lb' });
await send('POST', '/api/kitchen/grocery', { label: 'Card walk milk' });
// A line with an amount: the card writes it the way the list does.
const listed = (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'Card walk oats');
const oatsWords = `Card walk oats (${listed.amount})`;
const recipe = await send('POST', '/api/kitchen/recipes', { title: 'Card walk Stew', ingredients_text: '# For the pot\n4 tomatoes\n1 onion', steps_text: 'Chop it.\n\nSimmer it.' });
const meal = await send('POST', '/api/kitchen/plan', { day: dayOf(0), meal: 'dinner', title: 'Card walk Rice Bowl' });
const open = await send('POST', '/api/calendar/events', { title: 'Card walk supper', day: dayOf(0), time: '17:00' });
const secret = await send('POST', '/api/calendar/events', { title: 'Card walk surprise', day: dayOf(0), just_me: true });

// ---- An ordinary browser: not offered ----
await page.goto(`${base}/recipes/${recipe.id}`); await wait(1200);
await page.getByRole('button', { name: /^More/ }).first().click(); await wait(300);
check('in a browser that is not on Android there is no Send a card', (await page.locator('[data-send-card-open]').count()) === 0);

// ---- With the stand-in ----
await context.addInitScript(() => {
  const sent = [];
  window.lifeisTryCards = { share: async ({ blob, words }) => {
    const pic = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height;
    const x = c.getContext('2d'); x.drawImage(pic, 0, 0);
    sent.push({ type: blob.type, width: pic.width, height: pic.height, words, bar: [...x.getImageData(540, 4, 1, 1).data].slice(0, 3).join(','), page: [...x.getImageData(4, pic.height - 4, 1, 1).data].slice(0, 3).join(',') });
  } };
  window.sentCards = () => sent;
});
const last = async () => (await page.evaluate(() => window.sentCards())).at(-1);
const press = async () => { await page.locator('[data-card-picture]').waitFor({ timeout: 8000 }); await page.locator('[data-send-card]').getByRole('button', { name: 'Send', exact: true }).click(); await wait(500); return last(); };

await page.goto(base + '/groceries'); await wait(1500);
await page.getByRole('button', { name: /^More/ }).first().click(); await wait(300);
await page.locator('[data-grocery-card]').click();
await page.locator('[data-card-picture]').waitFor({ timeout: 8000 });
check('nothing is handed over before Send is pressed', (await page.evaluate(() => window.sentCards().length)) === 0);
check('the picture has the words as its description', (await page.locator('[data-card-picture]').getAttribute('alt')).includes(oatsWords));
let card = await press();
check('the grocery list goes as a PNG 1080 wide, with every line in words', card.type === 'image/png' && card.width === 1080 && card.words.includes(`- ${oatsWords}`) && /- Card walk milk/.test(card.words), JSON.stringify(card));
check('in the classic look: its bar and its paper', card.bar === '95,54,27' && card.page === '241,229,200', JSON.stringify(card));
await page.locator('[data-card-line]').selectOption({ label: 'Card walk milk' }); await wait(900);
card = await press();
check('one line goes as "Can you grab this?"', card.words === 'Can you grab this? Card walk milk', card.words);
check('no sideways scroll at 375', await page.evaluate(() => document.documentElement.scrollWidth <= 375));

// ---- Another theme, dark ----
await page.evaluate(() => { localStorage.setItem('lifeis.look', 'cute'); localStorage.setItem('lifeis.theme', 'dark'); });
await page.goto(`${base}/recipes/${recipe.id}`); await wait(1500);
await page.getByRole('button', { name: /^More/ }).first().click(); await wait(300);
await page.locator('[data-send-card-open]').click();
card = await press();
check('a recipe goes with its ingredients and steps, without the section names', /^Card walk Stew\n\nIngredients\n- 4 tomatoes\n- 1 onion\n\nSteps\n1\. Chop it\.\n2\. Simmer it\.$/.test(card.words), JSON.stringify(card.words));
check('in the theme picked, dark', card.bar === '51,24,47' && card.page === '27,20,30', JSON.stringify(card));
await page.evaluate(() => { localStorage.removeItem('lifeis.look'); localStorage.removeItem('lifeis.theme'); });

// ---- An event ----
await page.goto(`${base}/calendar`); await wait(1500);
await page.getByRole('button', { name: /Card walk supper/ }).first().click(); await wait(900);
await page.locator('[data-send-card-open]').click();
card = await press();
check('an event goes with its day and time', /^Card walk supper\n\w+, \w+ \d+, 5:00/.test(card.words), card.words);
await page.goto(`${base}/calendar`); await wait(1500);
await page.getByRole('button', { name: /Card walk surprise/ }).first().click(); await wait(900);
check('an event marked "just me" has no Send a card', (await page.locator('[data-send-card-open]').count()) === 0);

// ---- A dinner vote ----
await page.goto(`${base}/week`); await wait(1500);
await page.getByRole('button', { name: /^More/ }).first().click(); await wait(300);
await page.locator('[data-dinner-vote-open]').click(); await wait(900);
check('a vote needs two meals', await page.locator('[data-vote-ready]').isDisabled());
await page.locator('[data-dinner-vote]').getByLabel('Card walk Rice Bowl').check();
await page.locator('[data-dinner-vote]').getByLabel('Card walk Stew').check();
await page.locator('[data-vote-ready]').click();
card = await press();
check('the vote asks for a number', card.words === "What's for dinner? Reply with a number:\n1. Card walk Rice Bowl\n2. Card walk Stew", card.words);

// ---- Tidy up ----
for (const g of (await send('GET', '/api/kitchen/grocery')).filter((x) => /^Card walk /.test(x.label))) await send('DELETE', `/api/kitchen/grocery/${g.id}`);
await send('DELETE', `/api/kitchen/recipes/${recipe.id}`);
await send('DELETE', `/api/kitchen/plan/${meal.id}`);
for (const e of [open, secret]) await send('DELETE', `/api/calendar/events/${e.id}`);
check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();

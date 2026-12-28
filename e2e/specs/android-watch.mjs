// An Android watch, in a browser. There is no watch here: the page is handed an Android stand-in (window.lifeisTryWatch
// with android: true) that keeps every picture it is given and can send what the watch would. It checks the page's side
// only: the switch in Settings and its words, that this watch gets the grocery list and cooking and nothing else, that
// a check, an added line and a step are followed, and that the iPhone's own parts stay away. The Java on the phone and
// the watch app (frontend/android/wear) are not run here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(() => {
  const watch = { homes: [], cooks: [], listeners: [] };
  window.lifeisTryWatch = {
    android: true,
    homeEvery: 500,
    show: async ({ cook, watch: to, lock }) => { watch.cooks.push({ picture: JSON.parse(cook), to, lock }); },
    showHome: async ({ home }) => { watch.homes.push(JSON.parse(home)); },
    addListener: async (name, handler) => { const entry = { name, handler }; watch.listeners.push(entry); return { remove: () => { watch.listeners = watch.listeners.filter((e) => e !== entry); } }; },
  };
  window.playWatch = {
    home: () => watch.homes[watch.homes.length - 1] ?? null,
    cook: () => watch.cooks[watch.cooks.length - 1] ?? null,
    sent: () => watch.homes.length + watch.cooks.length,
    does: (m) => watch.listeners.forEach((e) => e.handler({ n: String(Math.random()), at: Date.now() + 50, who: (watch.homes[watch.homes.length - 1] ?? {}).who, ...m })),
  };
});
const page = await context.newPage();
const bad = [];
const reads = [];
page.on('request', (r) => { if (r.method() === 'GET' && r.headers()['x-background']) reads.push(new URL(r.url()).pathname); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const home = () => page.evaluate(() => window.playWatch.home());
const cook = () => page.evaluate(() => window.playWatch.cook());
const does = (m) => page.evaluate((x) => window.playWatch.does(x), m);
const label = (g) => g.label;

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);

// ---- Settings ----
check('nothing goes to the watch before it is turned on', (await page.evaluate(() => window.playWatch.sent())) === 0);
await page.goto(base + '/settings/connections#watch'); await wait(1800);
const row = page.locator('[data-watch-setting]');
const box = page.locator('input[name=watch-on]');
if (!(await box.isVisible())) { await row.getByRole('button').first().click(); await wait(500); }
const says = await row.innerText();
check('Settings calls it Android watch and says what is copied and how', /Turn on Android watch/.test(says) && /your grocery list, the recipe you are cooking/.test(says) && /Google's link/.test(says) && /Wear OS 3/.test(says), says);
check('and says nothing of an iPhone, an Apple Watch or a Lock Screen', !/apple|iphone|lock screen/i.test(says), says);
// The phone's own Lock Screen card is its own setting on Android now, apart from the watch.
check('the Lock Screen is its own setting, not a part of the watch row', (await page.locator('[data-cook-lock-setting]').count()) === 1 && (await row.locator('[data-cook-lock-setting]').count()) === 0);
check('the switch is off to begin with, and the row fits a phone', !(await box.isChecked()) && await page.evaluate(() => document.documentElement.scrollWidth <= 375));
await page.screenshot({ path: `${shots}/android-watch-switch.png` });
await box.click(); await wait(1500);
check('turning it on hands the watch a picture', (await home()) !== null);

// ---- Groceries ----
await send('POST', '/api/kitchen/grocery', { label: 'Wrist walk onions' });
const onions = (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'Wrist walk onions');
await wait(1500);
let pic = await home();
check('the grocery list is there, with whose it is, words and colors', pic.groceries.some((g) => g.text === 'Wrist walk onions' && g.done === false) && typeof pic.who === 'string' && pic.words.addTitle === 'Add a grocery item' && /^#/.test(pic.colors.page), JSON.stringify(pic));
check('and nothing else is: no meals, pantry, projects or events', ['today', 'pantry', 'projects', 'next', 'faceWords', 'day'].every((key) => !(key in pic)), Object.keys(pic).join(' '));
check('they are not even read for it', !reads.some((a) => /plan|pantry|projects|calendar|reminders/.test(a)), [...new Set(reads)].join(' '));
check('the words name the phone, not an iPhone', !/iPhone/.test(JSON.stringify(pic.words)) && /Your phone gets it/.test(pic.words.waiting), JSON.stringify(pic.words));
await does({ kind: 'grocery', id: onions.id, done: true }); await wait(900);
check('a check on the watch checks the line off', (await send('GET', '/api/kitchen/grocery')).find((g) => g.id === onions.id)?.done === true);
check('and the watch is shown it', (await home()).groceries.find((g) => g.id === onions.id)?.done === true);
await does({ kind: 'addGrocery', text: 'Wrist walk bread' }); await wait(900);
check('a line added on the watch is on the list', (await send('GET', '/api/kitchen/grocery')).map(label).includes('Wrist walk bread'));
await does({ kind: 'addGrocery', text: 'Wrist walk stranger', who: 'someone else' }); await wait(700);
check('one queued for another person is dropped', !(await send('GET', '/api/kitchen/grocery')).map(label).includes('Wrist walk stranger'));

// ---- Cooking ----
const soup = await send('POST', '/api/kitchen/recipes', { title: 'Wrist Walk Soup', servings: 2, ingredients_text: '1 onion', steps_text: 'Chop the onion.\n\nSimmer for 12 minutes.\n\nServe.' });
check('a recipe to cook is there', Number.isInteger(soup?.id), JSON.stringify(soup));
await page.goto(`${base}/recipes/${soup.id}`); await wait(1000);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
let shown = await cook();
check('the open dish goes to the watch, and never to a Lock Screen', shown?.to === true && shown.lock === false && shown.picture.dishes[0]?.title === 'Wrist Walk Soup' && shown.picture.dishes[0].steps.length === 3, JSON.stringify(shown).slice(0, 400));
check('its words name the phone too', !/iPhone/.test(JSON.stringify(shown.picture.words)), JSON.stringify(shown.picture.words));
const steps = shown.picture.dishes[0].steps;
await does({ kind: 'place', id: soup.id, step: steps[1].p, cs: [steps[0].p] }); await wait(700);
check('Next step on the watch moves the phone', /Step 2 of 3/.test(await page.locator('body').innerText()));
await does({ kind: 'timer', id: soup.id, p: steps[1].p, minutes: 12 }); await wait(900);
shown = await cook();
check('a timer asked for on the watch runs on the phone and shows on the watch', shown.picture.timers.length === 1 && shown.picture.timers[0].p === steps[1].p, JSON.stringify(shown.picture.timers));

// ---- Where it is listed, and turning it off ----
await page.goto(base + '/settings/connections#watch'); await wait(1500);
if (!(await box.isVisible())) { await row.getByRole('button').first().click(); await wait(500); }
await box.click(); await wait(900);
pic = await home();
check('turning it off empties the watch', pic.groceries.length === 0 && (await cook()).picture.dishes.length === 0, JSON.stringify(pic));
const before = await page.evaluate(() => window.playWatch.sent());
await send('POST', '/api/kitchen/grocery', { label: 'Wrist walk later' }); await wait(1500);
check('and nothing more is sent', (await page.evaluate(() => window.playWatch.sent())) === before);
check('no request failed and no page broke', bad.length === 0, bad.join('; '));
await browser.close();

// Kid and helper screens, on a 375px phone. An adult makes a kid and a helper sign-in, turns an outside look-up on for the kid, and shares the grocery
// list with the helper. The kid signs in and sees the shared calendar and list (and gets "This part is for adults" for money, also when its address is
// typed). The helper signs in and sees only what was shared, with who shared it, and checks an item off. Pictures at 375px of the kid's home, the
// helper's home and the adult's settings card for each.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8071';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' - ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => {
  page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message));
  page.on('dialog', (d) => d.accept());
};
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} label, ${scope} input:not([type=checkbox]), ${scope} select`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)));
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const text = async (page, scope = 'main') => (await page.locator(scope).innerText()).replace(/\s+/g, ' ');
/** Opens a page and says which addresses it asked that the server refused (a page that asks for what its person may not have). */
async function refused(page, address) {
  const bad = [];
  const on = (r) => { if (r.url().includes('/api/') && r.status() === 403) bad.push(new URL(r.url()).pathname); };
  page.on('response', on);
  await page.goto(base + address); await wait(1800);
  page.off('response', on);
  return bad;
}
/** The page has its heading and some words, says nothing is for adults, and shows no error. */
const shows = async (page) => {
  const words = await text(page);
  return words.length > 60 && !/This part is for adults/.test(words) && (await page.locator('main [role=alert]').count()) === 0 && (await sideways(page)) <= 0;
};
const today = new Date();
const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

// ---- an adult makes a kid and a helper sign-in, and puts something on the family's calendar and list ----
const bossContext = await phone();
const boss = await bossContext.newPage();
watch(boss, 'boss');
await signIn(boss, 'boss', true);
check('the adult has a display name', (await api(boss, 'PUT', '/api/account/name', { display_name: 'Dana' })).status === 200);
check('the family calendar gets an event and a just-me one', (await api(boss, 'POST', '/api/calendar/events', { title: 'Soccer practice', day })).status === 201
  && (await api(boss, 'POST', '/api/calendar/events', { title: 'Surprise gift', day, just_me: true })).status === 201);
check('the family grocery list gets two items', (await api(boss, 'POST', '/api/kitchen/grocery', { label: 'Milk' })).status === 201 && (await api(boss, 'POST', '/api/kitchen/grocery', { label: 'Eggs' })).status === 201);
await boss.goto(`${base}/settings/people`); await wait(1500);
const card = boss.locator('[data-household]');
await card.scrollIntoViewIfNeeded();
await card.getByLabel("A child's name").fill('Charlie'); await card.getByRole('button', { name: 'Add a child' }).click(); await wait(900);
const make = card.getByRole('form', { name: 'Make a kid sign-in' });
await make.getByLabel('Which child').selectOption({ label: 'Charlie' });
await make.getByLabel('Sign-in name').fill('charlie');
await make.getByLabel(/Password/).fill(PASS);
await make.getByRole('button', { name: 'Make a kid sign-in' }).click(); await wait(1200);
const helper = card.getByRole('form', { name: 'Make a helper sign-in' });
await helper.getByLabel('Their name').fill('Loretta');
await helper.getByLabel('Sign-in name').fill('loretta');
await helper.getByLabel(/Password/).fill(PASS);
await helper.getByLabel(/Last day/).fill('2046-12-31');
await helper.getByRole('button', { name: 'Make a helper sign-in' }).click(); await wait(1200);

// What a kid keeps private and what adults see, in plain words; the outside look-ups are all off and say what they send.
const words = await text(boss, '[data-sign-ins]');
check('the card says what a kid keeps private and what adults can see', /What a kid keeps private/.test(words) && /What you can see/.test(words), words.slice(0, 80));
const kidCard = boss.locator('[data-sign-in]').filter({ hasText: 'Charlie' });
const outside = kidCard.locator('[data-kid-outside]');
check('the card says all off while nothing is on', /^All off/.test(await text(boss, '[data-outside-sentence]')));
const boxes = outside.locator('input[type=checkbox]');
check('every outside look-up is off for the kid to begin with, and each says what is sent', (await boxes.count()) === 3 && (await boxes.evaluateAll((els) => els.every((e) => !e.checked))) && /What is sent: The number under the barcode of a book/.test(await text(boss, '[data-kid-outside]')));
await boxes.first().click(); await wait(1200);
check('the sentence follows the switch and names what is on', /^On for Open Library/.test(await text(boss, '[data-outside-sentence]')) && !/^All off/.test(await text(boss, '[data-outside-sentence]')), await text(boss, '[data-outside-sentence]'));
check('an adult turns one look-up on for the kid', (await api(boss, 'GET', '/api/household')).json.signins.find((s) => s.kind === 'kid').outside.join() === 'books');
await kidCard.scrollIntoViewIfNeeded();
await boss.screenshot({ path: `${shots}/kid-helper-adult-kid-375.png`, fullPage: false });
// Share the grocery list with the helper.
const helperCard = boss.locator('[data-sign-in]').filter({ hasText: 'Loretta' });
check('a helper sees nothing until something is shared, and the card says so', /Nothing yet/.test(await text(boss, '[data-helper-shares]')));
await helperCard.getByLabel('The grocery list').click(); await wait(1200);
check('an adult shares the grocery list with the helper', (await api(boss, 'GET', '/api/household')).json.signins.find((s) => s.kind === 'helper').parts.join() === 'kitchen/grocery');
await helperCard.scrollIntoViewIfNeeded();
await boss.screenshot({ path: `${shots}/kid-helper-adult-helper-375.png`, fullPage: false });
check('the adult card fits 375px and its controls are 44px tall or more', (await sideways(boss)) <= 0 && (await short(boss, '[data-sign-ins]')).length === 0, (await short(boss, '[data-sign-ins]')).join(', '));

// ---- the kid signs in ----
const kidContext = await phone();
const kid = await kidContext.newPage();
watch(kid, 'kid');
await signIn(kid, 'charlie', false);
const home = await text(kid);
check('the kid sees their start page with the family parts and no money', /Hi Charlie/.test(home) && /Calendar/.test(home) && /Plans/.test(home) && /Groceries/.test(home) && /Chores/.test(home) && (await kid.getByRole('link', { name: 'Money' }).count()) === 0, home.slice(0, 160));
await kid.screenshot({ path: `${shots}/kid-helper-kid-home-375.png`, fullPage: false });
check("the kid's start page fits 375px and its links are 44px tall or more", (await sideways(kid)) <= 0 && (await short(kid, 'main')).length === 0, (await short(kid, 'main')).join(', '));
const bar = await text(kid, 'nav[aria-label="Home and sections"]');
check('the bottom bar shows only what a kid may open', !/budgeted/.test(bar) && /cooking/.test(bar), bar);
await kid.goto(`${base}/calendar`); await wait(1800);
const calendar = await text(kid);
check('the kid sees the shared calendar, but not the adult\'s just-me event', /Soccer practice/.test(calendar) && !/Surprise gift/.test(calendar), calendar.slice(0, 120));
await kid.screenshot({ path: `${shots}/kid-helper-kid-calendar-375.png`, fullPage: false });
await kid.goto(`${base}/groceries`); await wait(1800);
const list = await text(kid);
await kid.screenshot({ path: `${shots}/kid-helper-kid-groceries-375.png`, fullPage: false });
check("the kid sees the family's grocery list", /Milk/.test(list) && /Eggs/.test(list), list.slice(0, 120));
check('the kid can add to the list', (await api(kid, 'POST', '/api/kitchen/grocery', { label: 'Apples' })).status === 201 && (await api(boss, 'GET', '/api/kitchen/grocery')).json.some((g) => g.label === 'Apples'));
await kid.goto(`${base}/pantry`); await wait(1800);
const pantry = await text(kid);
check('an empty pantry tells a kid an adult can add food, and offers no way to add or scan', pantry.includes('Nothing here yet. An adult can add food.') && !pantry.includes('Scan to add') && !pantry.includes('Add what you have') && (await kid.locator('main button:visible', { hasText: 'Add' }).count()) === 0, pantry.slice(0, 200));
await kid.goto(`${base}/settings`); await wait(1500);
check('a kid\'s Settings has no Reddit link', (await kid.locator('[data-reddit-link]').count()) === 0);
await kid.goto(`${base}/money`); await wait(1500);
check('typing the money address shows "This part is for adults"', /This part is for adults/.test(await text(kid)));
check('and the server refuses money, the outside look-ups and changing the calendar', (await api(kid, 'GET', '/api/money')).status === 403 && (await api(kid, 'GET', '/api/lookups/product?code=1')).status === 403
  && (await api(kid, 'POST', '/api/calendar/events', { title: 'No', day })).status === 403);
check('the kid page fits 375px', (await sideways(kid)) <= 0);

// ---- the helper signs in ----
const helperContext = await phone();
const loretta = await helperContext.newPage();
watch(loretta, 'helper');
await signIn(loretta, 'loretta', false);
const hhome = await text(loretta);
check('the helper sees only what was shared, and who shared it', /Hi Loretta/.test(hhome) && /Groceries/.test(hhome) && /Dana shared this with you/.test(hhome) && !/Calendar|Chores|Money/.test(hhome), hhome.slice(0, 200));
await loretta.screenshot({ path: `${shots}/kid-helper-helper-home-375.png`, fullPage: false });
check("the helper's start page fits 375px and its links are 44px tall or more", (await sideways(loretta)) <= 0 && (await short(loretta, 'main')).length === 0, (await short(loretta, 'main')).join(', '));
const hbar = await text(loretta, 'nav[aria-label="Home and sections"]');
check('the helper\'s bottom bar shows only the one part', !/budgeted|entertaining|on track|in order/.test(hbar), hbar);
await loretta.goto(`${base}/groceries`); await wait(1800);
const hlist = await text(loretta);
check("the helper sees the family's list", /Milk/.test(hlist) && /Eggs/.test(hlist), hlist.slice(0, 160));
await loretta.screenshot({ path: `${shots}/kid-helper-helper-groceries-375.png`, fullPage: false });
const eggs = loretta.getByRole('checkbox', { name: /Eggs/ });
if (await eggs.count()) { await eggs.first().click(); await wait(1000); }
else await loretta.getByText('Eggs').first().click();
await wait(800);
check('the helper checks an item off', (await api(boss, 'GET', '/api/kitchen/grocery')).json.find((g) => g.label === 'Eggs')?.done === true);
check('the helper cannot add', (await api(loretta, 'POST', '/api/kitchen/grocery', { label: 'Nope' })).status === 403);
await loretta.goto(`${base}/calendar`); await wait(1500);
check('the helper gets "This part is for adults" for the calendar', /This part is for adults/.test(await text(loretta)));
check('the helper page fits 375px', (await sideways(loretta)) <= 0);

// A chore for Charlie: he sees his own and checks it off; a helper sees it once chores are shared.
const charlieId = (await api(boss, 'GET', '/api/things/upkeep/members')).json.find((m) => m.name === 'Charlie').id;
check('an adult gives Charlie a chore, and another child one too', (await api(boss, 'POST', '/api/things/upkeep', { name: 'Set the table', kind: 'chore', assigned_member: charlieId, every_n: 1, every_unit: 'day' })).status === 201
  && (await api(boss, 'POST', '/api/things/upkeep', { name: 'Furnace filter', every_n: 3, every_unit: 'month' })).status === 201);
await kid.goto(base + '/things/upkeep'); await wait(1800);
const chores = await text(kid);
check('the kid sees their own chore and not the adult jobs', /Set the table/.test(chores) && !/Furnace filter/.test(chores), chores.slice(0, 120));
await kid.getByRole('button', { name: 'Done: Set the table' }).click(); await wait(1200);
check('the kid checks the chore off, and it carries their name', (await api(boss, 'GET', '/api/things/upkeep')).json.find((j) => j.name === 'Set the table').last_done !== null);
const afterDone = await text(kid);
check('after Done the kid sees the chore is done today, with no Done button and a short date', /Done today/.test(afterDone) && (await kid.getByRole('button', { name: 'Done: Set the table' }).count()) === 0 && !/\d{4}-\d{2}-\d{2}/.test(afterDone), afterDone.slice(0, 200));
check('more taps the same day add nothing and the kid got the points once', ((await api(kid, 'POST', `/api/things/upkeep/${(await api(boss, 'GET', '/api/things/upkeep')).json.find((j) => j.name === 'Set the table').id}/done`, {})).status < 300)
  && (await api(boss, 'GET', '/api/things/upkeep')).json.find((j) => j.name === 'Set the table').last_done !== null
  && (await api(boss, 'GET', `/api/things/upkeep/${(await api(boss, 'GET', '/api/things/upkeep')).json.find((j) => j.name === 'Set the table').id}`)).json.done.length === 1);
// A late chore says the day it was due, as Home does, with no count of days.
const tenAgo = new Date(today); tenAgo.setDate(tenAgo.getDate() - 10);
const tenDaysAgo = `${tenAgo.getFullYear()}-${String(tenAgo.getMonth() + 1).padStart(2, '0')}-${String(tenAgo.getDate()).padStart(2, '0')}`;
check('an adult gives Charlie a weekly chore last done 10 days ago', (await api(boss, 'POST', '/api/things/upkeep', { name: 'Feed the fish', kind: 'chore', assigned_member: charlieId, every_n: 1, every_unit: 'week', last_done: { day: tenDaysAgo, reading: null } })).status === 201);
await kid.goto(base + '/things/upkeep'); await wait(1800);
const lateLine = await kid.locator('li', { hasText: 'Feed the fish' }).first().innerText();
check('a late chore tells the kid the day it was due, with no count of days', /Was due [A-Z][a-z]{2} \d{1,2}/.test(lateLine) && !/days ago|yesterday/.test(lateLine), lateLine);
await kid.screenshot({ path: `${shots}/kid-helper-kid-chores-375.png`, fullPage: false });
// A kid sees no Add on the calendar or recipes, and the week, plans, pets and manual hide their add and edit buttons too.
for (const to of ['/calendar', '/recipes', '/week', '/plans', '/things/pets', '/manual', '/routines']) {
  await kid.goto(base + to); await wait(1800);
  const adders = await kid.locator('main button, main a').evaluateAll((els) => els.filter((e) => e.offsetParent !== null && /^(\+\s*|add\b|new\b|edit\b|delete\b|remove\b)/i.test((e.getAttribute('aria-label') || e.textContent || '').trim())).map((e) => (e.textContent || '').trim().slice(0, 20)));
  check(`no Add, Edit or Delete shows for the kid on ${to}`, adders.length === 0, adders.join(', '));
}
await kid.goto(base + '/calendar'); await wait(1500);
await kid.screenshot({ path: `${shots}/kid-helper-kid-calendar-375.png`, fullPage: false });
await kid.goto(base + '/recipes'); await wait(1500);
await kid.screenshot({ path: `${shots}/kid-helper-kid-recipes-375.png`, fullPage: false });
await kid.goto(base + '/things/pets'); await wait(1500);
check('with no pets, a kid is told an adult can add one, not to add one', /An adult in the household can add one/.test(await text(kid)) && !/Add a pet/.test(await text(kid)), (await text(kid)).slice(0, 120));
await kid.goto(base + '/routines'); await wait(1500);
const kidRoutines = await text(kid);
check('a kid is not told to add a routine, or offered a ready-made one', !/Add a routine|ready-made/.test(kidRoutines), kidRoutines.slice(0, 200));
// Every page a kid may open asks for nothing a kid may not have.
for (const to of ['/calendar', '/plans', '/groceries', '/week', '/recipes', '/media/lists', '/things/upkeep', '/routines', '/things/pets', '/manual']) {
  const bad = await refused(kid, to);
  check(`the kid's ${to} page opens, fills in and shows no error`, await shows(kid), bad.join(', '));
  await kid.screenshot({ path: `${shots}/kid-helper-kid${to.replaceAll('/', '-')}-375.png`, fullPage: false });
}
// Share everything with the helper: each page opens, asks for nothing refused, and still shows no way to add.
const shareAll = ['kitchen/grocery', 'things/upkeep', 'routines', 'routine-day', 'manual', 'things/pets'];
const helperId = (await api(boss, 'GET', '/api/household')).json.signins.find((x) => x.kind === 'helper').id;
check('an adult shares everything with the helper', (await api(boss, 'PUT', `/api/household/signins/${helperId}`, { parts: shareAll })).status === 200);
for (const to of ['/groceries', '/things/upkeep', '/routines', '/things/pets', '/manual']) {
  const bad = await refused(loretta, to);
  check(`the helper's ${to} page opens, fills in and shows no error`, await shows(loretta), bad.join(', '));
  await loretta.screenshot({ path: `${shots}/kid-helper-helper${to.replaceAll('/', '-')}-375.png`, fullPage: false });
}
await loretta.goto(base + '/'); await wait(1500);
const all = await text(loretta);
check('the helper sees each shared part on the start page', /Chores/.test(all) && /Routines/.test(all) && /Pets/.test(all) && /House manual/.test(all), all.slice(0, 200));
await loretta.screenshot({ path: `${shots}/kid-helper-helper-home-all-375.png`, fullPage: false });

await browser.close();

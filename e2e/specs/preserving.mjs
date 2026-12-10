// Canning and preserving, part 1: Put up a batch on the Pantry. A water bath batch with "My own" (the calm line), a freezing batch (no
// source question, no seal check), the seal check with 1 unsealed (it lands in the fridge), using a jar, the Batches view, and Make again.
// At phone width (375px), with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
const outside = new Set();
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && u.protocol.startsWith('http')) outside.add(u.host); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = async () => page.locator('main').innerText();
const dialog = page.getByRole('dialog');
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
// Every select and input in the sheet sits inside the sheet's own edges (a w-full box in a row once ran past the card).
const fits = () => page.evaluate(() => {
  const box = document.querySelector('[role=dialog]')?.getBoundingClientRect();
  if (!box) return ['no sheet'];
  return [...document.querySelectorAll('[role=dialog] select, [role=dialog] input, [role=dialog] textarea')].filter((el) => el.offsetParent !== null)
    .filter((el) => { const r = el.getBoundingClientRect(); return r.right > box.right + 0.5 || r.left < box.left - 0.5; }).map((el) => el.getAttribute('aria-label') || el.name || el.type || el.tagName);
});
const shot = (name) => page.screenshot({ path: `${shots}/preserving-${name}-375.png`, fullPage: true });
const pantryItems = async () => (await send('GET', '/api/kitchen/pantry?look=1')).items;
const found = async (name) => (await pantryItems()).find((i) => i.name.toLowerCase() === name.toLowerCase());

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await send('POST', '/api/things/places', { name: 'Cellar' });
await page.goto(base + '/pantry'); await wait(1200);
say('no new menu item: the Pantry has a Put up a batch button and a Batches button', await page.getByRole('button', { name: 'Put up a batch' }).isVisible() && await page.getByRole('button', { name: 'Batches' }).isVisible());

// ---------- a water bath batch with "My own" ----------
await page.getByRole('button', { name: 'Put up a batch' }).click(); await wait(600);
await dialog.getByLabel('What *').fill('Peaches');
await dialog.getByLabel('Method *').selectOption('Freezing'); await wait(200);
say('a freezing batch has no recipe question', await dialog.getByText("Where's the recipe from?").count() === 0);
await dialog.getByLabel('Method *').selectOption('Water bath canning'); await wait(200);
say('a canning method asks where the recipe is from', await dialog.getByText("Where's the recipe from?").isVisible());
say('with the six sources', (await dialog.getByLabel("Where's the recipe from?").locator('option').allInnerTexts()).join('|') === 'Pick one|National Center for Home Food Preservation|USDA guide|Ball book|Extension office|Another tested source|My own or family recipe');
say('no calm line until My own is picked', await dialog.locator('[data-own-recipe]').count() === 0);
await dialog.getByLabel("Where's the recipe from?").selectOption('My own or family recipe'); await wait(200);
say('My own or family recipe shows the calm line', (await dialog.locator('[data-own-recipe]').innerText()) === 'For canning, a tested recipe is what keeps jars safe.');
await dialog.getByLabel('Put up on').fill(inDays(-1));
await dialog.getByLabel('How many *').fill('7');
await dialog.getByLabel('Size (optional)').fill('pint');
await dialog.getByRole('combobox', { name: 'Where', exact: true }).click(); await dialog.getByRole('combobox', { name: 'Where', exact: true }).fill('Cellar'); await wait(300);
await dialog.getByRole('combobox', { name: 'Where', exact: true }).press('Enter'); await wait(400);
say('use by is empty and there are no quick buttons the first time', await dialog.getByLabel('Use by (optional)').inputValue() === '' && await dialog.getByRole('group', { name: 'Use by days you picked before' }).count() === 0);
say('the form words say nothing about times or how long food lasts', !/minutes|hours|lasts|safe to eat/i.test(await dialog.innerText()));
say('every box and select fits inside the form: ' + JSON.stringify(await fits()), (await fits()).length === 0);
say('controls in the form are 44px tall: ' + JSON.stringify(await tooSmall([dialog.locator('button'), dialog.locator('select'), dialog.locator('input')])), (await tooSmall([dialog.locator('button'), dialog.locator('select'), dialog.locator('input')])).length === 0);
say('the form fits 375px with no sideways scroll', await noSideways());
await dialog.evaluate((el) => el.scrollTo?.(0, 0));
await shot('form');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
let peaches = await found('Peaches');
say('the jars are in the pantry at the place picked, 7 jars, no use-by: ' + JSON.stringify([peaches?.quantity, peaches?.unit, peaches?.place, peaches?.expires_on]), peaches?.quantity === 7 && peaches.unit === 'jar' && peaches.place === 'Cellar' && peaches.expires_on === null);
say('saving opens the Batches view', /Made 7 jars, pint\. 7 left\./.test(await text()));

// ---------- a freezing batch: no seal check ----------
await page.getByRole('button', { name: 'Put up a batch' }).click(); await wait(600);
await dialog.getByLabel('What *').fill('Green beans');
await dialog.getByLabel('Method *').selectOption('Freezing');
await dialog.getByLabel('How many *').fill('4');
await dialog.getByLabel('Jars or containers').selectOption('container');
await dialog.getByRole('combobox', { name: 'Where', exact: true }).click(); await dialog.getByRole('combobox', { name: 'Where', exact: true }).fill('Freezer'); await wait(300);
await dialog.getByRole('combobox', { name: 'Where', exact: true }).press('Enter'); await wait(400);
await dialog.getByLabel('Use by (optional)').fill(inDays(300));
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
const log = await send('GET', '/api/kitchen/pantry/preserving');
const beans = log.batches.find((b) => b.what === 'Green beans');
say('the freezing batch has no source and no seal check: ' + JSON.stringify([beans?.source, beans?.seal_state]), beans?.source === null && beans?.seal_state === null);
say('the batch went to the freezer and says when it was frozen', (await found('Green beans'))?.in_freezer === true && Boolean((await found('Green beans'))?.frozen_on));
say('the quick buttons now come from the freezing pick, 300 days on, and only for freezing', JSON.stringify(log.quick) === JSON.stringify({ Freezing: [300] }));

// ---------- the seal check ----------
await page.getByRole('button', { name: 'Food', exact: true }).click(); await wait(500);
const check = page.locator('[data-seal-check]');
say('the pantry asks "Did all 7 seal?" the morning after', /Peaches\. Did all 7 seal\?/.test(await check.innerText()));
say('only the canned batch is asked about', (await check.locator('li').count()) === 1);
say('seal check controls are 44px tall', (await tooSmall([check.locator('button')])).length === 0);
await shot('seal');
await check.getByRole('button', { name: 'No' }).click(); await wait(300);
await check.getByLabel("How many didn't seal?").fill('1');
await shot('seal-no');
await check.getByRole('button', { name: 'Save' }).click(); await wait(1200);
peaches = await found('Peaches');
const odd = await found("Peaches (didn't seal)");
say('the 1 that did not seal is its own pantry line in the Fridge: ' + JSON.stringify([odd?.quantity, odd?.place]), odd?.quantity === 1 && odd.place === 'Kitchen › Fridge');
say('the other 6 stay in the Cellar', peaches?.quantity === 6 && peaches.place === 'Cellar');
say('the question is gone', await page.locator('[data-seal-check]').count() === 0);

// ---------- use a jar ----------
await page.getByRole('button', { name: /^Peaches/ }).first().click(); await wait(500);
await dialog.getByRole('button', { name: 'Change' }).first().click(); await wait(300);
await dialog.getByLabel('How much').fill('5');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1000);
await page.keyboard.press('Escape'); await wait(300);
say('using a jar counts it down in the pantry', (await found('Peaches'))?.quantity === 5);

// ---------- Batches ----------
await page.getByRole('button', { name: 'Batches', exact: true }).click(); await wait(700);
const t = await text();
say('Batches is grouped by year', new RegExp(`${new Date().getFullYear()}|${new Date(Date.now() - 864e5).getFullYear()}`).test(t));
say('it says what was made, how many are left and what did not seal: ' + JSON.stringify(t.match(/Made 7 jars[^\n]*/)?.[0]), /Made 7 jars, pint\. 5 left\. 1 didn't seal\./.test(t));
say('and the recipe source, with no flag or mark about it', /Recipe: My own or family recipe/.test(t) && !/unsafe|warning|not tested/i.test(t));
await page.getByLabel('Put up more next year').first().fill('Double the batch'); await page.getByLabel('Put up more next year').first().blur(); await wait(800);
say('the next-year note is kept', (await send('GET', '/api/kitchen/pantry/preserving')).batches.some((b) => b.next_year === 'Double the batch'));
say('Batches fits 375px with no sideways scroll', await noSideways());
say('Batches controls are 44px tall: ' + JSON.stringify(await tooSmall([page.locator('main button'), page.locator('main input')])), (await tooSmall([page.locator('main button'), page.locator('main input')])).length === 0);
await shot('batches');

// ---------- Make again ----------
await page.locator('[data-batch-log]', { hasText: 'Peaches' }).getByRole('button', { name: 'Make again' }).click(); await wait(600);
say('Make again opens the form filled in, for today, with no use-by', await dialog.getByLabel('What *').inputValue() === 'Peaches' && await dialog.getByLabel('Method *').inputValue() === 'Water bath canning'
  && await dialog.getByLabel('How many *').inputValue() === '7' && await dialog.getByLabel('Put up on').inputValue() === inDays(0) && await dialog.getByLabel('Use by (optional)').inputValue() === ''
  && await dialog.getByLabel("Where's the recipe from?").inputValue() === 'My own or family recipe');
say('and its own-recipe line shows again', await dialog.locator('[data-own-recipe]').isVisible());
await page.keyboard.press('Escape'); await wait(300);

// ---------- Edit a batch ----------
const peachCard = () => page.locator('[data-batch-log]', { hasText: 'Peaches' });
say('Edit and Delete are 44px tall on each batch', (await tooSmall([page.locator('[data-batch-log] button')])).length === 0);
await peachCard().getByRole('button', { name: 'Edit', exact: true }).click(); await wait(600);
say('Edit opens the batch filled in, with no How many box', await dialog.getByLabel('What *').inputValue() === 'Peaches' && await dialog.getByLabel('Method *').inputValue() === 'Water bath canning'
  && await dialog.getByLabel("Where's the recipe from?").inputValue() === 'My own or family recipe' && await dialog.getByLabel('How many *').count() === 0);
say('and says how to change how many are left', await dialog.getByText('To change how many are left, change it in the pantry.').isVisible());
say('Edit form fits: ' + JSON.stringify(await fits()), (await fits()).length === 0 && await noSideways());
say('Edit form controls are 44px tall', (await tooSmall([dialog.locator('button'), dialog.locator('select'), dialog.locator('input')])).length === 0);
await dialog.getByLabel('What *').fill('Peaches and plums');
await dialog.getByLabel("Where's the recipe from?").selectOption('Ball book');
await dialog.getByLabel('Size (optional)').fill('quart');
await shot('edit');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1000);
const edited = (await send('GET', '/api/kitchen/pantry/preserving')).batches.find((b) => b.what === 'Peaches and plums');
say('the edit is saved and the count stays: ' + JSON.stringify([edited?.count, edited?.source, edited?.size, edited?.left]), edited?.count === 7 && edited.source === 'Ball book' && edited.size === 'quart' && edited.left === 5);
say('the pantry line keeps its own name and count', (await found('Peaches'))?.quantity === 5 && !(await found('Peaches and plums')));
await page.locator('[data-batch-log]', { hasText: 'Peaches and plums' }).getByRole('button', { name: 'Edit', exact: true }).click(); await wait(600);
await dialog.getByLabel('Method *').selectOption('Freezing'); await wait(200);
say('a method that is not canning hides the recipe question', await dialog.getByText("Where's the recipe from?").count() === 0);
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1000);
const moved = (await send('GET', '/api/kitchen/pantry/preserving')).batches.find((b) => b.what === 'Peaches and plums');
say('and the source is cleared: ' + JSON.stringify([moved?.method, moved?.source, moved?.seal_state]), moved?.method === 'Freezing' && moved.source === null);

// ---------- Delete a batch, then Restore ----------
await page.locator('[data-batch-log]', { hasText: 'Green beans' }).getByRole('button', { name: 'Delete', exact: true }).click(); await wait(400);
const ask = page.locator('[data-delete-batch]');
say('Delete asks first, in plain words', (await ask.innerText()).startsWith('Delete this batch? The jars stay in your pantry. It goes to the trash for 30 days.'));
say('the question fits and its buttons are 44px tall', await noSideways() && (await tooSmall([ask.locator('button')])).length === 0);
await shot('delete');
await ask.getByRole('button', { name: 'Keep it' }).click(); await wait(300);
say('Keep it changes nothing', (await send('GET', '/api/kitchen/pantry/preserving')).batches.some((b) => b.what === 'Green beans'));
await page.locator('[data-batch-log]', { hasText: 'Green beans' }).getByRole('button', { name: 'Delete', exact: true }).click(); await wait(300);
await page.locator('[data-delete-batch]').getByRole('button', { name: 'Yes, delete it' }).click(); await wait(1000);
say('deleting takes it off the log but the beans stay in the pantry', !(await send('GET', '/api/kitchen/pantry/preserving')).batches.some((b) => b.what === 'Green beans') && (await found('Green beans'))?.quantity === 4);
const trash = await send('GET', '/api/trash');
const entry = trash.find((t) => t.label === 'Green beans');
say('it is in the trash', Boolean(entry));
await page.goto(base + '/settings#trash'); await wait(1800);
await page.getByRole('button', { name: 'Bring back Green beans' }).click(); await wait(1200);
say('Restore brings the batch back', (await send('GET', '/api/kitchen/pantry/preserving')).batches.some((b) => b.what === 'Green beans' && b.count === 4) && (await send('GET', '/api/trash')).length === 0);
await page.goto(base + '/pantry'); await wait(1000);

// ---------- the front page ----------
await send('POST', '/api/kitchen/pantry/preserving', { what: 'Salsa', method: 'Pressure canning', source: 'Ball book', count: 3, made_on: inDays(-1) });
await page.goto(base + '/'); await wait(1800);
const home = await page.locator('main').innerText();
say('the front page asks "Did all 3 seal?" with the pantry reminders', /Salsa\. Did all 3 seal\?/.test(home));
await page.locator('[data-seal-check]').getByRole('button', { name: 'Yes' }).click(); await wait(1000);
say('Yes ends it', (await send('GET', '/api/kitchen/pantry/preserving')).seals.length === 0 && !/Did all 3 seal/.test(await page.locator('main').innerText()));
say('the front page fits 375px with no sideways scroll', await noSideways());

// ---------- part 2, A: jar labels, the scan code and "We opened one" ----------
const jam = await send('POST', '/api/kitchen/pantry/preserving', { what: 'Strawberry jam', method: 'Water bath canning', source: 'Ball book', count: 6, size: 'half-pint', made_on: inDays(-2) });
await page.goto(base + '/pantry'); await wait(1000);
await page.getByRole('button', { name: 'Batches', exact: true }).click(); await wait(700);
await page.locator('[data-batch-log]', { hasText: 'Strawberry jam' }).getByRole('link', { name: 'Print labels' }).click(); await wait(1500);
say('Print labels opens the sticker sheet for that batch: ' + page.url(), page.url().endsWith(`/things/stickers?batch=${jam.id}`));
say('the sheet says Labels for Strawberry jam, with one label for each of the 6 jars', await page.getByRole('heading', { name: 'Labels for Strawberry jam' }).isVisible() && await page.locator('.sticker-sheet li').count() === 6);
const label = page.locator('.sticker-sheet li').first();
say('a label says what it is and the put-up day', (await label.innerText()).includes('Strawberry jam') && /Put up [A-Z][a-z]{2} \d{1,2}, \d{4}/.test(await label.innerText()));
say('its scan code is a picture drawn on the device and the address is inside Life Is: ' + (await label.getAttribute('data-address')), (await label.locator('img').getAttribute('src')).startsWith('data:') && (await label.getAttribute('data-address')) === `${base}/pantry/batch/${jam.id}`);
await page.getByLabel('How many labels').fill('4'); await wait(900);
say('How many changes the number of labels', await page.locator('.sticker-sheet li').count() === 4);
say('labels page fits 375px with no sideways scroll and its controls are 44px tall: ' + JSON.stringify(await tooSmall([page.locator('main button'), page.locator('main input'), page.locator('main select'), page.locator('main a')])),
  await noSideways() && (await tooSmall([page.locator('main button'), page.locator('main input'), page.locator('main select')])).length === 0);
await shot('labels');
await page.emulateMedia({ media: 'print' });
await page.locator('.sticker-sheet').screenshot({ path: `${shots}/preserving-labels-print-375.png` });
say('printing shows only the labels, none of the page controls', !(await page.getByRole('button', { name: /^Print/ }).isVisible()));
await page.emulateMedia({ media: 'screen' });
// A visitor who is not signed in sees the sign-in page, not the batch.
const stranger = await browser.newContext({ viewport: { width: 375, height: 812 } });
const out = await stranger.newPage();
await out.goto(`${base}/pantry/batch/${jam.id}`); await out.waitForTimeout(1500);
const outText = await out.locator('body').innerText();
say('the scan code means nothing to someone who is not signed in', !/Strawberry jam/.test(outText) && /Sign in/i.test(outText));
say('and the server answers them 401', (await out.evaluate(async (a) => (await fetch(a)).status, `/api/kitchen/pantry/preserving/${jam.id}`)) === 401);
await stranger.close();
// The address a label carries opens the batch, with a button to use one jar.
await page.goto(`${base}/pantry/batch/${jam.id}`); await wait(1200);
say('the scan code opens the batch with We opened one', (await page.locator('[data-batch-page]').innerText()).includes('Strawberry jam') && await page.getByRole('button', { name: 'We opened one' }).isVisible());
say('it says what was made and how many are left', /Made 6 jars, half-pint\. 6 left\./.test(await text()));
await page.getByRole('button', { name: 'We opened one' }).click(); await wait(900);
say('We opened one uses one jar from its pantry line: ' + (await found('Strawberry jam'))?.quantity, (await found('Strawberry jam'))?.quantity === 5 && /Opened one\. 5 left\./.test(await text()));
say('the batch page fits 375px, controls 44px', await noSideways() && (await tooSmall([page.locator('main button'), page.locator('main a')])).length === 0);
await shot('opened');

// ---------- part 2, B: the garden ----------
const plant = await send('POST', '/api/garden/plants', { name: 'Cucumbers', kind: 'veg', crop: 'cucumber' });
await send('POST', `/api/garden/plants/${plant.id}/harvests`, { amount: 12, unit: 'lb', note: null, pantry: false });
await page.goto(`${base}/garden/${plant.id}`); await wait(1500);
await page.getByRole('button', { name: /^Put some up/ }).first().click(); await wait(700);
say('a garden harvest offers Put some up, which opens the sheet filled with what was harvested', await dialog.getByLabel('What *').inputValue() === 'Cucumbers' && (await dialog.getByLabel('Note (optional)').inputValue()) === 'From the garden, 12 lb');
say('the garden sheet fits and its controls are 44px tall', (await fits()).length === 0 && (await tooSmall([dialog.locator('button'), dialog.locator('select'), dialog.locator('input')])).length === 0 && await noSideways());
await dialog.getByLabel('Method *').selectOption('Fridge pickles');
await dialog.getByLabel('How many *').fill('3');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
say('saving puts the batch in the log and says where to find it', (await send('GET', '/api/kitchen/pantry/preserving')).batches.some((b) => b.what === 'Cucumbers' && b.note === 'From the garden, 12 lb') && /Put up\. See it under Batches/.test(await text()));
await page.locator('main').getByText('Put up. See it under Batches').scrollIntoViewIfNeeded();
await shot('garden-harvest');
await page.goto(`${base}/garden`); await wait(1500);
const notesBox = page.locator('[data-put-up-more]');
say('the garden page shows the Put up more next year notes: ' + (await notesBox.innerText().catch(() => 'none')).replace(/ /g, ' '), /Double the batch/.test(await notesBox.innerText()));
say('the garden page fits 375px with no sideways scroll, buttons 44px: ' + JSON.stringify(await tooSmall([page.locator('main button'), page.locator('[data-put-up-more] a')])), await noSideways() && (await tooSmall([page.locator('main button'), page.locator('[data-put-up-more] a')])).length === 0);
await shot('garden');

// ---------- part 2, C: jars, lids and rings as things ----------
const things = async () => send('GET', '/api/things/items');
const thing = async (name) => (await things()).find((t) => t.name === name);
await page.goto(base + '/pantry'); await wait(1000);
await page.getByRole('button', { name: 'Batches', exact: true }).click(); await wait(700);
say('with no jar sizes set up, the only sign is one quiet button', await page.locator('[data-jar-supplies]').count() === 0 && await page.getByRole('button', { name: 'Count jars and lids' }).isVisible());
await page.getByRole('button', { name: 'Count jars and lids' }).click(); await wait(400);
const form = page.locator('[data-size-form]');
await form.getByLabel('Jar size').fill('quart');
await form.getByLabel('How many empty jars you have').fill('12');
await form.getByLabel('How many lids you have').fill('6');
await form.getByLabel('Lids running low at').fill('4');
say('the size form fits 375px and its controls are 44px tall', await noSideways() && (await tooSmall([form.locator('button'), form.locator('select'), form.locator('input')])).length === 0
  && await page.evaluate(() => { const f = document.querySelector('[data-size-form]').getBoundingClientRect(); return [...document.querySelectorAll('[data-size-form] select, [data-size-form] input')].every((el) => { const r = el.getBoundingClientRect(); return r.right <= f.right + 0.5 && r.left >= f.left - 0.5; }); }));
await form.getByRole('button', { name: 'Save' }).click(); await wait(1000);
say('the size is listed with its counts: ' + (await page.locator('[data-supply-size=quart]').innerText()), /quart: 12 empty jars, 6 lids/.test(await page.locator('[data-supply-size=quart]').innerText()));
const jarsThing = await thing('Quart jars (empty)');
say('they are Things in Kitchen tools and utensils: ' + JSON.stringify([jarsThing?.quantity, jarsThing?.kind]), jarsThing?.quantity === 12 && /Kitchen tools/.test(jarsThing.kind) && (await thing('Quart lids'))?.low_at === 4);
await send('POST', '/api/things/items', { kind_id: jarsThing.kind_id, name: 'Water bath canner', quantity: 1 });
await page.getByRole('button', { name: 'Put up a batch' }).click(); await wait(800);
await dialog.getByLabel('What *').fill('Dill pickles');
await dialog.getByLabel('Method *').selectOption('Water bath canning');
await dialog.getByLabel("Where's the recipe from?").selectOption('Ball book');
await dialog.getByLabel('How many *').fill('5');
await dialog.getByLabel('Jar size used').selectOption('quart'); await wait(300);
say('the sheet asks how many jars, lids and rings, filled with how many were made', await dialog.getByLabel('Empty jars used').getAttribute('placeholder') === '5' && await dialog.getByLabel('Lids used').getAttribute('placeholder') === '5' && await dialog.getByLabel('Rings used').count() === 0);
await dialog.getByLabel('Made in').selectOption({ label: 'Water bath canner' });
say('the sheet words say nothing about times or how long food lasts', !/minutes|hours|lasts|safe to eat/i.test(await dialog.innerText()));
say('the sheet fits: ' + JSON.stringify(await fits()), (await fits()).length === 0 && await noSideways() && (await tooSmall([dialog.locator('button'), dialog.locator('select'), dialog.locator('input')])).length === 0);
await dialog.locator('[data-jars-used]').scrollIntoViewIfNeeded();
await dialog.screenshot({ path: `${shots}/preserving-jars-sheet-375.png` });
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
say('putting up takes 5 jars and 5 lids from Things: ' + JSON.stringify([(await thing('Quart jars (empty)'))?.quantity, (await thing('Quart lids'))?.quantity]), (await thing('Quart jars (empty)'))?.quantity === 7 && (await thing('Quart lids'))?.quantity === 1);
const dill = page.locator('[data-batch-log]', { hasText: 'Dill pickles' });
say('the batch says what it used and what it was made in', /5 jars, 5 lids used \(quart\)\./.test(await dill.innerText()) && /Made in: Water bath canner/.test(await dill.innerText()));
const low = page.locator('[data-lids-low]');
say('lids are below the thing\'s own low amount, so it offers the grocery list: ' + (await low.innerText()), /quart lids are low: 1 left/.test(await low.innerText()));
say('and nothing was added on its own', !(await send('GET', '/api/kitchen/grocery')).some((g) => /lids/i.test(g.label)));
say('the Batches view fits and its controls are 44px tall: ' + JSON.stringify(await tooSmall([page.locator('main button'), page.locator('[data-jar-supplies] input'), page.locator('[data-jar-supplies] select')])), await noSideways() && (await tooSmall([page.locator('main button'), page.locator('[data-jar-supplies] input'), page.locator('[data-jar-supplies] select')])).length === 0);
await shot('jars');
await low.getByRole('button', { name: 'Add lids to the grocery list' }).click(); await wait(900);
say('Add lids to the grocery list adds one line, only when asked', (await send('GET', '/api/kitchen/grocery')).filter((g) => /quart lids/i.test(g.label)).length === 1 && /is on the grocery list/.test(await text()));
// Eating a jar returns an empty jar, not the lid.
await page.goto(`${base}/pantry/batch/${(await send('GET', '/api/kitchen/pantry/preserving')).batches.find((b) => b.what === 'Dill pickles').id}`); await wait(1200);
await page.getByRole('button', { name: 'We opened one' }).click(); await wait(900);
say('We opened one on a canned batch returns an empty jar to Things and the lid is not returned: ' + JSON.stringify([(await thing('Quart jars (empty)'))?.quantity, (await thing('Quart lids'))?.quantity]), (await thing('Quart jars (empty)'))?.quantity === 8 && (await thing('Quart lids'))?.quantity === 1);
await page.goto(base + '/pantry'); await wait(1000);
await page.getByRole('button', { name: 'Batches', exact: true }).click(); await wait(700);
say('the batch says one jar is back in Things', /1 empty jar back in Things/.test(await text()));

say('the browser itself never talked to anyone but Life Is: ' + ([...outside].join(', ') || 'no one'), outside.size === 0);
console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();

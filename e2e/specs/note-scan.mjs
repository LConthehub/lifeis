// Scan a note: a photo of a handwritten shopping or to-do list (drawn here as a printed picture, read on this device the way
// receipts are), or the words typed in, turned into lines to check first. The guess at groceries or to-do, switching it,
// taking a line off, Add, and where the lines land (the grocery list's own add, or Jottings). Then the app after the free
// trial, where the phone's own reader could not read a note: one plain line about the unlock.
// If the picture cannot be read in this browser, the walk-through says so and carries on with the words typed in.
// Pictures at phone width: note-scan-groceries-375.png, note-scan-todo-375.png, note-scan-after-trial-375.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 600) : ''}`); };
const note = (text) => results.push(`NOTE ${text}`);
process.on('exit', () => { try { writeFileSync(`${shots}/note-scan-results.txt`, results.join(String.fromCharCode(10))); } catch { /* the lines below are enough */ } console.log(results.join(String.fromCharCode(10))); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 900 }, colorScheme: 'light' });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('dialog', (d) => d.accept());
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const dialog = page.getByRole('dialog');
const scanNote = async () => { if (!(await page.locator('[data-scan-note]').count())) await page.getByRole('button', { name: 'More', exact: true }).click(); await page.locator('[data-scan-note]').click(); };
const text = async (selector = 'main') => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ');
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const shoot = (name) => page.screenshot({ path: `${shots}/note-scan-${name}-375.png`, fullPage: true });
// Controls under 44px tall, and any box that runs past the edge of the dialog it is in.
const trouble = () => page.evaluate(() => {
  const box = document.querySelector('[role=dialog]');
  const edge = box.getBoundingClientRect();
  const found = [];
  for (const e of box.querySelectorAll('button, select, textarea, input:not([type=file]):not([type=hidden]), summary')) {
    // A check box is as tall as the 44px label around it.
    const r = (e.type === 'checkbox' ? e.closest('label') ?? e : e).getBoundingClientRect();
    if (r.width === 0) continue;
    const name = (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24);
    if (r.height < 43.5) found.push(`short: ${name} ${Math.round(r.height)}`);
    if (r.right > edge.right + 0.5 || r.left < edge.left - 0.5) found.push(`past the edge: ${name}`);
  }
  return found;
});
const picture = async (lines, blank = false) => Buffer.from(await page.evaluate(([words, none]) => {
  const canvas = document.createElement('canvas'); canvas.width = 1100; canvas.height = 80 + words.length * 70;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111'; ctx.font = '44px "Courier New", monospace';
  if (!none) words.forEach((l, i) => ctx.fillText(l, 40, 70 + i * 70));
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
}, [lines, blank]), 'base64');
const lineTexts = () => page.locator('[data-scan-line] input:not([type=checkbox])').evaluateAll((els) => els.map((e) => e.value));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---- groceries: a photo of a handwritten list ----
await page.goto(base + '/groceries'); await wait(1500);
// An empty list keeps Scan a note under More; with something on the list it sits beside More.
check('an empty Groceries keeps Scan a note under More', await page.locator('[data-scan-note]').count() === 0);
await scanNote(); await wait(800);
check('Groceries has a Scan a note button', true);
const intro = await dialog.innerText();
check('the first screen says the photo is read on this device and is not sent or kept', /here on this device/.test(intro) && /not sent anywhere and is not kept/.test(intro), intro);
check('with no AI turned on it says how to get one, and offers typing', /turn on the assistant in Settings/.test(intro) && await dialog.getByLabel('Or type or paste the note').count() === 1, intro);
check('no AI button shows while the assistant is off', await dialog.locator('[data-scan-ai]').count() === 0);
check('the first screen fits: controls tall enough and inside the box', (await trouble()).length === 0 && !(await sideways()), JSON.stringify(await trouble()));

const groceryWords = ['milk', '2 lb chicken thighs', 'eggs', 'black beans'];
await dialog.getByLabel('Choose or take a photo of a note').setInputFiles({ name: 'note.jpg', mimeType: 'image/jpeg', buffer: await picture(groceryWords) });
for (let i = 0; i < 40 && await page.locator('[data-scan-review]').count() === 0 && !/sharper photo|couldn't be read|No lines/.test(await dialog.innerText()); i += 1) await wait(2000);
let reviewed = await page.locator('[data-scan-review]').count() > 0;
if (reviewed) {
  const got = await lineTexts();
  note(`the reader found these lines from the picture: ${got.join(' | ')}`);
  reviewed = got.length === 4 && /milk/i.test(got[0]) && /chicken/i.test(got[1]);
}
check('a picture of the note is read on the device into lines to check', reviewed, await dialog.innerText());
if (!reviewed) {
  note('the picture was not read well enough here; the words are typed in instead');
  if (await page.locator('[data-scan-review]').count() > 0) await dialog.getByRole('button', { name: 'Back' }).click();
  await dialog.getByLabel('Or type or paste the note').fill('milk, 2 lb chicken thighs, eggs, black beans');
  await dialog.getByRole('button', { name: 'Look it over' }).click(); await wait(1200);
}
check('the review step guesses Groceries and lists four lines, none added yet', await page.locator('[data-scan-review="groceries"]').count() === 1
  && await page.locator('[data-scan-line]').count() === 4 && (await send('GET', '/api/kitchen/grocery')).length === 0, await dialog.innerText());
check('Groceries is the chosen list', (await dialog.locator('[data-scan-list=groceries]').getAttribute('aria-pressed')) === 'true');
check('each line has a check box, an editable box and a remove button', await dialog.getByLabel('Add line 1', { exact: true }).count() === 1 && await dialog.getByLabel('Line 1', { exact: true }).count() === 1 && await dialog.getByLabel('Remove line 1', { exact: true }).count() === 1);
check('the review step fits: controls 44px tall and inside the box, no sideways scroll', (await trouble()).length === 0 && !(await sideways()), JSON.stringify(await trouble()));
await shoot('groceries');

// Switch the list, and back.
await dialog.locator('[data-scan-list=todo]').click(); await wait(300);
check('switching to To-do says where it goes and who sees it', /Jottings\. Only visible to you\./.test(await dialog.innerText()) && (await dialog.locator('[data-scan-list=todo]').getAttribute('aria-pressed')) === 'true');
check('switching keeps the lines', (await lineTexts()).length === 4);
await dialog.locator('[data-scan-list=groceries]').click(); await wait(300);
// Fix a line, take a line off, and Add.
// The reader can misread a letter ("lb" as "1b"); fixing a line by hand is part of the check step.
await dialog.getByLabel('Line 2', { exact: true }).fill('2 lb chicken thighs');
await dialog.getByLabel('Remove line 4', { exact: true }).click(); await wait(300);
check('removing a line leaves three, and the button counts them', (await lineTexts()).length === 3 && /Add 3 to Groceries/.test(await dialog.innerText()), await dialog.innerText());
await dialog.getByLabel('Line 3', { exact: true }).fill('a dozen eggs'); await wait(200);
await dialog.getByLabel('Add line 1', { exact: true }).uncheck(); await wait(200);
check('unchecking a line leaves it out of the count', /Add 2 to Groceries/.test(await dialog.innerText()), await dialog.innerText());
await dialog.getByLabel('Add line 1', { exact: true }).check(); await wait(200);
await dialog.locator('[data-scan-add]').click(); await wait(1800);
const onList = await send('GET', '/api/kitchen/grocery');
note(`on the grocery list after Add: ${onList.map((g) => [g.quantity, g.unit, g.label].filter((x) => x !== null).join(' ')).join(' | ')}`);
check('Add put three things on the grocery list, and not the line taken off', onList.length === 3 && onList.some((g) => /chicken/i.test(g.label)) && !onList.some((g) => /beans/i.test(g.label)), JSON.stringify(onList));
check('the amount "2 lb" came through the normal add', onList.some((g) => /chicken/i.test(g.label) && g.quantity === 2 && g.unit === 'lb'), JSON.stringify(onList));
check('the box closes and the page says what was added', await dialog.count() === 0 && /Added 3 to Groceries/.test(await text('main')), await text('main'));
check('nothing went onto Jottings from the grocery note', (await send('GET', '/api/jottings')).length === 0);

// ---- to-do: Jottings ----
await page.goto(base + '/jottings'); await wait(1200);
await scanNote(); await wait(600);
await dialog.getByLabel('Choose or take a photo of a note').setInputFiles({ name: 'note.jpg', mimeType: 'image/jpeg', buffer: await picture(['call the vet', 'fix the porch light', 'return library books']) });
for (let i = 0; i < 40 && await page.locator('[data-scan-review]').count() === 0 && !/sharper photo|couldn't be read|No lines/.test(await dialog.innerText()); i += 1) await wait(2000);
let todoRead = await page.locator('[data-scan-review="todo"]').count() === 1 && (await lineTexts()).length === 3;
if (!todoRead) {
  note('the second picture was not read well enough here; the words are typed in instead');
  if (await page.locator('[data-scan-review]').count() > 0) await dialog.getByRole('button', { name: 'Back' }).click();
  await dialog.getByLabel('Or type or paste the note').fill('- call the vet\n- fix the porch light\n- return library books');
  await dialog.getByRole('button', { name: 'Look it over' }).click(); await wait(1200);
}
check('the review step guesses To-do for chores, with three lines', await page.locator('[data-scan-review="todo"]').count() === 1 && await page.locator('[data-scan-line]').count() === 3, await dialog.innerText());
check('To-do is the chosen list, and it says Only visible to you', (await dialog.locator('[data-scan-list=todo]').getAttribute('aria-pressed')) === 'true' && /Only visible to you/.test(await dialog.innerText()));
check('the to-do review fits: controls 44px tall and inside the box', (await trouble()).length === 0 && !(await sideways()), JSON.stringify(await trouble()));
await shoot('todo');
await dialog.locator('[data-scan-add]').click(); await wait(1800);
const jots = await send('GET', '/api/jottings');
check('Add put the three lines on Jottings', jots.length === 3 && ['call the vet', 'fix the porch light', 'return library books'].every((t) => jots.some((j) => new RegExp(t, 'i').test(j.text))), JSON.stringify(jots));
check('Jottings shows them and says what was added', /Added 3 to your to-do list/.test(await text('main')) && /fix the porch light/i.test(await text('main')), await text('main'));
check('the grocery list is unchanged by the to-do note', (await send('GET', '/api/kitchen/grocery')).length === 3);
// A shopping note scanned on the to-do page is guessed as groceries and can be switched.
await scanNote(); await wait(500);
await dialog.getByLabel('Or type or paste the note').fill('bread, butter, 3 cans tomatoes');
await dialog.getByRole('button', { name: 'Look it over' }).click(); await wait(1000);
check('a shopping note on the to-do page is guessed as Groceries', await page.locator('[data-scan-review="groceries"]').count() === 1);
await dialog.getByRole('button', { name: 'Close' }).click().catch(() => {}); await wait(300);

// ---- after the trial, in the app keeping things on the phone: the free reader can't read the note ----
await page.addInitScript(() => { window.lifeisApp = { place: { kind: 'device' } }; });
await page.route('**/api/access', (route) => route.fulfill({ json: { state: 'ended', days_left: 0, trial_days: 14, price: '$14.99' } }));
await page.goto(base + '/groceries'); await wait(1500);
await scanNote(); await wait(800);
check('after the trial there is no AI button, and no nagging before a photo is tried', await dialog.locator('[data-scan-ai]').count() === 0 && await dialog.locator('[data-scan-unlock]').count() === 0, await dialog.innerText());
await dialog.getByLabel('Choose or take a photo of a note').setInputFiles({ name: 'blank.jpg', mimeType: 'image/jpeg', buffer: await picture([], true) });
for (let i = 0; i < 40 && await dialog.locator('[data-scan-unlock]').count() === 0; i += 1) await wait(2000);
const after = await dialog.innerText();
check('the free reader found nothing, so one plain line says better reading comes with the unlock, and typing works', /Better reading of handwriting comes with the unlock\. Typing always works\./.test(after), after);
check('the after-trial screen still offers typing', await dialog.getByLabel('Or type or paste the note').count() === 1);
check('the after-trial screen fits', (await trouble()).length === 0 && !(await sideways()), JSON.stringify(await trouble()));
await shoot('after-trial');

check('no request failed on the way', bad.length === 0, bad.join(' | '));
await browser.close();

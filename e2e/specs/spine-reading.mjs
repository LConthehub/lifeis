// Media shelf part 2: read the spines on a shelf photo (a stand-in model answers with about 60 spines in 3 columns, some showing only an
// artist). The review is grouped (Check these, Matched, New), "New ones are" fills every new row at once, a title is typed for one
// artist-only row, then Save and the shelf is in the order read. Also: with no model set up the button says how, and only the photo goes.
import { createServer } from 'node:http';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8135';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

// A stand-in model, speaking the OpenAI-style language. It keeps what it is sent and "reads" 61 spines in 3 columns of 20 (two of them lying flat, one listed in the middle).
const received = [];
const read = [];
for (let n = 1; n <= 60; n += 1) {
  const column = Math.ceil(n / 20);
  const num = String(n).padStart(2, '0');
  if (n === 1) read.push({ title: 'Quiet Harbour', creator: 'Dana Fox', column });
  else if (n === 2) read.push({ title: 'Maps of Nowhere', format: 'Paperback', column });
  else if (n === 3) read.push({ title: 'Garden Atlsa', column });
  else if (n === 10) read.push({ title: 'Lying Case A', lying: true, column });
  else if (n === 25) read.push({ creator: 'The Example Band', format: 'Cassette', type: 'music', column });
  else if (n === 30) read.push({ creator: 'Pair Duo', format: 'Cassette', type: 'music', column });
  else if (n === 35) read.push({ creator: 'Solo Nobody', format: 'Cassette', type: 'music', column });
  else read.push({ title: `Tape Title ${num}`, column });
}
read.push({ title: 'Lying Case B', format: 'Blu-ray', type: 'film', lying: true });
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/v1/chat/completions') {
      received.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify(read) } }] }));
      return;
    }
    res.writeHead(404).end();
  });
});
await new Promise((resolve) => model.listen(4194, '127.0.0.1', resolve));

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
const small = (loc) => loc.evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5 && !e.classList.contains('sr-only')).map((e) => (e.getAttribute('aria-label') || e.innerText || e.tagName).slice(0, 30)));
const titlesIn = async (section) => (await page.locator(`[data-spot="${section}"] [data-copy] a > span:first-child`).allInnerTexts()).map((t) => t.trim());
// One real, tiny picture (a single pixel) as the "photo".
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const places = await api('POST', '/api/things/places', { name: 'Study' });
const room = places.find((p) => p.name === 'Study').id;
const all = await api('POST', '/api/things/places', { name: 'Spine shelf', parent_id: room });
const tall = all.find((p) => p.name === 'Spine shelf').id;
await api('POST', '/api/media', { type: 'book', title: 'Maps of Nowhere', copy: { format: 'Paperback', place_id: tall } });
await api('POST', '/api/media', { type: 'book', title: 'Quiet Harbor', copy: { format: 'Paperback', place_id: tall } });
await api('POST', '/api/media', { type: 'book', title: 'Garden Atlas', copy: { format: 'Hardcover', place_id: tall } });
await api('POST', '/api/media', { type: 'book', title: 'Not In Photo', copy: { format: 'Paperback', place_id: tall } });
await api('POST', '/api/media', { type: 'music', title: 'Moon Salt', creator: 'The Example Band', copy: { format: 'Cassette' } });
await api('POST', '/api/media', { type: 'music', title: 'Duo One', creator: 'Pair Duo', copy: { format: 'Cassette' } });
await api('POST', '/api/media', { type: 'music', title: 'Duo Two', creator: 'Pair Duo', copy: { format: 'Cassette' } });

const openReader = async () => {
  await page.goto(`${base}/media`); await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Shelves', exact: true }).click(); await page.waitForTimeout(800);
  await page.locator('[data-spot="Study › Spine shelf"]').getByRole('button', { name: 'Read the spines' }).click(); await page.waitForTimeout(600);
};

// No model yet: one short line says how to set one up.
await openReader();
const dialog = page.getByRole('dialog');
check('with no model, the dialog says how to set one up in Settings', /turn on the assistant in Settings/.test(await dialog.innerText()) && await dialog.locator('[data-spine-photo]').count() === 0);
check('the on-device reader is offered, and says the photo stays', /The photo stays on this device/.test(await dialog.innerText()));
await page.screenshot({ path: `${shots}/spine-reading-nomodel-375.png`, fullPage: true });
await page.keyboard.press('Escape'); await page.waitForTimeout(300);

// Set up the stand-in model.
await api('PUT', '/api/assistant', { enabled: true, url: 'http://127.0.0.1:4194/v1', model: 'stand-in' });
await openReader();
const said = (await dialog.locator('[data-spine-sends]').innerText()).replace(/\s+/g, ' ');
check('before anything is sent it says what goes, to whom, and that nothing is saved yet', /photo alone goes to stand-in at 127\.0\.0\.1/.test(said) && /None of your records/.test(said) && /Nothing is saved until you tap Save/.test(said), said);
check('the reader fits 375px with 44px controls', (await fits()) && (await small(dialog.locator('button, select, input:not(.sr-only), label'))).length === 0, (await small(dialog.locator('button, select, label'))).join(','));
await page.screenshot({ path: `${shots}/spine-reading-before-375.png`, fullPage: true });

await dialog.locator('[data-spine-photo]').setInputFiles({ name: 'shelf.png', mimeType: 'image/png', buffer: PIXEL });
await dialog.locator('[data-spine-bulk]').waitFor({ timeout: 15000 });
const row = (n) => dialog.locator(`[data-spine="${n}"]`);
const pick = (n) => row(n).locator('select').first().inputValue();
const labelOf = (n) => row(n).locator('select').first().evaluate((s) => s.selectedOptions[0].textContent);
const group = (name) => dialog.locator(`[data-spine-group="${name}"]`);
check('only the photo went to the model, none of the records', received.length === 1 && /image_url/.test(received[0]) && !/Quiet Harbor|Moon Salt|Duo One|Not In Photo|Garden Atlas/.test(received[0]));
check('the prompt asks for columns top to bottom, and Cassette', /top to bottom down the leftmost column/.test(received[0]) && /Cassette/.test(received[0]));
const intro = (await dialog.innerText()).replace(/\s+/g, ' ');
check('says 61 spines in 3 columns, in the order read', /61 spines, in the order read, in 3 columns/.test(intro), intro.slice(0, 160));
check('Check these has the weak match, the two-copies artist and the artist with no copy', /Check these \(3\)/.test(await group('check').innerText()) && await group('check').locator('[data-spine]').count() === 3);
check('Matched is folded, with the typo match and the lone artist match', /Matched \(3\)/.test(await group('matched').innerText()) && await group('matched').locator('[data-spine]').count() === 0);
check('New has the other 53', /New \(53\)/.test(await group('new').innerText()) && await group('new').locator('[data-spine]').count() === 53);
check('Lying flat has the two lying ones, after the groups', /Lying flat \(2\)/.test(await group('lying').innerText()) && await group('lying').locator('[data-spine]').count() === 2);
check('Check these comes first, and the column breaks show', (await dialog.locator('[data-spine-group]').evaluateAll((els) => els.map((e) => e.dataset.spineGroup))).join() === 'check,matched,new,lying' && await group('new').locator('[data-spine-column]').count() === 3);
check('"New ones are" is at the top of the groups', await dialog.locator('[data-spine-bulk]').evaluate((b) => b.compareDocumentPosition(document.querySelector('[data-spine-group=check]')) & Node.DOCUMENT_POSITION_FOLLOWING) > 0);
check('the review fits 375px with 44px controls', (await fits()) && (await small(dialog.locator('button, select, input:not(.sr-only), label'))).length === 0, (await small(dialog.locator('button, select, input:not(.sr-only), label'))).join(','));

// Open Matched: the typo matched Quiet Harbor, the lone artist matched Moon Salt.
await group('matched').locator('[data-spine-matched-toggle]').click();
check('Matched opens on tap with its three rows', await group('matched').locator('[data-spine]').count() === 3 && /Matches Quiet Harbor/.test(await row(0).innerText()) && /Matches Moon Salt/.test(await row(24).innerText()), (await row(24).innerText()).replace(/\s+/g, ' '));
await group('matched').locator('[data-spine-matched-toggle]').click();

// Bulk: every new one is Music, Cassette.
const bulk = dialog.locator('[data-spine-bulk]');
check('new ones start as the guess (a book)', /New: Book, Paperback/.test(await row(10).innerText()));
await bulk.locator('select').selectOption('music');
await bulk.locator('input').fill('Cassette');
check('"New ones are: Music, Cassette" fills every new row', /New: Music, Cassette/.test(await row(10).innerText()) && /New: Music, Cassette/.test(await row(58).innerText()));
await page.screenshot({ path: `${shots}/spine-reading-review-375.png`, fullPage: false });

// Rows to check start with nothing chosen: Save says which ones still need a choice.
check('rows to check start with nothing chosen', (await pick(2)) === '' && (await pick(29)) === '' && (await pick(34)) === '');
await dialog.locator('[data-spine-save]').click(); await page.waitForTimeout(400);
const warn = await dialog.getByRole('alert').innerText();
check('Save says which rows still need a choice', /Choose what spine 3, 30, 35 is, or choose Leave out/.test(warn), warn);
check('nothing was saved', (await titlesIn('Study › Spine shelf')).join(',') === 'Garden Atlas,Maps of Nowhere,Not In Photo,Quiet Harbor');
await page.screenshot({ path: `${shots}/spine-reading-needs-title-375.png`, fullPage: false });
// The weak match is right after all; one artist-only spine is left out, the other is added with a typed title.
const atlas = await row(2).locator('select').first().evaluate((s) => [...s.options].find((o) => /^Garden Atlas.*Study › Spine shelf/.test(o.textContent))?.value);
await row(2).locator('select').first().selectOption(atlas);
await row(29).locator('select').first().selectOption('skip');
await row(34).locator('select').first().selectOption('new');
await dialog.locator('[data-spine-save]').click(); await page.waitForTimeout(400);
check('an artist-only row added as new still asks for a title', /Add a title to spine 35/.test(await dialog.getByRole('alert').innerText()));
await row(34).locator('[data-spine-title]').fill('Typed Title');
await dialog.locator('[data-spine-save]').click(); await page.waitForTimeout(2000);
check('the dialog closes after Save', await dialog.count() === 0);
const expected = [];
for (let n = 1; n <= 60; n += 1) {
  if (n === 30 || n === 10) continue;
  expected.push(n === 1 ? 'Quiet Harbor' : n === 2 ? 'Maps of Nowhere' : n === 3 ? 'Garden Atlas' : n === 25 ? 'Moon Salt' : n === 35 ? 'Typed Title' : `Tape Title ${String(n).padStart(2, '0')}`);
}
expected.push('Lying Case A', 'Lying Case B', 'Not In Photo');
const got = await titlesIn('Study › Spine shelf');
check('the shelf is in the order read (columns top to bottom), the one not in the photo after', got.join('|') === expected.join('|'), `${got.length} on the shelf; extra ${got.filter((g) => !expected.includes(g)).join(',')}; missing ${expected.filter((e) => !got.includes(e)).join(',')}; first diff at ${got.findIndex((g, i) => g !== expected[i])}: ${got[got.findIndex((g, i) => g !== expected[i])]}`);
const items = (await api('GET', '/api/media/shelves')).items;
check('the new ones are Music, Cassette; the typed one has its artist', items.find((i) => i.title === 'Tape Title 11')?.format === 'Cassette' && items.find((i) => i.title === 'Tape Title 11')?.type === 'music' && items.find((i) => i.title === 'Typed Title')?.creator === 'Solo Nobody');
check('the left-out one was not added', !items.some((i) => i.creator === 'Pair Duo' && i.place_id === tall));
await page.reload(); await page.waitForTimeout(1000);
if (!(await page.getByLabel('Find on the shelves').isVisible().catch(() => false))) { await page.getByRole('button', { name: 'Shelves', exact: true }).click(); await page.waitForTimeout(800); }
check('the order is kept', (await titlesIn('Study › Spine shelf')).join('|') === expected.join('|'));
await page.screenshot({ path: `${shots}/spine-reading-saved-375.png`, fullPage: false });
// Add a whole shelf: always on the Collection page, with a new spot named on the way, before anything is on it.
await page.goto(`${base}/media`); await page.waitForTimeout(1200);
const whole = page.getByRole('button', { name: 'Add a whole shelf' });
check('Collection has Add a whole shelf, at least 44px', await whole.isVisible() && (await whole.boundingBox()).height >= 43.5);
await page.screenshot({ path: `${shots}/whole-shelf-button-375.png` });
await whole.click(); await page.waitForTimeout(600);
await page.getByRole('combobox', { name: 'Where' }).fill('Den'); await page.waitForTimeout(300);
await page.getByRole('option', { name: /Add a new spot called/ }).click(); await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/whole-shelf-where-375.png` });
await page.getByRole('button', { name: 'Next: the photo' }).click(); await page.waitForTimeout(800);
check('it goes on to the photo for that shelf', await page.getByRole('dialog', { name: 'Read the spines on Den' }).isVisible());
await page.screenshot({ path: `${shots}/whole-shelf-photo-375.png` });
await browser.close();
model.close();

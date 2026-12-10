// Media shelf part 2: read the spines on a shelf photo (a stand-in model answers), check each one, fix one match, add one new title,
// save, and see the shelf in the photo's order. Also: with no model set up the button says how, and only the photo goes to the model.
import { createServer } from 'node:http';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8135';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

// A stand-in model, speaking the OpenAI-style language. It keeps what it is sent and "reads" four spines.
const received = [];
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/v1/chat/completions') {
      received.push(body);
      const spines = [{ title: 'Quiet Harbour', creator: 'Dana Fox' }, { title: 'Maps of Nowhere', format: 'Paperback' }, { title: 'Cedar Hollow', format: 'Hardcover' }, { title: 'Garden Atlsa' }];
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify(spines) } }] }));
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
await api('POST', '/api/media', { type: 'book', title: 'Twin Rivers', copy: { format: 'Paperback' } });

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
await dialog.locator('[data-spine-rows]').waitFor({ timeout: 15000 });
const row = (n) => dialog.locator(`[data-spine="${n}"]`);
const pick = (n) => row(n).locator('select').first().inputValue();
const labelOf = (n) => row(n).locator('select').first().evaluate((s) => s.selectedOptions[0].textContent);
check('only the photo went to the model, none of the records', received.length === 1 && /image_url/.test(received[0]) && !/Quiet Harbor|Twin Rivers|Garden Atlas/.test(received[0]));
check('four spines, left to right', (await dialog.locator('[data-spine]').count()) === 4 && /1\. Quiet Harbour/.test(await row(0).innerText()) && /4\. Garden Atlsa/.test(await row(3).innerText()));
check('typos are matched to the copies in the collection', /^Quiet Harbor/.test(await labelOf(0)) && /^Maps of Nowhere/.test(await labelOf(1)) && /^Garden Atlas/.test(await labelOf(3)), `${await labelOf(0)} | ${await labelOf(1)} | ${await labelOf(3)}`);
check('a spine that matches nothing is offered as new with a type and format guess', (await pick(2)) === 'new' && await row(2).locator('input').inputValue() === 'Hardcover');
check('nothing is saved yet', (await titlesIn('Study › Spine shelf')).join(',') === 'Garden Atlas,Maps of Nowhere,Quiet Harbor');
check('the review fits 375px', await fits());
await page.screenshot({ path: `${shots}/spine-reading-review-375.png`, fullPage: true });

// Fix the last one by hand: it is Twin Rivers, not Garden Atlas. Then add the new one with its guesses as they are.
await row(3).locator('select').first().selectOption({ label: 'Twin Rivers (Paperback) · no spot' });
check('a match can be changed', /^Twin Rivers/.test(await labelOf(3)));
await dialog.locator('[data-spine-save]').click(); await page.waitForTimeout(1200);
check('the dialog closes after Save', await dialog.count() === 0);
check('the shelf is in the photo order, with the new title and the moved one; the one not in the photo stays after',
  (await titlesIn('Study › Spine shelf')).join(',') === 'Quiet Harbor,Maps of Nowhere,Cedar Hollow,Twin Rivers,Garden Atlas', (await titlesIn('Study › Spine shelf')).join(','));
check('no title is left without a spot', await page.locator('[data-spot="No spot yet"]').count() === 0);
await page.reload(); await page.waitForTimeout(1000);
if (!(await page.getByLabel('Find on the shelves').isVisible().catch(() => false))) { await page.getByRole('button', { name: 'Shelves', exact: true }).click(); await page.waitForTimeout(800); }
check('the order is kept', (await titlesIn('Study › Spine shelf')).join(',') === 'Quiet Harbor,Maps of Nowhere,Cedar Hollow,Twin Rivers,Garden Atlas');
await page.screenshot({ path: `${shots}/spine-reading-saved-375.png`, fullPage: true });
await browser.close();
model.close();

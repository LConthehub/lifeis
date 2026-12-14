// The Ask box's photo: a camera button inside the field, then "What is this a photo of?" (Receipt, Recipe, Note or list,
// Price sign or item, Cancel). Nothing is read or sent before a choice. A receipt, recipe or note goes, in memory only, to
// the page that already reads those, on this device; a price sign or item goes to the stand-in model as it always did.
// Run at 375 and 1180 wide, on Home and in the chat panel. Pictures go to the shots folder as ask-photo-<what>-<width>.png.
// The pictures are words drawn on a canvas (not art). If the reader here cannot make them out, the walk-through says so and
// still checks that the right page opened with the photo being read.
import { browserChoice } from '../browser.mjs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 600) : ''}`); };
const note = (text) => results.push(`NOTE ${text}`);
process.on('exit', () => { try { writeFileSync(`${shots}/ask-photo-results.txt`, results.join(String.fromCharCode(10))); } catch { /* the lines below are enough */ } console.log(results.join(String.fromCharCode(10))); });

// A stand-in model, in the OpenAI-style language Ollama speaks. A photo of a sign gets JSON, a handwritten card gets its words.
const received = [];
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/v1/chat/completions') {
      const sent = JSON.parse(body);
      received.push(sent);
      const first = sent.messages[0].content;
      const words = Array.isArray(first) ? first[0].text : '';
      const content = /price sign|store/.test(words) && /JSON/.test(words) ? JSON.stringify({ name: 'Paper towels, 12 rolls', price: '$21.99', store: 'Costco' }) : "Nana's biscuits\n2 cups flour\n1 stick butter\nBake until golden.";
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
      return;
    }
    res.writeHead(404).end();
  });
});
await new Promise((resolve) => model.listen(4195, '127.0.0.1', resolve));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const bad = [];

for (const width of [375, 1180]) {
  const page = await (await browser.newContext({ viewport: { width, height: width < 500 ? 900 : 800 } })).newPage();
  const asked = [];                                   // every request that would read or send a photo
  page.on('request', (r) => { const u = new URL(r.url()); if (/\/api\/(assistant\/read-|shopping\/receipt|kitchen\/recipes\/read|kitchen\/grocery\/note\/read)/.test(u.pathname)) asked.push(u.pathname); });
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${width}: ${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
  page.on('pageerror', (e) => bad.push(`${width}: page error: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  const wait = (ms = 700) => page.waitForTimeout(ms);
  const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.json().catch(() => null); }, [method, address, body]);
  const shoot = (name) => page.screenshot({ path: `${shots}/ask-photo-${name}-${width}.png`, fullPage: true });
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const picture = async (lines) => ({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await page.evaluate((words) => {
    const canvas = document.createElement('canvas'); canvas.width = 1100; canvas.height = 80 + words.length * 70;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111'; ctx.font = '44px "Courier New", monospace';
    words.forEach((l, i) => ctx.fillText(l, 40, 70 + i * 70));
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, lines), 'base64') });
  const RECEIPT = ['CORNER MARKET', 'MILK 1 GAL               3.49', 'EGGS 12CT                2.99', 'SUBTOTAL                 6.48', 'TOTAL                    6.48'];
  const RECIPE = ['Lemon Pancakes', 'Ingredients', '1 cup flour', '1 egg', '1 cup milk', 'Method', 'Mix and fry.'];
  const NOTE = ['milk', 'eggs', 'call the vet'];
  // The camera button of whichever Ask box is on screen.
  const box = (inside) => (inside ?? page).locator('[data-ask]').first();
  const give = async (inside, lines) => { await box(inside).locator('[data-chat-photo] input[type=file]').setInputFiles(await picture(lines)); await wait(400); };
  const pickKind = async (inside, kind) => { await box(inside).locator(`[data-photo-is="${kind}"]`).click(); await wait(1200); };
  const settle = async (done) => { for (let i = 0; i < 40; i += 1) { if (await done()) return true; await wait(2000); } return false; };

  await page.goto(base + '/'); await wait();
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
  if (width === 375) await send('PUT', '/api/assistant', { enabled: true, url: 'http://127.0.0.1:4195/v1', model: 'stand-in', areas: ['kitchen'] });

  // ---- Home: the camera button inside the field ----
  await page.goto(base + '/'); await wait(1500);
  const home = box();
  check(`${width}: Home has the Ask box with a camera button in the field, and no Photo row`, await home.locator('[data-chat-photo]').count() === 1 && !(await home.getByText(/^\s*Photo\s*$/).count()), await home.innerText());
  const camera = home.locator('[data-chat-photo]');
  const cb = await camera.boundingBox();
  const field = await home.getByLabel('Ask about your household').boundingBox();
  const ask = await home.getByRole('button', { name: 'Ask', exact: true }).boundingBox();
  check(`${width}: the camera button is 44px or more, inside the field at its right end, before Ask`, cb.width >= 43.5 && cb.height >= 43.5 && cb.x >= field.x && cb.x + cb.width <= field.x + field.width + 0.5 && cb.x + cb.width > field.x + field.width - 12 && ask.x >= field.x + field.width, JSON.stringify({ cb, field, ask }));
  check(`${width}: it has a clear name`, await camera.locator('input').getAttribute('aria-label') === 'Take or choose a photo');
  check(`${width}: it can take a picture already on the device (no forced camera)`, await camera.locator('input').getAttribute('capture') === null && await camera.locator('input').getAttribute('accept') === 'image/*');
  check(`${width}: typed words stop before the button`, await home.getByLabel('Ask about your household').evaluate((el) => parseFloat(getComputedStyle(el).paddingRight) >= 44));
  await home.getByLabel('Ask about your household').fill('What could I make with the eggs and the milk and the rest of the butter tonight');
  await home.getByLabel('Ask about your household').press('Tab'); await wait(200);
  check(`${width}: the camera button takes keyboard focus and shows it`, await camera.locator('input').evaluate((el) => document.activeElement === el) && await camera.evaluate((el) => getComputedStyle(el).boxShadow !== 'none'));
  check(`${width}: it fits with no sideways scroll`, !(await sideways()));
  await shoot('home-field');
  check(`${width}: the privacy note says a receipt, recipe or note is read on this device and only a sign or item goes to the AI`, /A photo of a receipt, recipe or note is read on this device\./.test(await home.innerText()) && /A price sign or item goes to the AI, and so does handwriting if you ask for that\./.test(await home.innerText()), await home.innerText());

  // ---- the choice, and Cancel ----
  await give(null, RECEIPT);
  const choice = home.locator('[data-photo-choice]');
  const names = (await choice.getByRole('button').allInnerTexts()).map((s) => s.trim());
  check(`${width}: after a photo is picked it asks what it is of, with the four choices and Cancel`, /What is this a photo of\?/.test(await choice.innerText()) && names.join('|') === 'Receipt|Recipe|Note or list|Price sign or item|Cancel', names.join('|'));
  check(`${width}: nothing was read or sent yet`, asked.length === 0 && received.length === 0, asked.join(','));
  const small = await choice.getByRole('button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
  check(`${width}: the choices are 44px tall and fit`, small.length === 0 && !(await sideways()), small.join(','));
  await shoot('choice');
  await choice.getByRole('button', { name: 'Cancel' }).click(); await wait(300);
  check(`${width}: Cancel closes it, and still nothing was read or sent`, await choice.count() === 0 && asked.length === 0 && received.length === 0);

  // ---- Price sign or item: as before ----
  await give(null, ['PAPER TOWELS 12 ROLLS', '$21.99 COSTCO']);
  await pickKind(null, 'sign');
  await settle(async () => (await home.locator('[data-answer], [data-turns]').count()) > 0);
  check(`${width}: Price sign or item goes to the model as before`, received.length === 1 && Array.isArray(received[0].messages[0].content) && asked.some((a) => a.endsWith('read-sign')), asked.join(','));
  check(`${width}: and the answer offers the Wanted list`, /Paper towels/.test(await home.innerText()) && await home.locator('[data-suggestion="wanted"]').count() === 1, await home.innerText());
  await shoot('sign');

  // ---- Recipe: the recipe photo reader opens with it being read here ----
  await give(null, RECIPE);
  await pickKind(null, 'recipe');
  check(`${width}: Recipe opens the recipe photo reader`, page.url().endsWith('/recipes') && await page.getByRole('dialog').getByText(/read off it here on this device/).count() === 1, page.url());
  const dlg = page.getByRole('dialog');
  await settle(async () => (await dlg.locator('textarea').count()) > 0 || /couldn't be read|No words could be read/.test(await dlg.innerText()));
  const readHere = await dlg.locator('textarea').count() > 0;
  note(`${width}: the reader ${readHere ? 'made out the recipe words' : 'could not make out the recipe picture here'}`);
  check(`${width}: it was read on the device, not sent to the model`, received.length === 1, String(received.length));
  check(`${width}: the photo is not in the address or in storage`, !/photo|base64|blob/i.test(page.url()) && await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).length < 2000 && !/data:image|base64/.test(JSON.stringify(Object.entries(localStorage).concat(Object.entries(sessionStorage))))));
  check(`${width}: "It's handwritten" can use the same photo`, await dlg.locator('[data-handwritten-same]').count() === 1, await dlg.innerText());
  await shoot('recipe');
  await dlg.locator('[data-handwritten-same]').click();
  await settle(async () => received.length === 2);
  check(`${width}: using the same photo for handwriting sent it to the model, only because that was chosen`, received.length === 2 && Array.isArray(received[1].messages[0].content), String(received.length));
  await wait(800);
  await shoot('recipe-handwritten');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- Note or list: Scan a note opens with it being read ----
  await page.goto(base + '/'); await wait(1200);
  await give(null, NOTE);
  await pickKind(null, 'note');
  check(`${width}: Note or list opens Scan a note on Groceries`, page.url().endsWith('/groceries') && await dlg.getByText(/here on this device/).count() >= 1, page.url());
  await settle(async () => (await dlg.locator('[data-scan-review]').count()) > 0 || /No lines could be found|No words could be read|couldn't be read/.test(await dlg.innerText()));
  const noteOk = await dlg.locator('[data-scan-review]').count() > 0;
  note(`${width}: the reader ${noteOk ? 'made out the note' : 'could not make out the note picture here'}`);
  check(`${width}: the note was read on this device (no request to the model)`, received.length === 2);
  await shoot('note');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- Receipt, with nothing checked off ----
  await page.goto(base + '/'); await wait(1200);
  await give(null, RECEIPT);
  await pickKind(null, 'receipt');
  check(`${width}: Receipt opens the receipt reader on Groceries`, page.url().endsWith('/groceries') && await dlg.locator('[data-trip-modal]').count() === 1, page.url());
  await settle(async () => (await dlg.locator('[data-receipt-check]').count()) > 0 || /sharper photo|couldn't be read|No words could be read/.test(await dlg.innerText()));
  const receiptOk = await dlg.locator('[data-receipt-check]').count() > 0;
  note(`${width}: the reader ${receiptOk ? 'made out the receipt' : 'could not make out the receipt picture here'}`);
  const said = (await dlg.innerText()).replace(/\s+/g, ' ');
  check(`${width}: with nothing checked off it says so and still lets the total be written down`, /Nothing from the list is in the buggy/.test(said) && await dlg.locator('[data-trip-total]').count() === 1 && await dlg.getByLabel(/Which store/).count() === 1, said);
  if (receiptOk) {
    await dlg.locator('[data-receipt-use]').click(); await wait(600);
    const after = (await dlg.innerText()).replace(/\s+/g, ' ');
    check(`${width}: "Use these" with nothing on the list ends in a plain line, not an error`, /Prices updated for 0 items|Lines not on the list were left out/.test(after) && !(await dlg.locator('[role=alert]').count()), after);
  }
  check(`${width}: the receipt was read on this device (no request to the model)`, received.length === 2);
  await shoot('receipt');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- the chat panel on another page ----
  await page.goto(base + '/money'); await wait(1500);
  await page.getByRole('button', { name: 'Ask Life Is' }).click(); await wait(700);
  const panel = page.getByRole('dialog', { name: 'Ask Life Is' });
  const pbox = panel.locator('[data-ask="panel"]');
  const pcam = await pbox.locator('[data-chat-photo]').boundingBox();
  const pfield = await pbox.getByLabel('Ask about your household').boundingBox();
  check(`${width}: in the chat panel the camera button is inside the field, 44px or more`, pcam.width >= 43.5 && pcam.height >= 43.5 && pcam.x + pcam.width <= pfield.x + pfield.width + 0.5 && pcam.x >= pfield.x && !(await sideways()), JSON.stringify({ pcam, pfield }));
  await pbox.locator('[data-chat-photo] input[type=file]').setInputFiles(await picture(RECIPE)); await wait(400);
  await shoot('panel-choice');
  check(`${width}: in the panel it asks the same question and fits`, await pbox.locator('[data-photo-choice]').isVisible() && !(await sideways()));
  await pbox.locator('[data-photo-choice]').getByRole('button', { name: 'Cancel' }).click(); await wait(300);
  await pbox.locator('[data-chat-photo] input[type=file]').setInputFiles(await picture(RECIPE)); await wait(400);
  await pbox.locator('[data-photo-is="recipe"]').click(); await wait(1500);
  check(`${width}: choosing Recipe in the panel closes it and opens the reader`, page.url().endsWith('/recipes') && await panel.count() === 0 && await page.getByRole('dialog').getByText(/read off it here on this device/).count() === 1, page.url());
  await page.keyboard.press('Escape'); await wait(300);
  // On the page the reader lives on: the panel gives the photo to the page that is already open.
  await page.goto(base + '/groceries'); await wait(1500);
  await page.getByRole('button', { name: 'Ask Life Is' }).click(); await wait(700);
  await panel.locator('[data-ask="panel"] [data-chat-photo] input[type=file]').setInputFiles(await picture(NOTE)); await wait(400);
  await panel.locator('[data-photo-is="note"]').click(); await wait(1500);
  check(`${width}: on Groceries itself, choosing Note in the panel opens Scan a note at once`, await panel.count() === 0 && await page.getByRole('dialog').getByText(/here on this device/).count() >= 1);
  await page.keyboard.press('Escape'); await wait(300);

  // ---- back on Groceries with no photo: as before ----
  await page.goto(base + '/groceries'); await wait(1200);
  check(`${width}: Groceries opened by itself shows no reader`, await page.getByRole('dialog').count() === 0);
  await page.goto(base + '/recipes'); await wait(1200);
  check(`${width}: Recipes opened by itself shows no import window`, await page.getByRole('dialog').count() === 0);
  await page.context().close();
}

check('no request failed on the way', bad.length === 0, bad.join(' | '));
model.close();
await browser.close();

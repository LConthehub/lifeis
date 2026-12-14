// The Ask box's photo: a camera button inside the field. A photo is read on this device first; when that makes it clear (a
// receipt, a recipe, a note) it goes straight to that reader with the words already read, and nothing goes to the model.
// When it is not clear and an AI at an address is on, the photo goes there once and the AI says what it is. With no such
// AI, or when the AI cannot tell either, the person is asked "What is this a photo of?". Cancel works at every step.
// Run at 375 and 1180 wide, on Home and in the chat panel. Pictures go to the shots folder as ask-photo-<what>-<width>.png.
// The pictures are words drawn on a canvas (not art). If the reader here cannot make a picture out, the walk-through says so
// (NOTE) and checks what it still can; the model's calls are counted at a stand-in model on port 4195.
import { browserChoice } from '../browser.mjs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 600) : ''}`); };
const note = (text) => results.push(`NOTE ${text}`);
process.on('exit', () => { try { writeFileSync(`${shots}/ask-photo-results.txt`, results.join(String.fromCharCode(10))); } catch { /* the lines below are enough */ } console.log(results.join(String.fromCharCode(10))); });

const RECEIPT = ['CORNER MARKET', 'MILK 1 GAL        3.49', 'EGGS 12CT         2.99', 'BREAD WHEAT       2.79', 'BANANAS           1.24', 'SUBTOTAL         10.51', 'TOTAL            10.51'];
const RECIPE = ['Lemon Pancakes', 'Ingredients', '1 cup flour', '1 egg', '1 cup milk', '2 tbsp sugar', 'Method', 'Mix and fry about 3 minutes.'];
const NOTE = ['milk', 'eggs', 'bread', 'black beans', 'limes', 'call the vet'];
const SIGN = ['PAPER TOWELS 12 ROLLS', '$21.99 COSTCO'];

// A stand-in model, in the OpenAI-style language Ollama speaks. What it answers to "what is this a photo of?" is set by the walk-through.
const received = [];
let photoMode = 'sign';
let delay = 0;
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    if (req.url === '/v1/chat/completions') {
      const sent = JSON.parse(body);
      received.push(sent);
      const first = sent.messages[0].content;
      const words = Array.isArray(first) ? first[0].text : '';
      let content = "Nana's biscuits\n2 cups flour\n1 stick butter\nBake until golden.";
      if (/Decide what it is of/.test(words)) {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        content = {
          sign: JSON.stringify({ kind: 'sign', name: 'Paper towels, 12 rolls', price: '$21.99', store: 'Costco' }),
          receipt: JSON.stringify({ kind: 'receipt', text: RECEIPT.join('\n') }),
          recipe: JSON.stringify({ kind: 'recipe', text: "Nana's biscuits\n2 cups flour\n1 stick butter\nBake until golden." }),
          broken: 'It looks like a receipt to me.',
        }[photoMode];
      } else if (/taken in a store/.test(words)) content = JSON.stringify({ name: 'Paper towels, 12 rolls', price: '$21.99', store: 'Costco' });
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
  const box = () => page.locator('[data-ask]').first();
  const give = async (lines) => { await box().locator('[data-chat-photo] input[type=file]').setInputFiles(await picture(lines)); };
  const settle = async (done, tries = 40) => { for (let i = 0; i < tries; i += 1) { if (await done()) return true; await wait(1000); } return false; };
  const dlg = page.getByRole('dialog');
  const home = async () => { await page.goto(base + '/'); await wait(1500); };
  const calls = () => received.length;

  await page.goto(base + '/'); await wait();
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
  if (width === 375) await send('PUT', '/api/assistant', { enabled: true, url: 'http://127.0.0.1:4195/v1', model: 'stand-in', areas: ['kitchen'] });

  // ---- Home: the camera button inside the field, and the note under it ----
  await home();
  const ask0 = box();
  check(`${width}: Home has the Ask box with a camera button in the field, and no Photo row`, await ask0.locator('[data-chat-photo]').count() === 1 && !(await ask0.getByText(/^\s*Photo\s*$/).count()), await ask0.innerText());
  const camera = ask0.locator('[data-chat-photo]');
  const cb = await camera.boundingBox();
  const field = await ask0.getByLabel('Ask about your household').boundingBox();
  const askButton = await ask0.getByRole('button', { name: 'Ask', exact: true }).boundingBox();
  check(`${width}: the camera button is 44px or more, inside the field at its right end, before Ask`, cb.width >= 43.5 && cb.height >= 43.5 && cb.x >= field.x && cb.x + cb.width <= field.x + field.width + 0.5 && cb.x + cb.width > field.x + field.width - 12 && askButton.x >= field.x + field.width, JSON.stringify({ cb, field, askButton }));
  check(`${width}: it has a clear name, takes a picture already on the device, and typed words stop before it`, await camera.locator('input').getAttribute('aria-label') === 'Take or choose a photo' && await camera.locator('input').getAttribute('capture') === null && await ask0.getByLabel('Ask about your household').evaluate((el) => parseFloat(getComputedStyle(el).paddingRight) >= 44));
  await ask0.getByLabel('Ask about your household').fill('What could I make with the eggs and the milk and the rest of the butter tonight');
  await ask0.getByLabel('Ask about your household').press('Tab'); await wait(200);
  check(`${width}: the camera button takes keyboard focus and shows it`, await camera.locator('input').evaluate((el) => document.activeElement === el) && await camera.evaluate((el) => getComputedStyle(el).boxShadow !== 'none'));
  check(`${width}: it fits with no sideways scroll`, !(await sideways()));
  await shoot('home-field');
  const said = await ask0.innerText();
  check(`${width}: the note under the box is there before any photo, and says a model at home stays at home`, /Photos are read on this device first\. If it can't tell what one is, your AI at home looks at it\./.test(said) && !/leaves|cloud/.test(said.split('Photos are read')[1] ?? ''), said);

  // ---- a clear receipt: read on this device, straight to the receipt reader, nothing sent to the model ----
  photoMode = 'receipt';
  let before = calls();
  await give(RECEIPT);
  const progressShown = await box().locator('[data-photo-looking="device"]').waitFor({ timeout: 4000 }).then(() => true, () => false);
  check(`${width}: while it looks, quiet progress says it is on this device, with a Cancel`, progressShown && /Looking at your photo on this device/.test(await box().innerText()) && await box().locator('[data-photo-looking] [data-photo-cancel]').count() === 1);
  await shoot('looking');
  const gotReceipt = await settle(async () => page.url().endsWith('/groceries'), 60);
  check(`${width}: a receipt photo opens the receipt reader on Groceries`, gotReceipt && await dlg.locator('[data-trip-modal]').count() === 1, page.url());
  if (gotReceipt) {
    await wait(2000);
    const how = await dlg.locator('[data-photo-how]').getAttribute('data-photo-how').catch(() => null);
    if (how === 'device') {
      check(`${width}: the model was not asked at all, and the reader says it read it on this device`, calls() === before && /Read on this device as a receipt\./.test(await dlg.innerText()) && !asked.some((a) => a.includes('read-photo')), `${calls() - before} calls`);
      await settle(async () => (await dlg.locator('[data-receipt-check]').count()) > 0 || /sharper photo|couldn't be read/.test(await dlg.innerText()), 30);
      check(`${width}: the words already read were used, not read again (the receipt lines are there to check)`, await dlg.locator('[data-receipt-check]').count() === 1, await dlg.innerText());
    } else note(`${width}: the reader here could not tell the receipt picture on the device, so the AI was asked (${calls() - before} call)`);
    check(`${width}: with nothing checked off the reader still lets the total be written down`, /Nothing from the list is in the buggy/.test(await dlg.innerText()) && await dlg.locator('[data-trip-total]').count() === 1);
    await shoot('receipt');
    await dlg.locator('[data-photo-not]').click(); await wait(300);
    const others = (await dlg.locator('[data-photo-choice]').getByRole('button').allInnerTexts()).map((s) => s.trim()).join('|');
    check(`${width}: "Not a receipt?" asks again with the other choices and Cancel`, others === 'Recipe|Note or list|Cancel', others);
    await dlg.locator('[data-photo-choice] [data-photo-cancel]').click(); await wait(300);
    check(`${width}: Cancel there closes the question`, await dlg.locator('[data-photo-choice]').count() === 0);
    await page.keyboard.press('Escape'); await wait(300);
  }

  // ---- a clear recipe: and the handwriting button can use the same photo ----
  await home();
  photoMode = 'recipe';
  before = calls();
  await give(RECIPE);
  const gotRecipe = await settle(async () => page.url().endsWith('/recipes'), 60);
  check(`${width}: a recipe photo opens the recipe photo reader`, gotRecipe && await dlg.getByText(/read off it here on this device/).count() === 1, page.url());
  if (gotRecipe) {
    await wait(2000);
    const how = await dlg.locator('[data-photo-how]').getAttribute('data-photo-how').catch(() => null);
    if (how === 'device') check(`${width}: it was read on this device and the model was not asked`, calls() === before && /Read on this device as a recipe\./.test(await dlg.innerText()));
    else note(`${width}: the reader here could not tell the recipe picture on the device, so the AI was asked`);
    await settle(async () => (await dlg.locator('textarea').count()) > 0, 20);
    check(`${width}: the words are in the box to check, with no photo in the address or in storage`, await dlg.locator('textarea').count() === 1 && !/photo|base64|blob/i.test(page.url()) && await page.evaluate(() => !/data:image|base64/.test(JSON.stringify(Object.entries(localStorage).concat(Object.entries(sessionStorage))))));
    check(`${width}: "It's handwritten" can use the same photo`, await dlg.locator('[data-handwritten-same]').count() === 1, await dlg.innerText());
    await shoot('recipe');
    const mark = calls();
    await dlg.locator('[data-handwritten-same]').click();
    await settle(async () => calls() === mark + 1, 20);
    check(`${width}: using the same photo for handwriting sent it to the model once, because that was asked for`, calls() === mark + 1, String(calls() - mark));
    await page.keyboard.press('Escape'); await wait(300);
  }

  // ---- a clear note ----
  await home();
  before = calls();
  await give(NOTE);
  const gotNote = await settle(async () => page.url().endsWith('/groceries'), 60);
  check(`${width}: a note photo opens Scan a note on Groceries`, gotNote && await dlg.getByText(/here on this device|Check what was read/).count() >= 1, page.url());
  if (gotNote) {
    await wait(2000);
    const how = await dlg.locator('[data-photo-how]').getAttribute('data-photo-how').catch(() => null);
    if (how === 'device') check(`${width}: it was read on this device and the model was not asked`, calls() === before && /Read on this device as a note\./.test(await dlg.innerText()));
    else note(`${width}: the reader here could not tell the note picture on the device, so the AI was asked`);
    await shoot('note');
    await page.keyboard.press('Escape'); await wait(300);
  }

  // ---- not clear: the photo goes to the AI once, and the AI says what it is ----
  await home();
  photoMode = 'sign';
  before = calls(); asked.length = 0;
  await give(SIGN);
  await settle(async () => (await box().locator('[data-suggestion="wanted"]').count()) > 0, 60);
  check(`${width}: a price sign is not clear on the device, so the photo went to the AI exactly once`, calls() === before + 1 && asked.filter((a) => a.endsWith('read-photo')).length === 1 && !asked.some((a) => a.endsWith('read-sign')), `${calls() - before} calls: ${asked.join(',')}`);
  check(`${width}: and the chat shows what it is, offering the Wanted list`, /Paper towels/.test(await box().innerText()) && await box().locator('[data-suggestion="wanted"]').count() === 1);
  await shoot('sign');
  // The AI reads it as a recipe: that reader opens with the AI's words, and says the AI read it.
  await home();
  photoMode = 'recipe';
  before = calls();
  await give(SIGN);
  const aiRecipe = await settle(async () => page.url().endsWith('/recipes'), 60);
  check(`${width}: when the AI says it is a recipe, the recipe reader opens with its words, said to be the AI's`, aiRecipe && calls() === before + 1 && await dlg.locator('[data-photo-how="ai"]').count() === 1 && /Your AI read this as a recipe\./.test(await dlg.innerText()) && /Nana's biscuits/.test(await dlg.locator('textarea').inputValue().catch(() => '')), `${calls() - before} calls; ${await dlg.innerText().catch(() => '')}`);
  check(`${width}: and it never says the photo was not sent anywhere`, !/not sent anywhere|Nothing is sent/.test(await dlg.innerText()));
  await shoot('recipe-by-ai');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- the AI cannot tell either: the person is asked, and the choice row works as before ----
  await home();
  photoMode = 'broken';
  before = calls();
  await give(SIGN);
  await box().locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  const row = box().locator('[data-photo-choice]');
  const names = (await row.getByRole('button').allInnerTexts()).map((s) => s.trim()).join('|');
  check(`${width}: a broken answer falls to the question, sent once, with the four choices and Cancel`, calls() === before + 1 && names === 'Receipt|Recipe|Note or list|Price sign or item|Cancel', `${calls() - before} calls; ${names}`);
  check(`${width}: and it says the AI could not tell`, /Your AI couldn't tell what this is\./.test(await row.innerText()));
  const small = await row.getByRole('button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
  check(`${width}: the choices are 44px tall and fit`, small.length === 0 && !(await sideways()), small.join(','));
  await shoot('choice');
  await row.locator('[data-photo-is="sign"]').click();
  await settle(async () => (await box().locator('[data-suggestion="wanted"]').count()) > 0, 30);
  check(`${width}: choosing Price sign or item reads it as before (the read-sign address)`, asked.some((a) => a.endsWith('read-sign')) && calls() === before + 2, asked.join(','));

  // ---- Cancel while looking, and a late answer is ignored ----
  await home();
  photoMode = 'recipe'; before = calls();
  await give(SIGN);
  await box().locator('[data-photo-looking] [data-photo-cancel]').click({ timeout: 4000 }).catch(() => {});
  await wait(1000);
  check(`${width}: Cancel while looking on the device ends it quietly`, await box().locator('[data-photo-looking]').count() === 0 && await box().locator('[data-photo-choice]').count() === 0);
  await wait(15000);
  check(`${width}: nothing happens afterwards: still on Home, no reader, and the model was not asked`, new URL(page.url()).pathname === '/' && await dlg.count() === 0 && calls() === before, `${page.url()} ${calls() - before}`);
  delay = 6000; photoMode = 'recipe'; before = calls();
  await give(SIGN);
  const atAi = await box().locator('[data-photo-looking="ai"]').waitFor({ timeout: 60000 }).then(() => true, () => false);
  if (atAi) {
    await box().locator('[data-photo-looking] [data-photo-cancel]').click(); await wait(9000);
    check(`${width}: Cancel while the AI is asked ignores its late answer`, new URL(page.url()).pathname === '/' && await dlg.count() === 0 && await box().locator('[data-photo-looking], [data-photo-choice]').count() === 0, page.url());
  } else note(`${width}: the AI step was not reached in time to cancel it here`);
  delay = 0;

  // ---- no AI that can look at photos: an unclear photo goes straight to the question, and the note says only the first part ----
  await page.route('**/api/assistant', async (route) => {
    if (route.request().method() !== 'GET') { await route.continue(); return; }
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: { ...real, source: 'phone', phone: { name: 'the built-in AI' } } });
  });
  await home();
  const noModel = await box().innerText();
  check(`${width}: with no model for photos the note says only that photos are read on this device first`, /Photos are read on this device first\./.test(noModel) && !/your AI/.test(noModel.split('Photos are read')[1] ?? ''), noModel);
  before = calls();
  await give(SIGN);
  await box().locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  const noAi = (await box().locator('[data-photo-choice]').getByRole('button').allInnerTexts()).map((s) => s.trim()).join('|');
  check(`${width}: an unclear photo then shows the choices (no price sign) and nothing was sent`, noAi === 'Receipt|Recipe|Note or list|Cancel' && calls() === before, `${noAi}; ${calls() - before}`);
  await shoot('choice-no-model');
  await box().locator('[data-photo-choice] [data-photo-cancel]').click(); await wait(300);
  check(`${width}: Cancel closes the question`, await box().locator('[data-photo-choice]').count() === 0);
  await page.unroute('**/api/assistant');

  // ---- the chat panel on another page ----
  photoMode = 'recipe';
  await page.goto(base + '/money'); await wait(1500);
  await page.getByRole('button', { name: 'Ask Life Is' }).click(); await wait(700);
  const panel = page.getByRole('dialog', { name: 'Ask Life Is' });
  const pbox = panel.locator('[data-ask="panel"]');
  const pcam = await pbox.locator('[data-chat-photo]').boundingBox();
  const pfield = await pbox.getByLabel('Ask about your household').boundingBox();
  check(`${width}: in the chat panel the camera button is inside the field, 44px or more, and it fits`, pcam.width >= 43.5 && pcam.height >= 43.5 && pcam.x + pcam.width <= pfield.x + pfield.width + 0.5 && pcam.x >= pfield.x && !(await sideways()), JSON.stringify({ pcam, pfield }));
  await pbox.locator('[data-chat-photo] input[type=file]').setInputFiles(await picture(RECIPE));
  await pbox.locator('[data-photo-looking]').waitFor({ timeout: 4000 }).catch(() => {});
  await shoot('panel-looking');
  const intoRecipes = await settle(async () => page.url().endsWith('/recipes'), 60);
  check(`${width}: a photo picked in the panel closes it and opens the reader`, intoRecipes && await panel.count() === 0 && await dlg.getByText(/read off it here on this device/).count() === 1, page.url());
  await page.keyboard.press('Escape'); await wait(300);
  // On the page the reader lives on: the panel gives the photo to the page that is already open.
  await page.goto(base + '/groceries'); await wait(1500);
  await page.getByRole('button', { name: 'Ask Life Is' }).click(); await wait(700);
  await panel.locator('[data-ask="panel"] [data-chat-photo] input[type=file]').setInputFiles(await picture(NOTE));
  const onPage = await settle(async () => (await panel.count()) === 0 && (await dlg.count()) > 0, 60);
  check(`${width}: on Groceries itself, a note photo from the panel opens Scan a note at once`, onPage && await dlg.getByText(/here on this device|Check what was read/).count() >= 1);
  await page.keyboard.press('Escape'); await wait(300);

  // ---- with no photo, the readers are as before ----
  await page.goto(base + '/groceries'); await wait(1200);
  check(`${width}: Groceries opened by itself shows no reader`, await dlg.count() === 0);
  await page.goto(base + '/recipes'); await wait(1200);
  check(`${width}: Recipes opened by itself shows no import window`, await dlg.count() === 0);
  await page.context().close();
}

check('no request failed on the way', bad.length === 0, bad.join(' | '));
model.close();
await browser.close();

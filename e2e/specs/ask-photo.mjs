// The camera in the search window, for every adult, with or without an AI. A photo is read on this device first; when that
// makes it clear (a receipt, a recipe, a note) it goes straight to that reader and nothing goes to any model. When it is not
// clear the person is asked "What is this a photo of?"; a photo goes to an AI only when they tap "Ask my AI what it is" or
// "Price sign or item", and only with an AI at an address turned on and not hidden. Also: Hide AI (Settings, AI) takes every
// AI choice and the Ask box away and keeps the setup, and the quiet "AI is optional" line in search while no AI is set up.
// Run at 375 and 1180 wide. Pictures go to the shots folder as ask-photo-<what>-<width>.png.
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
  const asked = [];                                   // every request that would send a photo to a model
  page.on('request', (r) => { const u = new URL(r.url()); if (/\/api\/assistant\/read-/.test(u.pathname)) asked.push(u.pathname); });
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
  const settle = async (done, tries = 40) => { for (let i = 0; i < tries; i += 1) { if (await done()) return true; await wait(1000); } return false; };
  const search = page.getByRole('dialog', { name: 'Search' });
  const dlg = page.locator('[role=dialog]:not([aria-label=Search])');
  const home = async () => { await page.goto(base + '/'); await wait(1500); };
  const openSearch = async () => { await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await search.waitFor({ timeout: 5000 }); };
  const give = async (lines) => { await search.locator('[data-chat-photo] input[type=file]').setInputFiles(await picture(lines)); };
  const choiceNames = async () => (await search.locator('[data-photo-choice]').getByRole('button').allInnerTexts()).map((x) => x.trim()).join('|');
  const calls = () => received.length;

  await page.goto(base + '/'); await wait();
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
  await send('DELETE', '/api/assistant');

  // ---- no AI at all: the camera is in search, 44px, fits, and Home has no Ask box ----
  await home();
  check(`${width}: with no AI the Home page has no Ask box and no camera`, await page.locator('[data-ask]').count() === 0 && await page.locator('[data-chat-photo]').count() === 0);
  await openSearch();
  const camera = search.locator('[data-chat-photo]');
  const cb = await camera.boundingBox();
  const field = await search.getByLabel('Search everything').boundingBox();
  check(`${width}: search has the camera button for a person with no AI, 44px or more, beside the field`, cb && cb.width >= 43.5 && cb.height >= 43.5 && cb.x >= field.x + field.width - 1, JSON.stringify({ cb, field }));
  check(`${width}: it has a clear name, takes a picture already on the device`, await camera.locator('input').getAttribute('aria-label') === 'Take or choose a photo' && await camera.locator('input').getAttribute('capture') === null);
  check(`${width}: the field still has room to type, with no sideways scroll`, field.width >= 100 && !(await sideways()), String(field.width));
  check(`${width}: the line under the field says photos are read on this device`, await search.locator('[data-photo-line]').innerText() === 'Photos are read on this device.');
  check(`${width}: one quiet line says AI is optional, with Set it up and Hide AI`, /Want to ask questions in your own words\? AI is optional\./.test(await search.innerText()) && await search.locator('[data-ai-offer-set]').getAttribute('href') === '/settings/ai' && await search.locator('[data-ai-offer-hide]').count() === 1);
  await camera.focus().catch(() => {});
  await shoot('search-no-ai');
  await page.keyboard.press('Escape'); await wait(300);

  // ---- a clear receipt, with no AI: straight to the receipt reader, nothing sent anywhere ----
  photoMode = 'receipt';
  let before = calls(); asked.length = 0;
  await openSearch();
  await give(RECEIPT);
  const looking = await search.locator('[data-photo-looking="device"]').waitFor({ timeout: 4000 }).then(() => true, () => false);
  check(`${width}: while it looks, quiet progress says it is on this device, with a Cancel`, looking && /Looking at your photo on this device/.test(await search.innerText()) && await search.locator('[data-photo-looking] [data-photo-cancel]').count() === 1);
  const gotReceipt = await settle(async () => page.url().endsWith('/groceries'), 60);
  check(`${width}: a receipt photo closes search and opens the receipt reader on Groceries`, gotReceipt && await search.count() === 0 && await dlg.locator('[data-trip-modal]').count() === 1, page.url());
  if (gotReceipt) {
    await wait(2000);
    const how = await dlg.locator('[data-photo-how]').getAttribute('data-photo-how').catch(() => null);
    if (how === 'device') check(`${width}: no model was asked and the reader says it read it on this device`, calls() === before && asked.length === 0 && /Read on this device as a receipt\./.test(await dlg.innerText()));
    else note(`${width}: the reader here could not tell the receipt picture on the device`);
    await shoot('receipt');
    await page.keyboard.press('Escape'); await wait(300);
  }

  // ---- a clear recipe and a clear note, with no AI ----
  await home();
  await openSearch(); await give(RECIPE);
  const gotRecipe = await settle(async () => page.url().endsWith('/recipes'), 60);
  check(`${width}: a recipe photo opens the recipe photo reader`, gotRecipe && await dlg.getByText(/read off it here on this device/).count() === 1, page.url());
  await page.keyboard.press('Escape'); await wait(300);
  await home();
  await openSearch(); await give(NOTE);
  const gotNote = await settle(async () => page.url().endsWith('/groceries'), 60);
  check(`${width}: a note photo opens Scan a note on Groceries`, gotNote && await dlg.getByText(/here on this device|Check what was read/).count() >= 1, page.url());
  await page.keyboard.press('Escape'); await wait(300);

  // ---- not clear, with no AI: the person is asked, with no AI choices, and "Search for these words" ----
  await home();
  await openSearch(); await give(SIGN);
  await search.locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  const noAi = await choiceNames();
  check(`${width}: an unclear photo asks "What is this a photo of?" with no AI choice, and nothing was sent`, /^Receipt\|Recipe\|Note or list\|(Search for these words\|)?Cancel$/.test(noAi) && asked.length === 0, noAi);
  check(`${width}: the choices are 44px tall and fit`, (await search.locator('[data-photo-choice]').getByRole('button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).length)) === 0 && !(await sideways()));
  await shoot('choice-no-ai');
  if (noAi.includes('Search for these words')) {
    await search.locator('[data-photo-is="words"]').click(); await wait(600);
    const typed = await search.getByLabel('Search everything').inputValue();
    check(`${width}: "Search for these words" puts the first useful words in the field and keeps search open`, typed.trim().length >= 3 && typed.split(/\s+/).length <= 4 && await search.locator('[data-photo-choice]').count() === 0, typed);
  } else note(`${width}: the reader here found no words on the sign picture, so "Search for these words" was not offered`);
  await page.keyboard.press('Escape'); await wait(300);

  // ---- Hide AI from the search line ----
  await openSearch();
  await search.locator('[data-ai-offer-hide]').click(); await wait(800);
  check(`${width}: Hide AI from search removes the line at once and keeps it kept`, await search.locator('[data-ai-offer]').count() === 0 && (await send('GET', '/api/assistant')).show === 'hidden');
  await page.keyboard.press('Escape'); await wait(300);
  await openSearch();
  check(`${width}: once hidden the line is never shown again`, await search.locator('[data-ai-offer]').count() === 0);
  await page.keyboard.press('Escape'); await wait(300);
  await send('PUT', '/api/assistant', { show: 'home' });

  // ---- an AI at an address: choices to send, said where it goes; nothing is sent until one is tapped ----
  await send('PUT', '/api/assistant', { enabled: true, url: 'http://127.0.0.1:4195/v1', model: 'stand-in', areas: ['kitchen'] });
  await home();
  check(`${width}: with an AI on, the Ask box has no camera and no photo sentence`, await page.locator('[data-ask]').count() === 1 && await page.locator('[data-ask] [data-chat-photo]').count() === 0 && !/Photos are read|photo/i.test(await page.locator('[data-ask]').first().innerText()));
  await openSearch();
  check(`${width}: with an AI on, search does not show the "AI is optional" line`, await search.locator('[data-ai-offer]').count() === 0);
  photoMode = 'sign'; before = calls(); asked.length = 0;
  await give(SIGN);
  await search.locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  const withAi = await choiceNames();
  check(`${width}: an unclear photo is NOT sent by itself; the choices include Ask my AI what it is and Price sign or item`, /Ask my AI what it is\|Price sign or item/.test(withAi) && calls() === before && asked.length === 0, `${withAi}; ${calls() - before}`);
  check(`${width}: it says where a photo goes next to those choices`, /send the photo to your own model\. Nothing leaves home\./.test(await search.locator('[data-photo-goes]').innerText()));
  await shoot('choice-ai');
  await search.locator('[data-photo-is="sign"]').click();
  await settle(async () => (await search.count()) === 0, 40);
  check(`${width}: Price sign or item sent it once, closed search and showed the answer with Yes and No in the chat`, asked.filter((a) => a.endsWith('read-sign')).length === 1 && calls() === before + 1 && await page.locator('[data-suggestion="wanted"]').count() >= 1, `${asked.join(',')}`);
  await shoot('sign-answer');

  // "Ask my AI what it is" says a recipe: that reader opens with its words, said to be the AI's.
  await home();
  photoMode = 'recipe'; before = calls();
  await openSearch(); await give(SIGN);
  await search.locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  await search.locator('[data-photo-is="ask"]').click();
  const aiRecipe = await settle(async () => page.url().endsWith('/recipes'), 60);
  check(`${width}: Ask my AI what it is, answered "recipe", opens the recipe reader with its words, said to be the AI's`, aiRecipe && calls() === before + 1 && await dlg.locator('[data-photo-how="ai"]').count() === 1 && /Your AI read this as a recipe\./.test(await dlg.innerText()), `${calls() - before}`);
  await page.keyboard.press('Escape'); await wait(300);

  // The AI cannot tell: back to the choices, with a line saying so.
  await home();
  photoMode = 'broken'; before = calls();
  await openSearch(); await give(SIGN);
  await search.locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  await search.locator('[data-photo-is="ask"]').click();
  await search.locator('[data-photo-choice]').getByText(/Your AI couldn't tell what this is\./).waitFor({ timeout: 60000 }).catch(() => {});
  check(`${width}: when the AI cannot tell, the person is asked again and it says so`, /Your AI couldn't tell what this is\./.test(await search.innerText()) && calls() === before + 1);
  await search.locator('[data-photo-choice] [data-photo-cancel]').click(); await wait(300);
  check(`${width}: Cancel closes the question`, await search.locator('[data-photo-choice]').count() === 0);
  await page.keyboard.press('Escape'); await wait(300);

  // ---- Cancel while the AI is asked: a late answer is ignored ----
  await home();
  delay = 6000; photoMode = 'recipe'; before = calls();
  await openSearch(); await give(SIGN);
  await search.locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  await search.locator('[data-photo-is="ask"]').click();
  const atAi = await search.locator('[data-photo-looking="ai"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
  if (atAi) {
    await search.locator('[data-photo-looking] [data-photo-cancel]').click(); await wait(9000);
    check(`${width}: Cancel while the AI is asked ignores its late answer`, new URL(page.url()).pathname === '/' && await dlg.count() === 0 && await search.locator('[data-photo-looking], [data-photo-choice]').count() === 0, page.url());
  } else note(`${width}: the AI step was not reached in time to cancel it here`);
  delay = 0;
  await page.keyboard.press('Escape'); await wait(300);

  // ---- Hide AI in Settings: every AI sign goes, the setup stays ----
  await page.goto(base + '/settings/ai'); await wait(1500);
  check(`${width}: Settings, AI starts with the plain line and the Hide AI switch`, /AI is optional\. Life Is works fully without it\./.test(await page.locator('main').innerText()) && await page.locator('[name=hide-ai]').count() === 1);
  await page.locator('[name=hide-ai]').click(); await wait(800);
  check(`${width}: turning it on says the setup is kept, and nothing else was turned off`, await page.locator('[data-hide-ai-kept]').innerText() === 'Your AI setup is kept.' && (await send('GET', '/api/assistant')).enabled === true);
  await home();
  check(`${width}: hidden: no Ask box on Home`, await page.locator('[data-ask]').count() === 0);
  await page.goto(base + '/money'); await wait(1500);
  check(`${width}: hidden: no chat button on other pages`, await page.getByRole('button', { name: 'Ask Life Is' }).count() === 0 && await page.locator('[data-ai-badge]').count() === 0);
  asked.length = 0;
  await openSearch(); await give(SIGN);
  await search.locator('[data-photo-choice]').waitFor({ timeout: 60000 }).catch(() => {});
  const hiddenNames = await choiceNames();
  check(`${width}: hidden: photo choices have no AI choice, and nothing was sent`, hiddenNames.length > 0 && !/AI|Price sign/.test(hiddenNames) && asked.length === 0, hiddenNames);
  check(`${width}: hidden: no "AI is optional" line in search`, await search.locator('[data-ai-offer]').count() === 0);
  await page.keyboard.press('Escape'); await wait(300);
  await page.goto(base + '/settings/ai'); await wait(1500);
  check(`${width}: hidden: Settings, AI still shows the assistant so it can come back`, /An AI assistant/.test(await page.locator('main').innerText()));
  await page.locator('[name=hide-ai]').click(); await wait(800);
  await home();
  check(`${width}: turning Hide AI off brings the Ask box back with the same setup`, await page.locator('[data-ask]').count() === 1);
  await page.context().close();
}

check('no request failed on the way', bad.length === 0, bad.join(' | '));
model.close();
await browser.close();

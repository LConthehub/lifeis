import { browserChoice } from '../browser.mjs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

// A stand-in AI, speaking the OpenAI-style language Ollama and LM Studio speak. It keeps what it is sent and plans the days it is given.
const received = [];
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/v1/chat/completions') {
      received.push(JSON.parse(body));
      const asked = JSON.parse(received.at(-1).messages[1].content);
      const titles = ['Bean rice', 'Black bean tacos'];
      const dinners = asked.days_to_fill.map((day, i) => ({ day, dinner: titles[i % 2] }));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify({ dinners }) } }] }));
      return;
    }
    res.writeHead(404).end();
  });
});
await new Promise((resolve) => model.listen(4193, '127.0.0.1', resolve));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog');
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const small = async (loc) => {
  const out = [];
  for (const el of await loc.all()) if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) out.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label')) || 'field'); }
  return out;
};
const fits = () => page.evaluate(() => {
  const box = document.querySelector('[role=dialog]');
  const wide = box && [...box.querySelectorAll('input, select, textarea')].some((el) => el.getBoundingClientRect().right > box.getBoundingClientRect().right + 1);
  return document.documentElement.scrollWidth <= window.innerWidth && (!box || box.scrollWidth <= box.clientWidth + 1) && !wide;
});

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// Sample food: chicken and spinach need using soon.
await send('PUT', '/api/kitchen/pantry', { name: 'chicken thighs', quantity: 2, unit: 'lb', expires_on: inDays(2) });
await send('PUT', '/api/kitchen/pantry', { name: 'spinach', quantity: 1, unit: 'bag', expires_on: inDays(3) });
await send('PUT', '/api/kitchen/pantry', { name: 'rice', quantity: 2, unit: 'lb' });
await send('PUT', '/api/kitchen/pantry', { name: 'black beans', quantity: 2, unit: 'can' });
await send('PUT', '/api/kitchen/pantry', { name: 'pasta', quantity: 1, unit: 'lb' });
const recipe = (title, lines) => send('POST', '/api/kitchen/recipes', { title, ingredients_text: lines.join('\n'), steps_text: 'Cook it. SECRET STEP WORDS' });
await recipe('Bean rice', ['1 cup rice', '1 can black beans']);
await recipe('Chicken and rice', ['1 lb chicken thighs', '1 cup rice', '1 lemon']);
await recipe('Spinach pasta', ['1 lb pasta', '1 bag spinach', '1 cup cream']);
const cream = await recipe('Cream rice', ['1 cup rice', '1 cup cream']);
await send('PUT', `/api/kitchen/recipes/${cream.id}/star`, { which: 'mine', on: true });
await recipe('Far off stew', ['1 lb ground turkey', '2 cans tomatoes', '1 onion', '1 tbsp chili powder']);
// Charlie already has a dinner out two days from now.
await send('POST', '/api/kitchen/plan', { day: inDays(2), meal: 'dinner', title: 'Takeout' });

// ---------- without AI ----------
await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'Plan 2 weeks' }).click(); await wait(1200);
let t = (await dialog.innerText()).replace(/\s+/g, ' ');
say('the picker starts tomorrow and shows 14 days', (await dialog.locator('[data-day-row]').count()) === 14 && (await dialog.locator('[data-start]').inputValue()) === inDays(1));
say('a day that has a dinner is shown as already planned', (await dialog.locator('[data-taken]').count()) === 1 && /Already planned: Takeout/.test(t));
const order = await dialog.locator('[data-recipe] p.font-medium').allInnerTexts();
say('recipes come best first, ready ones before the rest, and far off ones are left out: ' + order.join(' | '), order.join('|') === 'Bean rice|Chicken and rice|Spinach pasta|Cream rice');
say('it says what is short and what to use soon', /Short on: lemon/.test(t) && /Use soon: chicken thighs, spinach/.test(t) && /Uses food to use soon: chicken thighs/.test(t));
say('a Mine star shows on Cream rice', (await dialog.locator('[data-recipe] [data-star="mine"]').count()) === 1);
say('no AI section while the assistant is off', (await dialog.locator('[data-ai-plan]').count()) === 0);
say('the recipes to pick from come before the 14 days, so they are near the top on a phone', await dialog.evaluate((d) => {
  const recipes = d.querySelector('[aria-label="Recipes you can make"]'), days = d.querySelector('[data-days]');
  return Boolean(recipes && days && (recipes.compareDocumentPosition(days) & Node.DOCUMENT_POSITION_FOLLOWING));
}));
await page.screenshot({ path: shots + '/two-week-picker-375.png' });

const addButton = (title) => dialog.getByRole('button', { name: `Put ${title} on a day` });
await addButton('Chicken and rice').click(); await wait(300);
// Pick a day on purpose for the second one: the 6th day.
await dialog.getByRole('button', { name: new RegExp('^Use .* for the next dinner you add$') }).nth(3).click(); await wait(200);
await addButton('Spinach pasta').click(); await wait(300);
await addButton('Cream rice').click(); await wait(900);
const rows = await dialog.locator('[data-day-row]').evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, ' ')));
const days = [1, 2, 3, 4, 5, 6, 7].map((n) => rows[n - 1]);
// None of these three has fresh food, so each goes late in the shopping week (days 5 to 7), leaving the early days for fresh food.
const rowOf = (title) => rows.findIndex((r) => r.includes(title));
say('three recipes dropped on days, late in the week as none has fresh food; the day with Takeout was left alone: ' + days.join(' / '),
  rowOf('Chicken and rice') === 4 && /Takeout/.test(rows[1]) && !/Remove/.test(rows[1]) && rowOf('Cream rice') === 6 && rowOf('Spinach pasta') === 5 && (await dialog.locator('[data-chosen]').count()) === 3);
t = (await dialog.innerText()).replace(/\s+/g, ' ');
say('gaps are pointed out: ' + (t.match(/Gaps.*?Nothing is added to your grocery list\./)?.[0] ?? 'none'),
  /2 dinners have no protein/.test(t) && /Short on: cream \(2 recipes need it\)/.test(t) && /Short on: lemon \(1 recipe needs it\)/.test(t));
say('and nothing went on the grocery list', (await send('GET', '/api/kitchen/grocery')).length === 0);
await dialog.locator('[data-gaps]').scrollIntoViewIfNeeded(); await wait(200);
await page.screenshot({ path: shots + '/two-week-gaps-375.png' });

await dialog.getByRole('button', { name: 'Put on the Week' }).click(); await wait(1200);
t = (await dialog.innerText()).replace(/\s+/g, ' ');
say('Put on the Week adds the three and says so: ' + t.slice(0, 80), /Put 3 dinners on the Week/.test(t) && /Make the grocery list/.test(t));
const planned = (await send('GET', `/api/kitchen/plan?start=${inDays(1)}&days=14`)).filter((m) => m.meal === 'dinner').map((m) => m.day + ' ' + (m.recipe_title || m.title));
say('the Week holds the three plus Takeout: ' + planned.length, planned.length === 4 && planned.some((p) => /Takeout/.test(p)));
say('375px: nothing sideways, 44px controls, fields inside the card', (await fits()) && (await small(dialog.locator('button, input, summary'))).length === 0);
await page.keyboard.press('Escape'); await wait(600);
if (await dialog.isVisible().catch(() => false)) await dialog.getByRole('button', { name: /close/i }).click();
await wait(500);
await page.screenshot({ path: shots + '/two-week-week-375.png', fullPage: true });
say('the Week shows the dinners', /Chicken and rice/.test(await page.locator('main').innerText()));

// ---------- with AI ----------
await send('PUT', '/api/assistant', { enabled: true, url: 'http://127.0.0.1:4193/v1', model: 'stand-in' });
await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'Plan 2 weeks' }).click(); await wait(1200);
const ai = dialog.locator('[data-ai-plan]');
t = (await ai.innerText()).replace(/\s+/g, ' ');
say('before sending, the screen says what is sent and to whom: ' + t.slice(0, 200), /sends this to stand-in at http:\/\/127\.0\.0\.1:4193\/v1/.test(t) && /pantry foods with amounts/.test(t) && /Nothing else/.test(t) && /It stays at home/.test(t));
say('and nothing was sent yet', received.length === 0);
await ai.scrollIntoViewIfNeeded(); await wait(200);
await ai.getByRole('button', { name: 'Write a plan' }).click(); await wait(1800);
const sentText = JSON.stringify(received);
say('the stand-in AI got the days, pantry, use-soon foods and recipe names, and no steps', received.length === 1 && /chicken thighs/.test(sentText) && /Bean rice/.test(sentText) && !/SECRET STEP WORDS/.test(sentText));
const draft = await dialog.locator('[data-chosen]').allInnerTexts();
say('the draft shows 10 dinners on the days that were open: ' + draft.length, draft.length === 10 && (await dialog.locator('[data-taken]').count()) === 4);
say('saved recipes carry no AI tag; made-up dinners say Idea, not a saved recipe (5 and 5); the heading keeps its AI mark', (await dialog.locator('[data-chosen] [data-ai-badge]').count()) === 0 && (await dialog.locator('[data-chosen] [data-idea]').count()) === 5 && /Idea, not a saved recipe/.test(draft.join(' ')) && (await ai.locator('h3 [data-ai-badge]').count()) === 1);
say('and nothing is on the Week yet', (await send('GET', `/api/kitchen/plan?start=${inDays(1)}&days=14`)).filter((m) => m.meal === 'dinner').length === 4);
await dialog.locator('[data-days]').scrollIntoViewIfNeeded(); await wait(200);
await page.screenshot({ path: shots + '/two-week-ai-draft-375.png' });
// Change the draft: take one off.
await dialog.getByRole('button', { name: /^Take .* off/ }).first().click(); await wait(300);
say('a draft dinner can be taken off', (await dialog.locator('[data-chosen]').count()) === 9);
say('375px: nothing sideways, 44px controls', (await fits()) && (await small(dialog.locator('button, input, summary'))).length === 0);
await dialog.getByRole('button', { name: 'Put on the Week' }).click(); await wait(1500);
t = (await dialog.innerText()).replace(/\s+/g, ' ');
say('Put on the Week adds 9: ' + t.slice(0, 60), /Put 9 dinners on the Week/.test(t));
const final = (await send('GET', `/api/kitchen/plan?start=${inDays(1)}&days=14`)).filter((m) => m.meal === 'dinner');
say('the days that already had a dinner kept it', final.length === 13 && final.filter((m) => m.title === 'Takeout').length === 1);

console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
model.close();

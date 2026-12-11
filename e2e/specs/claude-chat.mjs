// The chat with Claude, on a phone: follow-ups, an answer with bold and a list, suggested changes with Yes and No,
// and the answer to a question the records can't answer. Claude itself is never called: the page's two assistant
// addresses are answered here, the way the server answers them for a Claude model (the server side is in
// core/tests/assistant.test.ts). Yes goes to Life Is's real grocery and meal plan addresses.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8032';

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') bad.push('console: ' + m.text().slice(0, 300)); });
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 800) => page.waitForTimeout(ms);
const openRow = async (p, row) => { const b = p.locator(`${row} > h3 button[aria-expanded=false]`); if (await b.count()) { await b.click(); await p.waitForTimeout(400); } };

await page.goto(base + '/'); await wait(1200);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2500);
const dialog = page.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
const omelette = await page.evaluate(async () => (await (await fetch('/api/kitchen/recipes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Omelette', ingredients_text: '3 eggs\n1 tbsp butter\n1/4 cup milk', steps_text: 'Whisk and fry.', tags: [] }) })).json()).id);

// The assistant as it reads with a Claude model at Claude's own address.
await page.route('**/api/assistant', async (route) => {
  if (route.request().method() !== 'GET') return route.continue();
  const real = await (await route.fetch()).json();
  await route.fulfill({ json: { ...real, enabled: true, saved: true, source: 'address', url: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', photo_model: 'claude-sonnet-5-5', cloud_ok: true, key_saved: true, local: false, chat: true, areas: ['kitchen', 'media'], show: 'home' } });
});
const asked = [];
const answers = [
  { answer: "You could make the **Omelette** tonight. You have most of it:\n- 6 eggs\n- butter\n\nYou're out of **milk**.\n\nNo milk? A splash of water works in an omelette.",
    sources: [{ where: 'Recipes', names: ['Omelette'] }, { where: 'Pantry', names: ['eggs', 'butter'] }],
    parts: [{ from: 'records', text: "You could make the **Omelette** tonight. You have most of it:\n- 6 eggs\n- butter\n\nYou're out of **milk**." }, { from: 'general', text: 'No milk? A splash of water works in an omelette.' }],
    given: { question: '', earlier_messages_sent: 0, looked_up: [{ tool: 'get_recipes', asked: { search: 'dinner' }, returned: { recipes: [{ title: 'Omelette' }] } }, { tool: 'get_pantry', asked: {}, returned: { pantry: [{ name: 'eggs', amount: '6' }, { name: 'butter' }] } }] }, suggestions: [] },
  { answer: 'Here are both. Tap Yes on each one you want.',
    parts: [{ from: 'general', text: 'Here are both. Tap Yes on each one you want.' }],
    given: { question: '', earlier_messages_sent: 2, looked_up: [{ tool: 'suggest_meal', asked: { day: today, meal: 'dinner', recipe: 'Omelette' }, returned: { shown: 'The suggestion is shown with Yes and No.' } }, { tool: 'suggest_grocery_item', asked: { item: 'milk' }, returned: { shown: 'The suggestion is shown with Yes and No.' } }] },
    suggestions: [
      { kind: 'meal', day: today, meal: 'dinner', recipe_id: omelette, title: 'Omelette', text: 'Plan Omelette for dinner, today' },
      { kind: 'grocery', label: 'milk', text: 'Add "milk" to the grocery list' },
    ] },
  { answer: "Your records don't hold anything to watch yet.", parts: [{ from: 'records', text: "Your records don't hold anything to watch yet." }],
    given: { question: '', earlier_messages_sent: 4, looked_up: [{ tool: 'get_media', asked: { type: 'film' }, returned: { media: [] } }] }, suggestions: [] },
];
await page.route('**/api/assistant/ask', async (route) => {
  const body = route.request().postDataJSON();
  asked.push(body);
  const next = answers[(asked.length - 1) % answers.length];
  await route.fulfill({ json: { ...next, given: { ...next.given, question: body.question } } });
});

await page.goto(base + '/'); await wait(1500);
const chat = page.locator('[data-chat]');
say('the Ask box is a chat, and says what leaves and when it clears', /api\.anthropic\.com/.test(await chat.innerText()) && /clears when you sign out/.test(await chat.innerText()));
const ask = async (words) => {
  await chat.getByLabel('Ask about your household').fill(words);
  const answered = page.waitForResponse('**/api/assistant/ask', { timeout: 10000 }).catch(() => {});
  await chat.getByRole('button', { name: 'Ask' }).click();
  await answered;
  await wait(500);
};
await ask('What can I make for dinner tonight?');
const first = page.locator('[data-answer]').first();
say('the answer shows bold and a list, with no stars left', (await first.locator('strong').count()) === 2 && (await first.locator('li').count()) === 2 && !/\*/.test(await first.innerText()));
say('each part is labeled: From your records, then General idea', /From your records/.test(await chat.locator('[data-from="records"]').first().innerText()) && /General idea/.test(await chat.locator('[data-from="general"]').first().innerText()));
const bars = await page.addStyleTag({ content: 'header, nav { visibility: hidden !important }' });
await chat.screenshot({ path: shots + '/claude-chat-labels-375.png' });
await bars.evaluate((el) => el.remove());
await chat.getByText('What was sent to the model').first().click(); await wait(300);
say('what was sent lists each look-up and what it returned', /get_pantry/.test(await chat.innerText()) && /"eggs"/.test(await chat.innerText()));
await chat.getByText('What was sent to the model').first().click(); await wait(200);

await ask("Put it on tonight's dinner, and add milk to the list");
say('a follow-up sends the earlier question and answer with it', asked[1]?.history?.length === 2 && asked[1].history[0].text === 'What can I make for dinner tonight?' && asked[1].history[1].role === 'assistant' && /^\[records\]/.test(asked[1].history[1].text) && /\[general\]/.test(asked[1].history[1].text));
const cards = page.locator('[data-suggestion]');
say('two suggested changes, each with Yes and No', (await cards.count()) === 2 && (await cards.nth(0).getByRole('button', { name: 'Yes' }).count()) === 1);
const groceryBefore = await page.evaluate(async () => (await (await fetch('/api/kitchen/grocery')).json()).length);
say('nothing was changed before Yes', groceryBefore === 0);
await page.screenshot({ path: shots + '/claude-chat-confirm-375.png', fullPage: true });

await page.locator('[data-suggestion="grocery"]').getByRole('button', { name: 'Yes' }).click(); await wait(1200);
await page.locator('[data-suggestion="meal"]').getByRole('button', { name: 'No' }).click(); await wait(300);
const grocery = await page.evaluate(async () => (await (await fetch('/api/kitchen/grocery')).json()).map((g) => g.label));
const planned = await page.evaluate(async (day) => (await (await fetch(`/api/kitchen/plan?start=${day}`)).json()).length, today);
say('Yes added milk to the grocery list: ' + grocery.join(', '), grocery.length === 1 && /milk/i.test(grocery[0]) && /Added to the grocery list/.test(await chat.innerText()));
say('No left the meal plan as it was', planned === 0 && /Left as it is/.test(await chat.innerText()));
await page.screenshot({ path: shots + '/claude-chat-conversation-375.png', fullPage: true });

await ask('What should I watch tonight?');
const last = page.locator('[data-answer]').last();
say("a question the records can't answer gets one short line", (await last.innerText()).trim() === "Your records don't hold anything to watch yet.");
say('the visit so far went with it, and no more than ten messages', asked[2]?.history?.length === 4);
await page.screenshot({ path: shots + '/claude-chat-cant-answer-375.png', fullPage: true });
const wide = await page.evaluate(() => document.documentElement.scrollWidth);
say('fits 375 wide with no sideways scroll (' + wide + ')', wide <= 375);

await chat.getByRole('button', { name: 'Start over' }).click(); await wait(300);
say('Start over clears the chat', (await page.locator('[data-chat] [data-answer]').count()) === 0 && (await chat.getByRole('button', { name: 'Start over' }).count()) === 0);
await ask('What can I make for dinner tonight?');
say('after Start over, nothing earlier is sent', Array.isArray(asked[3]?.history) && asked[3].history.length === 0);

// The chat button: the same chat on any other page, reached without reloading (the chat lives in memory only).
const inApp = async (to) => { await page.evaluate((path) => { history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, to); await wait(1200); };
say('Home has the Ask box and no chat button', (await page.getByRole('button', { name: 'Ask Life Is' }).count()) === 0);
await page.locator('nav[aria-label="Home and sections"] a').nth(1).click(); await wait(1500);
const opener = page.getByRole('button', { name: 'Ask Life Is' });
const size = await opener.boundingBox();
say('another page has the chat button, at least 44px, and no Ask box in the page', await opener.isVisible() && size.width >= 44 && size.height >= 44 && (await page.locator('main [data-ask]').count()) === 0);
await page.screenshot({ path: shots + '/chat-button-page-375.png' });
say('the bar holds logo, section, Search, Ask and Settings on one row', await page.evaluate(() => { const tops = ['header a[href="/"]', '[data-chat-button]', 'header a[href="/settings"]'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top / 10)); return Math.max(...tops) - Math.min(...tops) <= 1; }));
await opener.click(); await wait(600);
const panel = page.getByRole('dialog', { name: 'Ask Life Is' });
const inPanel = panel.locator('[data-chat]');
say('the button opens a panel, with the Home conversation already in it', await panel.isVisible() && (await inPanel.locator('[data-question]').count()) === 1 && /What can I make for dinner tonight/.test(await inPanel.innerText()));
say('focus is inside the panel', await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')));
await inPanel.getByLabel('Ask about your household').fill('And for tomorrow?');
const panelAnswered = page.waitForResponse('**/api/assistant/ask', { timeout: 10000 }).catch(() => {});
await inPanel.getByRole('button', { name: 'Ask' }).click(); await panelAnswered; await wait(600);
say('a follow-up asked in the panel carries what Home asked', asked[4]?.history?.length === 2 && asked[4].history[0].text === 'What can I make for dinner tonight?');
await page.screenshot({ path: shots + '/chat-button-panel-375.png' });
await page.evaluate(() => document.documentElement.classList.add('dark')); await wait(300);
await page.screenshot({ path: shots + '/chat-button-panel-dark-375.png' });
await page.evaluate(() => document.documentElement.classList.remove('dark'));
await page.keyboard.press('Escape'); await wait(400);
say('Escape closes it and focus goes back to the button', (await panel.count()) === 0 && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Ask Life Is'));
await opener.click(); await wait(400);
await panel.getByRole('button', { name: 'Close' }).click(); await wait(300);
say('Close closes it and focus goes back to the button', (await panel.count()) === 0 && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Ask Life Is'));
await page.locator('header a[href="/"]').first().click(); await wait(1500);
say('back on Home the same chat goes on, with the panel question too', (await page.locator('[data-chat] [data-question]').count()) === 2);
const homeChat = page.locator('[data-chat]');
await homeChat.getByLabel('Ask about your household').fill('Anything else tonight?');
const homeAnswered = page.waitForResponse('**/api/assistant/ask', { timeout: 10000 }).catch(() => {});
await homeChat.getByRole('button', { name: 'Ask' }).click(); await homeAnswered; await wait(500);
say('a question asked on Home after the panel carries all of it', asked[5]?.history?.length === 4);

// Signing out clears it, with no reload.
await inApp('/settings/account');
await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await wait(2500);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2500);
say('after signing out and in again, the chat starts empty', (await page.locator('[data-chat] [data-question]').count()) === 0);

// A session that runs out (the server says 401) clears it too, so the next person to sign in sees nothing.
await inApp('/'); await ask('What can I make for dinner tonight?');
say('a new question is in the chat', (await page.locator('[data-chat] [data-question]').count()) === 1);
await page.context().clearCookies();
await inApp('/money'); await wait(1500);
say('the ended session goes back to sign-in', (await page.locator('input[type=password]').count()) === 1);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2500);
await inApp('/');
say('after the session ran out and someone signed in, the chat starts empty', (await page.locator('[data-chat] [data-question]').count()) === 0);

// The panel closes by itself on Home and on another page, and focus goes to its input.
await page.locator('nav[aria-label="Home and sections"] a').nth(1).click(); await wait(1500);
await page.getByRole('button', { name: 'Ask Life Is' }).click(); await wait(800);
say('opening puts focus in the question box', await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Ask about your household'));
await inApp('/money');
say('going to another page (the back button, say) closes the panel', (await page.getByRole('dialog', { name: 'Ask Life Is' }).count()) === 0);

// "That's wrong": one tap, and that answer's words are not sent with the next question.
await page.unroute('**/api/assistant/ask');
await page.route('**/api/assistant/ask', async (route) => { asked.push(route.request().postDataJSON()); await route.fulfill({ json: answers[0] }); });
await inApp('/'); await wait(500);
await ask('What can I make for dinner tonight?');
const checkedBox = page.locator('[data-chat] [data-checked]').last();
say('a records answer says where it looked', /Looked at: Recipes \(Omelette\)/.test(await checkedBox.innerText()));
await checkedBox.getByRole('button', { name: "That's wrong" }).click(); await wait(300);
const tapSize = (await page.locator('[data-chat] [data-checked]').last().innerText());
say('the answer is marked wrong', /Marked wrong/.test(tapSize));
await ask('Try again?');
say('the wrong answer is not sent back', /said this answer was wrong/.test(asked.at(-1).history.at(-1).text) && !/Omelette/.test(asked.at(-1).history.at(-1).text));

// A long list that was only partly looked at says so under the answer.
await page.unroute('**/api/assistant/ask');
await page.route('**/api/assistant/ask', async (route) => route.fulfill({ json: { answer: 'You have 75 films.', parts: [{ from: 'records', text: 'You have 75 films. Here are some: **Paddington**.' }], sources: [{ where: 'Media', names: ['Paddington'] }], cut: [{ where: 'Media', shown: 60, total: 75 }], given: {}, suggestions: [] } }));
await inApp('/'); await wait(500);
await page.getByRole('textbox', { name: /Ask/ }).first().fill('What films do I have?');
await page.getByRole('button', { name: 'Ask', exact: true }).first().click(); await wait(800);
say('a cut-short list says how much was looked at', /Cut short: Media, 60 of 75 looked at\./.test(await page.locator('[data-cut]').last().innerText()));
await page.locator('[data-checked]').last().screenshot({ path: shots + '/claude-chat-cut-375.png' });

// An answer that follows from one part to the next: it says everywhere it looked, and a meal still waits for a tap.
await page.unroute('**/api/assistant/ask');
await page.route('**/api/assistant/ask', async (route) => route.fulfill({ json: { answer: '', parts: [{ from: 'records', text: 'Your **spinach** goes first, in 2 days.\n**Omelette** uses it, and Tuesday dinner is open.' }], sources: [{ where: 'Pantry', names: ['spinach'] }, { where: 'Recipes', names: ['Omelette'] }, { where: 'Meal plan', names: [] }], given: {}, suggestions: [{ kind: 'meal', day: '2046-03-06', meal: 'dinner', recipe_id: null, title: 'Omelette', text: 'Plan Omelette for dinner, Tue, Mar 6' }] } }));
await inApp('/'); await wait(500);
await page.getByRole('textbox', { name: /Ask/ }).first().fill("Use up what's about to go bad");
await page.getByRole('button', { name: 'Ask', exact: true }).first().click(); await wait(800);
say('an answer across areas says each place it looked', /Looked at: Pantry \(spinach\) \u00b7 Recipes \(Omelette\) \u00b7 Meal plan/.test(await page.locator('[data-checked]').last().innerText()));
await page.locator('[data-checked]').last().evaluate((e) => e.scrollIntoView({ block: 'center' })); await wait(400);
await page.screenshot({ path: shots + '/claude-chat-linked-375.png' });

// Settings: the model for photos and the Media part.
await page.goto(base + '/settings/connections'); await wait(1500);
await openRow(page, '[data-assistant-settings]');
const card = page.locator('[data-assistant-settings]');
say('Settings words the place as a chat button on every page, and Nowhere', /On Home, plus a chat button on every page/.test(await card.locator('[data-ask-place]').innerText()) && /Nowhere/.test(await card.locator('[data-ask-place]').innerText()) && (await card.locator('[data-ask-place] input[type=radio]:checked').count()) === 1);
await card.locator('[data-ask-place]').scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/chat-button-settings-375.png' });
say('Settings says which model reads photos', /photos read by claude-sonnet-5-5/.test(await card.innerText()));
await card.getByRole('button', { name: 'Change' }).click(); await wait(400);
say('the setup has a model for photos and a Media part', await card.locator('[data-photo-model]').isVisible() && (await card.locator('[data-photo-model]').inputValue()) === 'claude-sonnet-5-5' && /Media/.test(await card.innerText()));
await card.getByText('How this works').click(); await wait(200);
say('what it sends mentions the chat and the Yes', /last few questions and answers/.test(await card.innerText()) && /only your Yes adds it/.test(await card.innerText()));
await card.getByText('How this works').click(); await wait(200);
await card.getByText('What photos can do').click(); await wait(200);
say('the setup says what a photo can do', /Price sign/.test(await card.innerText()) && /shelf photo/.test(await card.innerText()));
const hide = await page.addStyleTag({ content: 'header, nav, .safe-bottom { visibility: hidden !important }' });
await card.screenshot({ path: shots + '/claude-chat-settings-375.png' });
await hide.evaluate((el) => el.remove());
console.log(bad.length ? 'PROBLEMS SEEN:\n' + [...new Set(bad)].join('\n') : 'no page errors');
await browser.close();

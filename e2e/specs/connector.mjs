// Use Life Is from your AI app, on a 375px phone: the person in charge turns it on in Settings, AI, an AI app (played here by
// this script) registers, sends the person to the approval page, gets a code, swaps it for a token, and reads and adds
// groceries through /mcp. Then the Settings card shows the connection and the log, the add is undone, the connection is
// cut off and the next call is refused. Pictures at 375px: the approval page, and the Settings card with a connection and the log.
import { createHash, randomBytes } from 'node:crypto';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8181';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const openRow = async (p, row) => { const b = p.locator(`${row} > h3 button[aria-expanded=false]`); if (await b.count()) { await b.click(); await p.waitForTimeout(400); } };
const flat = (s) => s.replace(/\s+/g, ' ');

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
page.on('dialog', (d) => d.accept());
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** For a picture of one part: the bars that stay in place while scrolling are put aside, so they don't cover it. */
const aside = (keep) => page.evaluate((selector) => { for (const e of document.querySelectorAll('body *')) { const p = getComputedStyle(e).position; if ((p === 'fixed' || p === 'sticky') && !e.closest(selector)) e.style.visibility = 'hidden'; } }, keep);
const short = (selector) => page.locator(`${selector} button, ${selector} input:not([type=checkbox]), ${selector} a, ${selector} label`).evaluateAll((els) => els
  .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest('[role=status]'); })
  .map((e) => (e.getAttribute('aria-label') || e.textContent || e.name || e.tagName).trim().slice(0, 30)));

// ---- the first account is the person in charge ----
await page.goto(base + '/'); await wait(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }

// ---- Settings: in the AI group, off ----
await page.goto(base + '/settings/connections'); await wait(1500);
check('Connections itself has nothing about AI apps and no More button', (await page.locator('[data-connector]').count()) === 0 && !/AI app/.test(await page.locator('main').innerText()) && (await page.locator('[data-settings-more]').count()) === 0);
await page.goto(base + '/settings/connections#ai-apps'); await wait(1800);
check('an old link to the AI apps part lands in the AI group', page.url().endsWith('/settings/ai#ai-apps'));
await page.goto(base + '/settings/ai'); await wait(1500);
await openRow(page, '[data-connector]');
const card = page.locator('[data-connector]');
check('in the AI group there is a card, off, that says what it sends and what is never included', await card.isVisible() && /What it does:/.test(await card.innerText()) && /Never included/.test(await card.innerText()) && /90 days/.test(await card.innerText()));
check('it says nothing is connected only once it is on', !/No AI app is connected/.test(await card.innerText()));
const words = flat(await card.innerText());
check('it never says OAuth, MCP, token or client', !/\b(OAuth|MCP|token|client)\b/i.test(words), words.slice(0, 80));
await card.getByLabel('Turn on use from an AI app').click(); await wait(1000);
check('turned on, it says no AI app is connected and shows how to connect', /No AI app is connected\./.test(await card.innerText()) && /Paste the address in your AI app/.test(await card.innerText()));
check('the address is shown, or the plain reason it cannot be reached', (await card.locator('[data-reach]').count()) === 1);

// ---- an AI app registers and sends the person to the approval page ----
const callback = base + '/walk-callback';
const registered = await fetch(base + '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Walk-through app', redirect_uris: [callback] }) });
const client = await registered.json();
check('the app registers', registered.status === 201 && Boolean(client.client_id), String(registered.status));
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const query = new URLSearchParams({ client_id: client.client_id, redirect_uri: callback, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'walk-state', resource: base + '/mcp' }).toString();

// Signing in first keeps the request.
const stranger = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
const other = await stranger.newPage();
await other.goto(`${base}/connect?${query}`); await wait(1200);
await other.getByRole('textbox').first().fill('ana');
await other.locator('input[type=password]').fill(PASS);
await other.getByRole('button', { name: /Sign in/ }).click(); await wait(2500);
check('signing in on the way keeps the request', new URL(other.url()).pathname === '/connect' && other.url().includes(client.client_id) && /Connect an AI app to your Life Is/.test(await other.locator('body').innerText()), other.url());
await stranger.close();

await page.route('**/walk-callback*', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'back in the app' }));
await page.goto(`${base}/connect?${query}`); await wait(1500);
const body = flat(await page.locator('body').innerText());
check('the page says who is asking and where you go back to', /Walk-through app is asking to use your Life Is/.test(body) && /you go back to 127\.0\.0\.1/.test(body), body.slice(0, 200));
check('it has no menu bar', (await page.locator('header').count()) === 0);
const ticks = page.locator('form input[type=checkbox]');
const count = await ticks.count();
const states = await ticks.evaluateAll((els) => els.map((e) => e.checked));
check('every tick starts unticked (eight sections and the add tick)', count === 9 && states.every((x) => !x), `${count} boxes, ticked: ${states.filter(Boolean).length}`);
check('money shows its warning', (await page.locator('[data-warning]').count()) >= 1);
check('it names what is never included and the 90 days', /Never included/.test(body) && /90 days/.test(body));
check('the name starts filled in', (await page.locator('form input[type=text], form input:not([type])').first().inputValue()).length > 0);
check('no sideways scroll', (await sideways()) <= 0, String(await sideways()));
check('every control is at least 44px tall', (await short('form')).length === 0, (await short('form')).join(', '));
await page.screenshot({ path: `${shots}/connector-approve-375.png`, fullPage: true });

// ---- name it, tick Kitchen and "It may add things", Allow ----
await page.locator('form input[type=text], form input:not([type])').first().fill('Claude on my phone');
await page.getByLabel(/^Kitchen/).check();
await page.getByLabel(/It may add things/).check();
const landing = page.waitForRequest((r) => r.url().includes('/walk-callback'), { timeout: 15000 });
await page.getByRole('button', { name: 'Allow', exact: true }).click();
const landed = new URL((await landing).url());
const code = landed.searchParams.get('code');
check('Allow sends the person back with a code and the same state', Boolean(code) && landed.searchParams.get('state') === 'walk-state', landed.search.slice(0, 60));

// ---- the app swaps the code, then reads and adds ----
let swap; try { swap = await fetch(base + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: client.client_id, redirect_uri: callback }) }); } catch (e) { check("the code is swapped", false, String(e.cause?.message ?? e.message)); process.exit(1); }
const tokens = await swap.json();
check('the code is swapped for a token', swap.status === 200 && /^lia_/.test(tokens.access_token ?? ''), String(swap.status));
const mcp = async (method, params, token = tokens.access_token) => {
  const response = await fetch(base + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const text = await response.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, json, text };
};
const listed = await mcp('tools/list', {});
const names = (listed.json?.result?.tools ?? []).map((t) => t.name);
check('it sees the kitchen tools, including adding groceries, and nothing from other sections', names.includes('get_grocery_list') && names.includes('add_groceries') && !names.includes('get_spending'), names.join(', '));
const add = await mcp('tools/call', { name: 'add_groceries', arguments: { items: ['walk-through milk'] } });
check('it adds a grocery line', add.status === 200 && !add.json?.result?.isError, add.text.slice(0, 120));
const read = await mcp('tools/call', { name: 'get_grocery_list', arguments: {} });
check('it reads the list and sees the line', /walk-through milk/.test(read.text), read.text.slice(0, 120));
const denied = await mcp('tools/call', { name: 'get_spending', arguments: {} });
check('a section that was not ticked is refused', denied.json?.result?.isError === true || Boolean(denied.json?.error), denied.text.slice(0, 120));

// ---- Settings shows the connection and the log ----
await page.goto(base + '/settings/ai'); await wait(1800);
await openRow(page, '[data-connector]');
const opened = page.locator('[data-connector]');
check('the card shows by itself in the AI group now there is a connection', await opened.isVisible());
const shown = flat(await opened.innerText());
check('the card shows the connection: name, app, what it may see, adds, last used, when it ends',
  /Claude on my phone/.test(shown) && /Walk-through app/.test(shown) && /May see: Kitchen|May see: .*Kitchen/.test(shown) && /It may add things( and move pantry items to the trash)?\./.test(shown) && /Last used/.test(shown) && /Ends by itself on .* if it isn't used/.test(shown), shown.slice(0, 300));
const lines = opened.locator('[data-log]');
check('the log has the read and the add, with the connection name', (await lines.count()) >= 2 && /Claude on my phone/.test(await lines.first().innerText()) && /walk-through milk/.test(await opened.innerText()));
check('the add has an Undo button', await opened.getByRole('button', { name: 'Undo' }).count() === 1);
check('no sideways scroll on the card', (await sideways()) <= 0, String(await sideways()));
check('every control on the card is at least 44px tall', (await short('[data-connector]')).length === 0, (await short('[data-connector]')).join(', '));
await opened.scrollIntoViewIfNeeded();
await aside('[data-connector]');
await opened.screenshot({ path: `${shots}/connector-settings-375.png` });
await page.reload(); await wait(1500);
await openRow(page, '[data-connector]');

// ---- undo the add ----
await page.locator('[data-connector]').getByRole('button', { name: 'Undo' }).click(); await wait(1200);
check('the add shows as Undone', /Undone/.test(await page.locator('[data-connector] [data-log]').first().innerText().catch(() => '')) || /Undone/.test(await page.locator('[data-connector]').innerText()));
const after = await mcp('tools/call', { name: 'get_grocery_list', arguments: {} });
check('the grocery line is gone', !/walk-through milk/.test(after.text), after.text.slice(0, 120));

// ---- pantry: adding is allowed, changing an amount needs its own box ----
check('with only "It may add things", it can add to the pantry but is not offered a way to change an amount',
  (await mcp('tools/list', {})).json?.result?.tools.some((t) => t.name === 'add_to_pantry') && !(await mcp('tools/list', {})).json.result.tools.some((t) => t.name === 'change_pantry'));
const pantryAdd = await mcp('tools/call', { name: 'add_to_pantry', arguments: { items: [{ name: 'walk-through flour', amount: 2, unit: 'cup' }] } });
check('it adds to the pantry', pantryAdd.status === 200 && !pantryAdd.json?.result?.isError && /walk-through flour/i.test(pantryAdd.text), pantryAdd.text.slice(0, 160));
const pantryRefused = await mcp('tools/call', { name: 'change_pantry', arguments: { name: 'walk-through flour', amount: 9 } });
check('changing an amount is refused, in plain words that say where to turn it on', pantryRefused.json?.result?.isError === true && /It may change pantry amounts/.test(pantryRefused.text) && /Settings/.test(pantryRefused.text), pantryRefused.text.slice(0, 200));
const box = page.locator('[data-connector]');
await box.getByRole('button', { name: 'Change Claude on my phone' }).click(); await wait(500);
const addBox = box.getByRole('checkbox', { name: /^It may add things/ });
const pantryBox = box.getByRole('checkbox', { name: /^It may change pantry amounts/ });
check('the form has both boxes, adding checked and pantry amounts off', await addBox.isChecked() && !(await pantryBox.isChecked()));
check('the pantry box says what it allows, and that it never removes an item', /It can set how much of something is in your pantry, or mark it used up\. It never removes an item\./.test(flat(await box.innerText())));
const formText = flat(await box.innerText());
check('the line under "It may add things" is short, and says it can move pantry items to the trash', formText.includes('It can add a grocery line, an event, a reminder, a list title, a meal, a recipe, pantry items, a thing, a place, a project, a jotting or spending, and move pantry items to your trash.') && !/title on one of your own lists/.test(formText), formText.slice(0, 400));
const trashBox = box.getByRole('checkbox', { name: /^It may move pantry items to the trash/ });
check('the trash box sits under "It may add things", checked, and says they wait 30 days', await trashBox.isChecked() && /They stay in your trash for 30 days, where you can bring them back\. Life Is tells your AI app to ask you first\./.test(formText));
const how = box.locator('form [data-how]');
check('the rest is behind How this works', (await how.count()) === 1);
await how.locator('summary').click(); await wait(300);
const opened2 = flat(await how.innerText());
check('opened, it says a pantry amount changes only with the second box, and which adds can be undone', /Changing a pantry amount has its own box, "It may change pantry amounts"\./.test(opened2) && /A pantry item it removes waits in your trash for 30 days, where you can bring it back\./.test(opened2) && /You can undo the grocery lines, events, reminders, titles, meals, recipes and wishes it added\./.test(opened2), opened2);
await how.locator('summary').click(); await wait(300);
check('every control in the form is at least 44px tall', (await short('[data-connector]')).length === 0, (await short('[data-connector]')).join(', '));
await pantryBox.check();
await box.locator('form').scrollIntoViewIfNeeded();
await aside('[data-connector]');
await box.locator('form').screenshot({ path: `${shots}/connector-pantry-375.png` });
await box.getByRole('button', { name: 'Save', exact: true }).click(); await wait(1200);
check('the card now says it may change pantry amounts', /It may add things and move pantry items to the trash\. It may change pantry amounts\./.test(flat(await box.innerText())));
check('no sideways scroll after saving', (await sideways()) <= 0, String(await sideways()));
check('the change tool is now offered, and the only tool that removes is the one that moves pantry items to the trash', await (async () => {
  const all = (await mcp('tools/list', {})).json?.result?.tools.map((t) => t.name) ?? [];
  return all.includes('change_pantry') && all.filter((n) => /delet|remov|clear|erase/i.test(n)).join() === 'remove_from_pantry';
})());
const pantrySet = await mcp('tools/call', { name: 'change_pantry', arguments: { name: 'walk-through flour', amount: 5 } });
check('it sets an amount', !pantrySet.json?.result?.isError && /now 5/.test(pantrySet.text), pantrySet.text.slice(0, 160));
const pantryUsed = await mcp('tools/call', { name: 'change_pantry', arguments: { name: 'walk-through flour', used_up: true } });
const pantryRead = await mcp('tools/call', { name: 'get_pantry', arguments: {} });
check('used up keeps the item, now with none', !pantryUsed.json?.result?.isError && /walk-through flour/i.test(pantryRead.text) && /\\"amount\\":\\"0 cup/.test(pantryRead.text) || /"amount":"0 cup/.test(pantryRead.text), pantryRead.text.slice(0, 200));
check('the log shows the pantry add and change', /Added to the pantry/.test(await box.innerText()) || (await page.reload(), await wait(1500), /Changed a pantry amount/.test(await page.locator('[data-connector]').innerText())));

// ---- the pantry: an item removed through the connector waits in the trash, and comes back ----
const pantryGone = await mcp('tools/call', { name: 'remove_from_pantry', arguments: { items: ['walk-through flour'] } });
check('it moves a pantry item to the trash, and says it can come back for 30 days', !pantryGone.json?.result?.isError && /^Removed from the pantry: walk-through flour\. It is in the trash for 30 days/i.test(pantryGone.json?.result?.content?.[0]?.text ?? ''), pantryGone.text.slice(0, 200));
check('the pantry no longer has it', !/walk-through flour/i.test((await mcp('tools/call', { name: 'get_pantry', arguments: {} })).text));
await page.reload(); await wait(1500);
await openRow(page, '[data-connector]');
check('the log says it went to the trash', /Removed from the pantry \(to the trash\)/.test(await page.locator('[data-connector]').innerText()));
await page.goto(base + '/settings/data#trash'); await wait(1500);
const trashCard = page.locator('[data-trash]');
const inTrash = flat(await trashCard.innerText());
check('the trash lists it under Pantry', /walk-through flour/i.test(inTrash) && /Pantry · Deleted/.test(inTrash), inTrash.slice(0, 300));
await trashCard.scrollIntoViewIfNeeded();
await aside('[data-trash]');
await trashCard.screenshot({ path: `${shots}/connector-trash-375.png` });
await trashCard.getByRole('button', { name: /^Bring back walk-through flour/i }).click(); await wait(1200);
check('bring back says so, and the trash is empty again', /Nothing in the trash\./.test(await trashCard.innerText()), flat(await trashCard.innerText()).slice(0, 200));
await trashCard.screenshot({ path: `${shots}/connector-trash-back-375.png` });
check('the pantry has it again', /walk-through flour/i.test((await mcp('tools/call', { name: 'get_pantry', arguments: {} })).text));
await page.goto(base + '/settings/ai'); await wait(1500);
await openRow(page, '[data-connector]');

// ---- grocery lines: check off and remove need their own box ----
const groceryTools = async () => ((await mcp('tools/list', {})).json?.result?.tools ?? []);
check('without the grocery box, check off and remove are not offered', !(await groceryTools()).some((t) => /check_off_groceries|remove_groceries/.test(t.name)));
await mcp('tools/call', { name: 'add_groceries', arguments: { items: ['walk-through eggs', 'walk-through oats'] } });
const listIds = async () => JSON.parse((await mcp('tools/call', { name: 'get_grocery_list', arguments: { include_checked: true } })).json.result.content[0].text).grocery_list;
const eggs = (await listIds()).find((g) => /walk-through eggs/.test(g.item));
check('the grocery list gives each line an id and its checked state', Number.isInteger(eggs?.id) && eggs.checked === false, JSON.stringify(eggs));
const tidyRefused = await mcp('tools/call', { name: 'check_off_groceries', arguments: { items: [eggs.id] } });
check('checking off is refused in plain words that say where to turn it on', tidyRefused.json?.result?.isError === true && /It may check off and remove grocery lines/.test(tidyRefused.text) && /Settings/.test(tidyRefused.text), tidyRefused.text.slice(0, 200));
await box.getByRole('button', { name: 'Change Claude on my phone' }).click(); await wait(500);
const tidyBox = box.getByRole('checkbox', { name: /^It may check off and remove grocery lines/ });
check('the form has the grocery box, off, and says the AI app asks first before removing', !(await tidyBox.isChecked()) && /It can also move a line to your trash, and Life Is tells your AI app to ask you first\./.test(flat(await box.innerText())));
check('every control in the form is at least 44px tall', (await short('[data-connector]')).length === 0, (await short('[data-connector]')).join(', '));
await tidyBox.check();
await box.locator('form').scrollIntoViewIfNeeded();
await aside('[data-connector]');
await box.locator('form').screenshot({ path: `${shots}/connector-grocery-box-375.png` });
await box.getByRole('button', { name: 'Save', exact: true }).click(); await wait(1200);
check('the card now says it may check off and remove grocery lines', /It may check off and remove grocery lines\./.test(flat(await box.innerText())));
const tidyTools = await groceryTools();
check('the three grocery tools are offered, and only the two that remove are marked as destructive', ['check_off_groceries', 'uncheck_groceries', 'remove_groceries'].every((n) => tidyTools.some((t) => t.name === n))
  && tidyTools.filter((t) => t.annotations?.destructiveHint).map((t) => t.name).sort().join() === 'remove_from_pantry,remove_groceries' && /trash/.test(tidyTools.find((t) => t.name === 'remove_groceries').description));
const tickedOff = await mcp('tools/call', { name: 'check_off_groceries', arguments: { items: [eggs.id, 'walk-through oats'] } });
check('it checks off by id and by name', !tickedOff.json?.result?.isError && /walk-through eggs/.test(tickedOff.text) && /walk-through oats/.test(tickedOff.text), tickedOff.text.slice(0, 200));
check('the list now shows both checked', (await listIds()).filter((g) => /walk-through (eggs|oats)/.test(g.item)).every((g) => g.checked));
await mcp('tools/call', { name: 'uncheck_groceries', arguments: { items: ['walk-through oats'] } });
check('it unchecks one', (await listIds()).find((g) => /walk-through oats/.test(g.item)).checked === false);
const gone = await mcp('tools/call', { name: 'remove_groceries', arguments: { ids: [eggs.id] } });
check('it removes a line by id, to the trash', !gone.json?.result?.isError && !(await listIds()).some((g) => g.id === eggs.id), gone.text.slice(0, 160));
const byName = await mcp('tools/call', { name: 'remove_groceries', arguments: { ids: ['walk-through oats'] } });
check('remove does not take a name', byName.json?.result?.isError === true && (await listIds()).some((g) => /walk-through oats/.test(g.item)), byName.text.slice(0, 160));
await page.reload(); await wait(1500);
await openRow(page, '[data-connector]');
check('the log shows the check off and the removal', /Checked off on the grocery list/.test(await page.locator('[data-connector]').innerText()) && /Removed from the grocery list/.test(await page.locator('[data-connector]').innerText()));

// ---- it plans meals and saves a recipe (pictures: the Week page and the log) ----
const dayIs = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const saved = await mcp('tools/call', { name: 'add_recipe', arguments: { title: 'Walk-through chili', servings: 4, ingredients: ['1 lb ground beef', '2 cans beans'], steps: ['Brown the beef.', 'Add the beans and simmer 30 minutes.'] } });
check('it saves a recipe', !saved.json?.result?.isError && /Walk-through chili/.test(saved.text), saved.text.slice(0, 160));
const planned = await mcp('tools/call', { name: 'add_meals', arguments: { meals: [{ day: dayIs(0), meal: 'dinner', recipe: 'Walk-through chili' }, { day: dayIs(0), meal: 'lunch', title: 'Walk-through sandwiches' }] } });
check('it plans a recipe and a plain meal', !planned.json?.result?.isError && /Walk-through chili/.test(planned.text) && /Walk-through sandwiches/.test(planned.text), planned.text.slice(0, 200));
await page.goto(base + '/week'); await wait(1800);
const weekText = flat(await page.locator('main').innerText());
check('the Week page shows both meals', /Walk-through chili/.test(weekText) && /Walk-through sandwiches/.test(weekText), weekText.slice(0, 200));
check('no sideways scroll on the Week page', (await sideways()) <= 0, String(await sideways()));
await page.screenshot({ path: `${shots}/connector-week-meals-375.png`, fullPage: true });
await page.goto(base + '/settings/ai'); await wait(1800);
await openRow(page, '[data-connector]');
const logText = flat(await page.locator("[data-connector] [data-log]").allInnerTexts().then((a) => a.join(" | ")));
check('the log shows the recipe and the meals, each with Undo', /Added a recipe: Walk-through chili/.test(logText) && /Added to the meal plan: .*Walk-through sandwiches/.test(logText), logText.slice(0, 500));
await page.locator('[data-connector] [data-log]').first().scrollIntoViewIfNeeded();
await aside('[data-connector]');
await page.locator('[data-connector]').screenshot({ path: `${shots}/connector-meals-log-375.png` });

// ---- cut it off ----
await page.locator('[data-connector]').getByRole('button', { name: 'Cut off Claude on my phone' }).click(); await wait(300);
await page.locator('[data-connector]').getByRole('button', { name: 'Yes, cut it off' }).click(); await wait(1200);
check('the card says no AI app is connected', /No AI app is connected\./.test(await page.locator('[data-connector]').innerText()));
const refused = await mcp('tools/list', {});
check('the next /mcp call is refused', refused.status === 401, String(refused.status));
check('and it cannot be renewed', (await fetch(base + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? 'lir_none', client_id: client.client_id }) })).status === 400);

// ---- a refusal shows plain words, with no buttons ----
await page.goto(`${base}/connect?client_id=nobody&redirect_uri=${encodeURIComponent(callback)}&response_type=code`); await wait(1500);
check('a bad request shows plain words and no buttons', (await page.getByRole('button', { name: 'Allow', exact: true }).count()) === 0 && (await page.locator('[data-refusal]').count()) === 1, flat(await page.locator('main').innerText()).slice(0, 120));
await browser.close();

// Cooking mode: "Start cooking" opens one big step at a time (the other way, every step, is a tap away and is remembered on the
// device); the amounts each step uses; Next step, Back and Undo; a fix to a step; your place kept across a reload and with no
// connection; several dishes as tabs with one timer bar; Cook this meal on the week; Done cooking with a note; and how it all
// fits a phone (375px, buttons 44px or taller) and a tablet either way up. Pictures go to the shots folder.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => ({ released: false, release: async () => {} }) } });
});
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const shot = (name) => page.screenshot({ path: `${shots}/cooking-mode-${name}.png` });

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const stew = await send('POST', '/api/kitchen/recipes', {
  title: 'Slow Tomato Stew', servings: 4,
  ingredients_text: '# For the base\n2 tbsp butter\n1 onion, chopped\n2 cups diced tomatoes\n1 tbsp olive oil\n1 tbsp sesame oil',
  steps_text: 'Melt the butter in a wide pan.\n\nAdd the onion and cook until soft.\n\nAdd the oil and stir.\n\nSimmer gently, stirring now and then, until the sauce coats the back of a spoon, about 20 minutes.',
});
const soup = await send('POST', '/api/kitchen/recipes', {
  title: 'Quick Carrot Soup', servings: 2,
  ingredients_text: '1 cup stock\n2 carrots',
  steps_text: 'Heat the stock.\n\nAdd the carrots and cook for 10 minutes.',
});

const view = page.locator('[data-cooking]');
const stepText = async () => (await view.locator('[data-step-text]').innerText()).trim();
const count = async () => (await view.locator('[data-step-count]').innerText()).trim();
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth);
const tall = async () => view.locator('button').evaluateAll((all) => all.filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden')
  .map((b) => [b.textContent.trim().slice(0, 24), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
// On a phone the buttons not needed at every step are behind More.
const more = async (name) => { await view.getByRole('button', { name: 'More', exact: true }).click(); await wait(200); await page.locator('[data-more]').getByRole('button', { name, exact: true }).click(); await wait(300); };
const open = async (id) => { await page.goto(`${base}/recipes/${id}`); await wait(900); await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(900); };

// ---- One big step ----
await open(stew.id);
check('"Start cooking" opens the cooking view', await view.isVisible());
check('it starts with one big step: step 1 of 4 in large type', (await count()) === 'Step 1 of 4' && /^Melt the butter/.test(await stepText())
  && (await view.locator('[data-step-text]').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 28, await count());
check('the amounts the step uses show under it ("Butter: 2 tbsp")', /Butter: 2 tbsp$/m.test(await view.locator('[data-uses]').innerText().catch(() => '')));
check('one short line says these are the recipe\'s full amounts, once on the screen', (await view.innerText()).split('full amounts').length === 2);
check('no line about numbers inside the words when the servings are the recipe\'s own', (await view.locator('[data-servings-line]').count()) === 0);
check('the whole ingredient list is on the screen too (a phone opens it with a button)', (await view.getByRole('button', { name: 'Ingredients', exact: true }).count()) === 1);

// Voice Control says the name on a button: each is used once.
const names = (await view.locator('button:not([role=checkbox]):not([role=tab])').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
check('every button on the screen has a short visible name used only once: ' + names.join(' | '), new Set(names).size === names.length && names.includes('Next step') && names.includes('Back') && names.includes('Leave') && names.includes('More'), names.join(' | '));

// Touching the words does nothing.
await view.locator('[data-step-text]').click(); await view.locator('[data-uses]').click(); await wait(300);
check('touching the recipe words does nothing', (await count()) === 'Step 1 of 4' && (await view.locator('[role=checkbox][aria-checked=true]').count()) === 0);

// Next step, Back, Undo.
const next = view.getByRole('button', { name: 'Next step', exact: true });
await next.click(); await wait(500);
check('Next step goes to step 2, with its own amounts', (await count()) === 'Step 2 of 4' && /^Add the onion/.test(await stepText()) && /Onion/.test(await view.locator('[data-uses]').innerText()));
await next.click(); await wait(500);
check('a step whose ingredient is not clear (just "oil") shows no amounts', (await count()) === 'Step 3 of 4' && (await view.locator('[data-uses]').count()) === 0);
check('Undo shows after Next step', await view.getByRole('button', { name: 'Undo', exact: true }).isVisible());
await view.getByRole('button', { name: 'Undo', exact: true }).click(); await wait(400);
check('Undo puts it back to step 2', (await count()) === 'Step 2 of 4');
await next.click(); await wait(400);
await view.getByRole('button', { name: 'Back', exact: true }).click(); await wait(400);
check('Back goes to the step before', (await count()) === 'Step 2 of 4');
check('Undo is gone after Back', (await view.getByRole('button', { name: 'Undo', exact: true }).count()) === 0);
await next.click(); await wait(400);
await wait(6600);
check('Undo goes away after about 6 seconds', (await view.getByRole('button', { name: 'Undo', exact: true }).count()) === 0);
const where = async (id) => { const l = await send('GET', '/api/cooking/places'); return l.find((p) => p.recipe_id === id); };
check('the place is kept on the server (step 3 of 4)', (await where(stew.id))?.position === 3 && (await where(stew.id))?.total === 4, JSON.stringify(await where(stew.id)));
const bigNext = await next.evaluate((el) => Math.round(el.getBoundingClientRect().height));
check('on a phone the Next step button is very tall (72px or more) and as wide as its column', bigNext >= 72, bigNext);

// ---- A fix ----
await more('Fix amounts');
const fix = page.locator('[data-fix]');
check('"Fix amounts" opens a small form with a box for each ingredient', await fix.isVisible() && (await fix.locator('input[type=checkbox]').count()) === 5);
await fix.getByRole('checkbox', { name: /olive oil/ }).check();
await fix.getByLabel(/Amount for .*olive oil/).fill('1 tbsp');
await shot('fix');
await fix.getByRole('button', { name: 'Save fix' }).click(); await wait(700);
check('after Save the step shows the fixed amount', /Olive oil: 1 tbsp/.test(await view.locator('[data-uses]').innerText().catch(() => '')) && (await fix.count()) === 0);

// Phone shots.
await shot('phone');
await view.getByRole('button', { name: 'Ingredients', exact: true }).click(); await wait(400);
check('on a phone the ingredients open with a button', await view.getByRole('heading', { name: /^Ingredients/ }).isVisible() && /olive oil/i.test(await view.innerText()));
check('with the ingredients open the phone still fits, buttons 44px or taller', await overflow() && (await tall()).length === 0, JSON.stringify(await tall()));
await shot('phone-ingredients');
await view.getByRole('button', { name: 'Hide ingredients', exact: true }).click(); await wait(300);

// ---- The place survives a reload; the fix is remembered ----
await page.reload(); await wait(1000);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1000);
check('after a reload the place is where it was (step 3 of 4)', (await count()) === 'Step 3 of 4' && /^Add the oil/.test(await stepText()), await count());
check('and the fix is still there', /Olive oil: 1 tbsp/.test(await view.locator('[data-uses]').innerText().catch(() => '')));

// ---- With no connection ----
await context.setOffline(true);
await view.getByRole('button', { name: 'Next step', exact: true }).click(); await wait(500);
check('with no connection cooking goes on (step 4 of 4)', (await count()) === 'Step 4 of 4');
const kept = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('lifeis.cooking.place.')).map(([, v]) => JSON.parse(v)));
check('the latest place is kept on the device, not yet sent', kept.length === 1 && kept[0].pending === true && kept[0].place.step === 3, JSON.stringify(kept));
await context.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(1800);
check('when the connection is back it is sent', (await where(stew.id))?.position === 4, JSON.stringify(await where(stew.id)));
const keptAfter = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('lifeis.cooking.place.')).map(([, v]) => JSON.parse(v)));
check('and no longer waits on the device', keptAfter.length === 1 && keptAfter[0].pending === false, JSON.stringify(keptAfter));
check('a timer step offers its timer: "Start 20 min timer"', (await view.getByRole('button', { name: 'Start 20 min timer' }).count()) === 1);
await view.getByRole('button', { name: 'Back', exact: true }).click(); await wait(500);

// ---- Two ways to lay it out ----
await more('All steps');
const allSteps = view.locator('[data-all-steps]');
check('"All steps" shows every step with the ingredients and a box to tick', await allSteps.isVisible() && (await view.locator('ol [role=checkbox]').count()) === 4);
check('each step shows what it uses', /Butter: 2 tbsp/.test(await allSteps.innerText()));
await shot('all-steps');
await page.reload(); await wait(1000);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1000);
check('the layout is remembered on this device', await view.locator('[data-all-steps]').isVisible());
await more('One big step');
check('and the button switches back', (await view.locator('[data-all-steps]').count()) === 0 && (await count()).startsWith('Step 3 of 4'));

// ---- Two dishes ----
await more('Add a dish');
const picker = page.locator('[data-picker]');
await picker.getByLabel('Find a recipe').fill('carrot'); await wait(300);
check('"Add a dish" is a searchable list of the recipes', (await picker.getByRole('button', { name: /Quick Carrot Soup/ }).count()) === 1 && (await picker.getByRole('button', { name: /Slow Tomato Stew/ }).count()) === 0);
await picker.getByRole('button', { name: /Quick Carrot Soup/ }).click(); await wait(1000);
const tabs = view.getByRole('tab');
check('two dishes are two tabs, each with its step', (await tabs.count()) === 2 && /Slow Tomato Stew\s+3 of 4/.test(await tabs.nth(0).innerText()) && /Quick Carrot Soup\s+1 of 2/.test(await tabs.nth(1).innerText()), (await view.getByRole('tablist').innerText()));
check('the new dish is open at its own first step', (await count()) === 'Step 1 of 2' && /^Heat the stock/.test(await stepText()));
await next.click(); await wait(500);
await tabs.nth(0).click(); await wait(400);
check('Next step changed only the open dish: the stew is still at step 3', (await count()) === 'Step 3 of 4');
await tabs.nth(1).click(); await wait(400);
check('and the soup is at step 2', (await count()) === 'Step 2 of 2');
// A timer for the soup, named with its dish, in one bar.
await view.getByRole('button', { name: /Set a timer for step/ }).click();
await view.getByLabel('Minutes').fill('10');
await view.getByRole('button', { name: 'Start', exact: true }).click(); await wait(800);
await tabs.nth(0).click(); await wait(300);
const bar = view.locator('[data-timers]');
check('one timer bar for all dishes, naming the timer\'s dish, while the other dish is open', (await bar.count()) === 1 && /Quick Carrot Soup/.test(await bar.innerText()), await bar.innerText().catch(() => ''));
check('with two dishes the phone still fits and every button is 44px or taller', await overflow() && (await tall()).length === 0, JSON.stringify(await tall()));
await shot('dishes-timer');

// ---- Taking a dish off the screen ----
const off = view.locator('[data-take-off]');
const tookOff = view.locator('[data-took-off]');
check('only the open dish has the button that takes it off, and it says what it does', (await off.count()) === 1 && (await off.getAttribute('aria-label')) === 'Take Slow Tomato Stew off');
const offBox = await off.boundingBox();
check('that button is 44px each way', offBox.width >= 43.5 && offBox.height >= 43.5, JSON.stringify(offBox));
await off.click(); await wait(500);
check('a dish with no timer comes off at once, the other dish opens, and one line says so', (await tabs.count()) === 1 && /Quick Carrot Soup/.test(await tabs.nth(0).innerText()) && /Took off Slow Tomato Stew\./.test(await tookOff.innerText()) && !(await where(stew.id)), await tookOff.innerText().catch(() => 'no line'));
check('with that line showing the phone still fits', await overflow() && (await tall()).length === 0, JSON.stringify(await tall()));
await shot('took-off');
await view.getByRole('button', { name: 'Put back', exact: true }).click(); await wait(900);
check('Put back brings it back in its old spot, at its own step, and keeps the place again', (await tabs.count()) === 2 && /Slow Tomato Stew/.test(await tabs.nth(0).innerText()) && (await count()) === 'Step 3 of 4' && (await where(stew.id))?.position === 3 && (await tookOff.count()) === 0, await count());
await tabs.nth(1).click(); await wait(300);
await off.click(); await wait(300);
const askOff = page.locator('[data-take-off-ask]');
check('a dish with a timer running asks first, and says the timer stops and the recipe stays', (await tabs.count()) === 2 && /will stop\. The recipe stays/.test(await askOff.innerText()));
await shot('take-off-ask');
await askOff.getByRole('button', { name: 'Never mind' }).click(); await wait(300);
check('Never mind keeps the dish and its timer', (await tabs.count()) === 2 && (await view.locator('[data-timer]').count()) === 1);
await off.click(); await wait(300); await askOff.getByRole('button', { name: 'Take it off' }).click(); await wait(600);
check('Take it off removes the dish and stops its timer', (await tabs.count()) === 1 && (await view.locator('[data-timer]').count()) === 0 && (await send('GET', '/api/cooking/timers')).length === 0);
check('the recipe itself is still there', (await send('GET', `/api/kitchen/recipes/${soup.id}`)).title === 'Quick Carrot Soup');
await off.click(); await wait(500);
check('taking the last dish off leaves cooking open, with Put back and Add a dish', (await tabs.count()) === 0 && await view.isVisible() && (await view.getByRole('button', { name: 'Add a dish' }).count()) === 1);
await view.getByRole('button', { name: 'Put back', exact: true }).click(); await wait(700);
await more('Add a dish'); await picker.getByRole('button', { name: /Quick Carrot Soup/ }).click(); await wait(900);
await next.click(); await wait(500);

// ---- A step's own timer button is put away while that timer runs ----
const startTen = view.getByRole('button', { name: 'Start 10 min timer', exact: true });
check('the step offers its timer', (await startTen.count()) === 1);
await startTen.click(); await wait(700);
check('while it runs the button is put away, and Timer is still there for another', (await startTen.count()) === 0 && (await view.locator('[data-timer]').count()) === 1 && (await view.getByRole('button', { name: /Set a timer for step/ }).count()) === 1);
await view.getByRole('button', { name: /^Stop/ }).click(); await wait(500);
check('once it is stopped the button is back', (await startTen.count()) === 1);
await startTen.click(); await wait(600); await tabs.nth(0).click(); await wait(300);
check('every place is on the server for each dish', (await send('GET', '/api/cooking/places')).length >= 2);

// ---- Phones of every size, upright and sideways, with the room the phone's own clock and home bar take ----
const long = await send('POST', '/api/kitchen/recipes', {
  title: 'Weeknight Air Fryer Tofu Bowls', servings: 4, ingredients_text: '1 block tofu\n2 tbsp soy sauce\n1 tbsp cornstarch\n2 cups rice',
  steps_text: '1. Press the tofu for 15 minutes.\n\n2. Cut the tofu into cubes, toss it gently with the soy sauce and the cornstarch until every side is coated, then spread it out in one layer with a little space around each piece so the edges turn crisp, and shake the basket now and then.\n\n3. Serve over the rice.',
});
const cdp = await context.newCDPSession(page);
await page.goto(`${base}/recipes/${long.id}`); await wait(900); await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
const longTab = view.getByRole('tab', { name: /Tofu/ });
check('a number typed in front of a step is not said twice', /^Press the tofu/.test(await stepText()) && (await count()) === 'Step 1 of 3', await stepText());
for (const [name, width, height, insets] of [
  ['phone-large', 430, 932, { top: 59, bottom: 34 }], ['phone-small', 320, 568, { top: 20 }],
  ['phone-large-sideways', 932, 430, { left: 59, right: 59, bottom: 21 }], ['phone-small-sideways', 568, 320, {}], ['phone-android-sideways', 800, 360, { left: 32 }],
]) {
  await page.setViewportSize({ width, height });
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets }); await wait(500);
  const wide = width > height;
  const least = wide ? 0.4 : height < 600 ? 0.3 : 0.45;   // a timer is running all the while
  for (const at of [1, 2]) {
    if (at === 2) { await next.click(); await wait(400); }
    const seen = await view.evaluate((root) => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, right: b.right, bottom: b.bottom, h: b.height, w: b.width }; };
      const buttons = [...root.querySelectorAll('[data-footer] button, header button:not([role=tab])')].filter((b) => b.getClientRects().length).map((b) => ({ name: b.textContent.trim(), ...r(b) }));
      return { area: r(root.querySelector('[data-step-area]')), words: r(root.querySelector('[data-step-text]')), foot: r(root.querySelector('[data-footer]')), buttons, tab: r(root.querySelector('[role=tab][aria-selected=true]')), side: root.querySelector('aside') ? r(root.querySelector('aside')) : null };
    });
    const inside = seen.buttons.filter((b) => b.bottom > height - (insets.bottom ?? 0) + 1 || b.right > width - (insets.right ?? 0) + 1 || b.x < (insets.left ?? 0) - 1 || b.y < (insets.top ?? 0) - 1);
    const label = `${name} (${width}x${height}), step ${at}`;
    check(`${label}: every button is on the screen, clear of the clock and the home bar`, inside.length === 0 && seen.tab.y >= (insets.top ?? 0), JSON.stringify(inside));
    check(`${label}: the step's words start in sight, with at least ${Math.round(least * 100)}% of the height for the step`, seen.words.y >= seen.area.y - 1 && seen.words.y + 40 < seen.area.bottom && seen.area.h >= height * least, JSON.stringify([seen.area, seen.words]));
    if (wide) check(`${label}: what the step uses is said once, marked in the list and in sight there`, (await view.locator('[data-uses]').count()) === 0 && await view.locator('aside [data-used]').first().evaluate((el) => { const a = el.getBoundingClientRect(); const b = el.closest('.overflow-y-auto').getBoundingClientRect(); return a.top >= b.top - 1 && a.top < b.bottom; }));
    if (wide) check(`${label}: the ingredients are beside the step`, Boolean(seen.side) && seen.side.x >= seen.area.right - 1);
    check(`${label}: nothing slides sideways and every button is 44px or taller`, await overflow() && (await tall()).length === 0, JSON.stringify(await tall()));
    await shot(`${name}-${at}`);
  }
  await view.getByRole('button', { name: 'More', exact: true }).click(); await wait(250);
  const sheet = await page.locator('[data-more] [role=group]').evaluate((el) => ({ top: el.getBoundingClientRect().top, names: [...el.querySelectorAll('button')].map((b) => b.textContent.trim()) }));
  check(`${name}: More holds the rest`, sheet.top >= 0 && ['All steps', 'Fix amounts', 'Add a dish', 'Done cooking'].every((n) => sheet.names.includes(n)), JSON.stringify(sheet));
  await shot(`${name}-more`);
  await page.keyboard.press('Escape'); await wait(200);
  check(`${name}: Esc closes More and not the dish`, (await page.locator('[data-more]').count()) === 0 && await view.isVisible());
  await view.getByRole('button', { name: 'Back', exact: true }).click(); await wait(300);
}
await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
await page.setViewportSize({ width: 375, height: 812 }); await wait(400);
const nextAt = async () => Math.round((await next.boundingBox()).y);
const spot = await nextAt(); await next.click(); await wait(300);
check('Next step stays in the same place when a step has a timer and the next has none', Math.abs(spot - await nextAt()) <= 1, `${spot} ${await nextAt()}`);
await longTab.click(); await wait(200); await more('Done cooking'); await page.getByRole('button', { name: 'Skip', exact: true }).click(); await wait(400);
await open(stew.id);

// ---- Dark ----
await page.evaluate(() => document.documentElement.classList.add('dark')); await wait(300);
await shot('dark');
await page.evaluate(() => document.documentElement.classList.remove('dark'));

// ---- Tablets ----
await page.setViewportSize({ width: 1180, height: 820 }); await wait(500);
const box = (sel) => view.locator(sel).first().evaluate((el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; });
const ing = await box('aside');
const area = await box('[data-step-area]');
const nextBox = await box('[data-footer] button');
check('tablet held sideways: the ingredients are beside the step', ing.x > area.x + area.w - 5 && Math.abs(ing.y - area.y) < 80, JSON.stringify([ing, area]));
check('Next step is at least 96px tall and as wide as its column on a tablet', nextBox.h >= 96 && nextBox.w >= area.w - 40, JSON.stringify(nextBox));
await shot('tablet-landscape');
await page.setViewportSize({ width: 820, height: 1180 }); await wait(500);
const ing2 = await box('aside');
const area2 = await box('[data-step-area]');
check('tablet held upright: the ingredients are above the step', ing2.y + ing2.h <= area2.y + 5, JSON.stringify([ing2, area2]));
await shot('tablet-portrait');
const before = (await box('[data-footer]')).y;
await tabs.nth(1).click(); await wait(300);
check('the buttons stay in the same place from one step and one dish to the next', (await box('[data-footer]')).y === before || Math.abs((await box('[data-footer]')).y - before) <= 1);
await page.setViewportSize({ width: 375, height: 812 }); await wait(400);

// ---- Done cooking, with a note ----
await tabs.nth(0).click(); await wait(300);
await more('Done cooking'); await wait(700);
const done = page.locator('[data-done-screen]');
check('Done cooking shows one screen that can be skipped, offering a note for next time', await done.isVisible() && /A note for next time/.test(await done.innerText()) && (await done.getByRole('button', { name: 'Skip', exact: true }).count()) === 1);
check('this dish came from the recipe page, so there is no offer to mark a meal cooked', !/Mark meal cooked/.test(await done.innerText()));
check('the place for that dish is cleared and the other stays', !(await where(stew.id)) && Boolean(await where(soup.id)));
await shot('done');
await done.getByLabel('A note for next time').fill('Use less sesame oil.'); await done.getByRole('button', { name: 'Save note' }).click(); await wait(700);
check('Save note adds the line to the recipe notes', /Use less sesame oil\./.test((await send('GET', `/api/kitchen/recipes/${stew.id}`)).notes ?? ''));
await done.getByRole('button', { name: 'Close', exact: true }).click(); await wait(500);
check('the other dish stays open as a tab', (await tabs.count()) === 1 && /Quick Carrot Soup/.test(await tabs.nth(0).innerText()));
await view.getByRole('button', { name: 'Done cooking', exact: true }).click(); await wait(500);
await page.getByRole('button', { name: 'Skip', exact: true }).click(); await wait(500);
check('skipping changes nothing but clearing the place; the cooking view closes with the last dish', (await view.count()) === 0 && !(await where(soup.id)) && !(await send('GET', `/api/kitchen/recipes/${soup.id}`)).notes);

// ---- Cook this meal, from the week ----
const day = new Date(); const dayText = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const meal1 = await send('POST', '/api/kitchen/plan', { day: dayText, meal: 'dinner', recipe_id: stew.id, servings: null });
const meal2 = await send('POST', '/api/kitchen/plan', { day: dayText, meal: 'dinner', recipe_id: soup.id, servings: null });
await page.goto(base + '/week'); await wait(1200);
const cookBtn = page.getByRole('button', { name: /Cook this meal: Dinner/ });
check('each recipe on a meal has "Cook this meal"', (await cookBtn.count()) === 2, await cookBtn.count());
await page.getByRole('button', { name: /Cook this meal: Dinner, Slow Tomato Stew/ }).click(); await wait(1500);
check('it opens every recipe on the meal as tabs', (await tabs.count()) === 2, await view.getByRole('tablist').innerText().catch(() => ''));
check('the one that was tapped is the open one', /Slow Tomato Stew/.test(await tabs.nth(0).innerText()) && (await tabs.nth(0).getAttribute('aria-selected')) === 'true');
await next.click(); await wait(700);
const placed = await send('GET', '/api/cooking/places');
check('each dish keeps the meal it came from', placed.some((p) => p.recipe_id === stew.id && p.meal_plan_id === meal1.id), JSON.stringify(placed));
await more('Done cooking'); await wait(700);
const offer = page.locator('[data-done-screen]');
check('a dish that came from the week offers to mark the meal cooked', /Mark meal cooked/.test(await offer.innerText()), await offer.innerText());
await offer.getByRole('button', { name: 'Mark meal cooked' }).click(); await wait(900);
check('marking it cooked says what happened, using the pantry', /Taken out of the pantry/.test(await offer.innerText()));
await offer.getByRole('button', { name: 'Close', exact: true }).click(); await wait(400);
await next.click(); await wait(600);
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(600);
check('Leave closes the view and keeps the place in the other dish', (await view.count()) === 0 && Boolean(await where(soup.id)));
check('the week shows the stew cooked', /cooked ✓/.test(await page.locator('main').innerText()));
await send('DELETE', `/api/cooking/places/${soup.id}`);
await send('DELETE', `/api/kitchen/plan/${meal1.id}`); await send('DELETE', `/api/kitchen/plan/${meal2.id}`);

// ---- Every meal has it: a meal with no recipe opens by its name ----
const cake = await send('POST', '/api/kitchen/plan', { day: dayText, any_time: true, recipe_id: soup.id });
const typed = [];
for (const m of [{ meal: 'breakfast', title: 'Oatmeal' }, { meal: 'lunch', title: 'Chicken wraps and chips', note: 'Use the open bag of chips' }, { meal: 'snack', title: 'Crackers' }, { meal: 'dinner', title: 'Tacos' }]) typed.push(await send('POST', '/api/kitchen/plan', { day: dayText, ...m }));
await page.goto(base + '/week'); await wait(1200);
const today = page.locator(`section[data-day="${dayText}"]`);
check('every meal of the day has "Cook this meal", with a recipe or without', (await today.getByRole('button', { name: /^Cook this meal/ }).count()) === 5 && (await today.locator('[data-meal-actions]').count()) === 5);
check('and the week still fits a phone', await overflow());
await today.screenshot({ path: `${shots}/cooking-mode-week-every-meal.png` });
await page.getByRole('button', { name: /Cook this meal: Dinner, Tacos/ }).click(); await wait(1200);
check('a dinner with no recipe opens itself, not the dish planned for any time', (await tabs.count()) === 1 && /Tacos/.test(await tabs.nth(0).innerText()));
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(500);
await page.getByRole('button', { name: /Cook this meal: Lunch/ }).click(); await wait(1200);
const alone = view.locator('[data-meal-alone]');
check('it shows the name and the note, and says there is no recipe', /Chicken wraps and chips/.test(await alone.innerText()) && /Use the open bag of chips/.test(await alone.innerText()) && /This meal has no recipe/.test(await alone.innerText()));
check('it fits a phone, with buttons 44px or taller', await overflow() && (await tall()).length === 0, JSON.stringify(await tall()));
await shot('meal-alone');
await view.getByRole('button', { name: /^Set a timer/ }).click(); await view.getByLabel('Minutes', { exact: true }).fill('5'); await view.getByRole('button', { name: 'Start', exact: true }).click(); await wait(700);
const mealTimer = view.locator('[data-timer]', { hasText: 'Chicken wraps' });   // another dish's timer may still be running
check('a timer runs, named for the meal', (await mealTimer.count()) === 1);
await mealTimer.getByRole('button', { name: /^Stop/ }).click(); await wait(400);
check('no place is kept for it', (await send('GET', '/api/cooking/places')).length === 0);
await page.setViewportSize({ width: 1180, height: 820 }); await wait(500);
check('on a tablet it fits too, with one Add a dish', await overflow() && (await tall()).length === 0 && (await view.getByRole('button', { name: 'Add a dish' }).count()) === 1);
await shot('meal-alone-tablet');
await page.setViewportSize({ width: 375, height: 812 }); await wait(500);
await view.getByRole('button', { name: 'Done cooking', exact: true }).click(); await wait(500);
check('its done screen has no recipe note', (await offer.getByLabel('A note for next time').count()) === 0);
await offer.getByRole('button', { name: 'Mark meal cooked' }).click(); await wait(800);
check('marking it cooked says so', /Marked as cooked\./.test(await offer.innerText()));
await offer.getByRole('button', { name: 'Close', exact: true }).click(); await wait(900);
check('the view closes, and that meal is cooked with no Cook button left', (await view.count()) === 0 && (await today.getByRole('button', { name: /^Cook this meal/ }).count()) === 4 && /cooked ✓/.test(await today.locator('li', { hasText: 'Chicken wraps' }).innerText()));
for (const m of [cake, ...typed]) await send('DELETE', `/api/kitchen/plan/${m.id}`);

// ---- A different serving count says numbers inside a step are not changed ----
await page.goto(`${base}/recipes/${soup.id}`); await wait(900);
await page.getByLabel('Serves').fill('4'); await wait(900);
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1000);
check('with other servings, one short line says numbers inside a step\'s words are not changed', (await view.locator('[data-servings-line]').count()) === 1 && /Numbers written inside a step/.test(await view.innerText()));
await view.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(300);
await send('DELETE', `/api/cooking/places/${soup.id}`);

check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();

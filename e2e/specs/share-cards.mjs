// Messages cards on the iPhone, from the pages' side. There is no iPhone here: the page is handed a stand-in
// (window.lifeisTryShare) that keeps the picture it is given, the way the phone's shared space would. This checks the
// page's side only: that nothing is written while the switch is off, that Settings says what is copied before the
// switch is turned on, what the picture holds, that turning the switch off or signing out clears it, and that an event
// marked "just me" is never copied; that a picture left from before is deleted when the signed-out screen shows and when
// the app starts with the switch off; that the cover (Hide now, as the hosted app has it: there is no phone-only app
// here) deletes it and nothing is written while covered; that an action whose request fails is kept and tried again on
// the next pass, applied once; and that a meal title over 40 characters is refused. The Messages app and the iPhone's
// own code are not run here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const standIns = () => {
  // `queue` is what the Messages app would have left under "shareActions"; takeActions hands it over and empties it, and clear() empties it too.
  const space = { picture: null, writes: 0, clears: 0, queue: [], takes: 0 };
  // A picture a walk-through left in sessionStorage is "still in the shared space" when the page starts again.
  let seeded = false;
  try { const left = sessionStorage.getItem('playLeft'); if (left) { space.picture = left; seeded = true; } } catch { /* none */ }
  window.lifeisTryShare = {
    setPicture: async ({ picture }) => { space.picture = picture; space.writes += 1; },
    clear: async () => { space.picture = null; space.queue = []; space.clears += 1; try { sessionStorage.removeItem('playLeft'); } catch { /* none */ } },
    status: async () => ({ available: true }),
    takeActions: async () => { space.takes += 1; const actions = space.queue; space.queue = []; return { actions }; },
  };
  window.playShare = {
    writes: () => space.writes, clears: () => space.clears, picture: () => (space.picture ? JSON.parse(space.picture) : null), has: () => space.picture !== null,
    push: (action) => { space.queue.push(action); }, pending: () => space.queue.length, takes: () => space.takes, seeded,
  };
};
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(standIns);
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
// Every request that could change the plan or the grocery list (anything but a read).
const changes = [];
page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/kitchen\/(plan|grocery)/.test(r.url())) changes.push(`${r.method()} ${new URL(r.url()).pathname}`); });
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const picture = () => page.evaluate(() => window.playShare.picture());
const has = () => page.evaluate(() => window.playShare.has());
const writes = () => page.evaluate(() => window.playShare.writes());
const dayOf = (plus) => { const d = new Date(); d.setDate(d.getDate() + plus); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

await page.goto(base + '/'); await wait();
// ---- A picture left from before is deleted on the signed-out screen ----
await page.evaluate(() => sessionStorage.setItem('playLeft', JSON.stringify({ at: Date.now(), who: 'someone-before', lists: [] })));
await page.reload(); await wait(1500);
check('a leftover picture is deleted when the signed-out screen shows', (await page.evaluate(() => window.playShare.seeded)) === true && !(await has()) && (await page.evaluate(() => window.playShare.clears())) >= 1);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);

// ---- Some things to share ----
const line = await send('POST', '/api/kitchen/grocery', { label: 'Share walk oats' });
const recipe = await send('POST', '/api/kitchen/recipes', { title: 'Share walk Tomato Stew', ingredients_text: '4 tomatoes\n1 onion', steps_text: 'Chop it.\n\nSimmer it.' });
const meal = await send('POST', '/api/kitchen/plan', { day: dayOf(0), meal: 'dinner', title: 'Share walk Rice Bowl' });
const shared = await send('POST', '/api/calendar/events', { title: 'Share walk dentist', day: dayOf(2), time: '09:30' });
const secret = await send('POST', '/api/calendar/events', { title: 'Share walk surprise', day: dayOf(3), just_me: true });

// ---- Off by default: nothing is written, and a picture left from before is deleted at the start ----
await page.evaluate(() => sessionStorage.setItem('playLeft', JSON.stringify({ at: Date.now(), who: 'someone-before', lists: [] })));
await page.reload(); await wait(2500);
check('started signed in with the switch off, a leftover picture is deleted', (await page.evaluate(() => window.playShare.seeded)) === true && !(await has()));
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1500);
check('with the switch off nothing is written to the shared space', (await writes()) === 0 && !(await has()));

// ---- Settings says what is copied before the switch is turned on ----
await page.goto(base + '/settings/connections#messages-cards'); await wait(1800);
const row = page.locator('[data-share-cards-setting]');
const said = await row.innerText().catch(() => '');
check('Settings shows the Messages cards row, with the switch off', /Messages cards/.test(said) && !(await page.locator('input[name=share-cards-on]').isChecked()), said);
check('its words say what is copied (lists, meals, events for 2 weeks, 25 recipes)', /grocery list/.test(said) && /your own media lists/.test(said) && /planned meals/.test(said) && /next 2 weeks \(not ones marked just me\)/.test(said) && /25 most recently changed recipes/.test(said), said);
check('and that the copy stays on this iPhone, and a card goes only to the chat it is sent to', /stays on this iPhone/.test(said) && /only to the chat you send it to/.test(said) && /Apple's Messages/.test(said) && /changes Life Is only after you tap it/.test(said) && /covering the app deletes the copy/.test(said), said);
check('still nothing is written after opening Settings', (await writes()) === 0);

// ---- Turn it on ----
await page.locator('input[name=share-cards-on]').check(); await wait(3500);
let pic = await picture();
check('turning it on writes a picture', Boolean(pic) && pic.at > 0 && typeof pic.words === 'object', JSON.stringify(pic).slice(0, 300));
check('with the words in the app\'s language, including the line for a switch that is off', pic?.words?.off === 'Turn on Messages cards in Life Is, under Settings.' && pic.words.vote === 'Dinner vote' && pic.words.grab === 'Can you grab this?' && pic.words.stale === 'Open Life Is to bring your cards up to date.');
const grocery = (pic?.lists ?? []).find((l) => l.id === 'grocery');
check('it holds the grocery list with its lines', Boolean(grocery) && grocery.name === 'Groceries' && grocery.lines.includes('Share walk oats'), JSON.stringify(grocery));
const stew = (pic?.recipes ?? []).find((r) => r.title === 'Share walk Tomato Stew');
check('a recipe, with its ingredients and steps', Boolean(stew) && stew.ingredients.includes('4 tomatoes') && stew.steps.length === 2 && stew.steps[0] === 'Chop it.', JSON.stringify(stew));
const dentist = (pic?.events ?? []).find((e) => e.title === 'Share walk dentist');
check('an event, with the day and time already written out', Boolean(dentist) && /9:30/.test(dentist.when) && dentist.when.length > 8 && !('place' in dentist), JSON.stringify(dentist));
check('the event has its time on its own too, as the end of its words', Boolean(dentist?.time) && dentist.when.endsWith(`, ${dentist.time}`), JSON.stringify(dentist));
check('it says which look is picked: the classic one, light or dark as the phone is', pic?.look?.theme === 'classic' && pic.look.mode === 'system', JSON.stringify(pic?.look));
const before = await writes();
await page.evaluate(() => { localStorage.setItem('lifeis.look', 'term'); localStorage.setItem('lifeis.theme', 'dark'); window.lifeisApplyTheme(); window.dispatchEvent(new Event('lifeis-look')); }); await wait(500);
const recolored = await picture();
check('another theme is written at once, with everything else the same', (await writes()) === before + 1 && recolored.look.theme === 'term' && recolored.look.mode === 'dark' && JSON.stringify(recolored.lists) === JSON.stringify(pic.lists), JSON.stringify(recolored?.look));
await page.evaluate(() => { localStorage.removeItem('lifeis.look'); localStorage.removeItem('lifeis.theme'); window.lifeisApplyTheme(); window.dispatchEvent(new Event('lifeis-look')); }); await wait(500);
check('an event marked "just me" is not copied', !(pic?.events ?? []).some((e) => e.title === 'Share walk surprise'));
check('this week\'s planned meal', (pic?.meals ?? []).some((m) => m.title === 'Share walk Rice Bowl'), JSON.stringify(pic?.meals));
check('caps hold (lists 40, 150 lines, recipes 25, events 40)', pic.lists.length <= 40 && pic.lists.every((l) => l.lines.length <= 150) && pic.recipes.length <= 25 && pic.events.length <= 40);

// ---- The two buttons: notes from the Messages app ----
const who = pic?.who;
check('the picture carries the owner stamp, the same one the watch uses', typeof who === 'string' && who.length >= 16 && await page.evaluate((w) => Object.keys(localStorage).some((k) => k.startsWith('lifeis.watchWho.') && localStorage.getItem(k) === w), who));
check('the grocery list in the picture carries the line ids', Array.isArray(grocery?.ids) && grocery.ids.length === grocery.lines.length && grocery.ids.includes((await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'Share walk oats')?.id), JSON.stringify(grocery?.ids));
const push = (action) => page.evaluate((a) => window.playShare.push(a), action);
const kick = async () => { await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(2800); };
const pendingNotes = () => page.evaluate(() => window.playShare.pending());
const today = dayOf(0);
const dinners = async () => (await send('GET', `/api/kitchen/plan?start=${today}&days=1`)).filter((m) => m.meal === 'dinner');
const named = async (title) => (await dinners()).filter((m) => (m.recipe_title || m.title) === title);
const stew2 = recipe?.id;

// A dinner vote winner by title: put on tonight once, even when delivered twice.
changes.length = 0;
const planNote = { kind: 'planMeal', title: 'Share walk Winner', at: Date.now(), who };
await push(planNote); await kick();
check('planMeal puts the meal on tonight\'s dinner', (await named('Share walk Winner')).length === 1, JSON.stringify(await dinners()));
check('and it made one plan request', changes.filter((c) => c === 'POST /api/kitchen/plan').length === 1, changes.join('; '));
await push(planNote); await push({ ...planNote, at: planNote.at + 5 }); await kick();
check('delivered again (same note, and the same meal again), it is still there once', (await named('Share walk Winner')).length === 1 && changes.length === 1, changes.join('; '));

// A title longer than 40 characters is refused, not cut.
changes.length = 0;
await push({ kind: 'planMeal', title: 'Share walk long title ' + 'y'.repeat(30), at: Date.now(), who }); await kick();
check('a planMeal title over 40 characters is refused: no meal and no request', !(await dinners()).some((m) => /Share walk long title/.test(m.recipe_title || m.title || '')) && changes.length === 0, changes.join('; '));

// A request that fails on the network is kept and tried again on the next pass, and applied once.
const waiting = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lifeis.sharePending.')).reduce((n, k) => n + JSON.parse(localStorage.getItem(k) || '[]').length, 0));
await page.route('**/api/kitchen/plan', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
await push({ kind: 'planMeal', title: 'Share walk Retry', at: Date.now(), who }); await kick();
check('a note whose request failed on the network is not applied and is kept waiting', (await named('Share walk Retry')).length === 0 && (await waiting()) === 1 && (await pendingNotes()) === 0, `waiting ${await waiting()}`);
await page.unroute('**/api/kitchen/plan');
await kick();
check('it is tried again on the next pass and applied', (await named('Share walk Retry')).length === 1 && (await waiting()) === 0, `waiting ${await waiting()}`);
await kick();
check('and it is applied only once', (await named('Share walk Retry')).length === 1);

// A recipe id counts only when this person has that recipe with that title.
changes.length = 0;
await push({ kind: 'planMeal', title: 'Share walk Tomato Stew', recipeId: stew2, at: Date.now(), who }); await kick();
const stewMeal = (await dinners()).filter((m) => m.recipe_id === stew2);
check('planMeal with a recipe id and the same title uses the recipe', stewMeal.length === 1, JSON.stringify(await dinners()));
await push({ kind: 'planMeal', title: 'Share walk Other Name', recipeId: stew2, at: Date.now(), who }); await kick();
const other = (await named('Share walk Other Name'));
check('a recipe id with a different title falls back to the title alone', other.length === 1 && !other[0].recipe_id, JSON.stringify(other));
await push({ kind: 'planMeal', title: 'Share walk No Such', recipeId: 999999, at: Date.now(), who }); await kick();
const nosuch = (await named('Share walk No Such'));
check('a recipe id this person does not have falls back to the title alone', nosuch.length === 1 && !nosuch[0].recipe_id, JSON.stringify(nosuch));

// A grocery line ticked only when the id and the text both match, the line is not done and it is this person's note.
await send('POST', '/api/kitchen/grocery', { label: 'Share walk tick me' });
await send('POST', '/api/kitchen/grocery', { label: 'Share walk keep me' });
const byLabel = async (label) => (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === label);
const tick1 = await byLabel('Share walk tick me');
const tick2 = await byLabel('Share walk keep me');
const lineNow = async (id) => (await send('GET', '/api/kitchen/grocery')).find((g) => g.id === id);
changes.length = 0;
await push({ kind: 'groceryDone', id: tick1.id, text: 'Share walk tick me', at: Date.now(), who }); await kick();
check('groceryDone ticks the line', (await lineNow(tick1.id))?.done === true, JSON.stringify(await lineNow(tick1.id)));
check('with the one tick request', changes.length === 1 && /\/tick$/.test(changes[0]), changes.join('; '));

// Things that must change nothing and make no change request.
changes.length = 0;
const old = Date.now() - 25 * 60 * 60 * 1000;
await push({ kind: 'planMeal', title: 'Share walk Wrong Who', at: Date.now(), who: 'someone-else' });
await push({ kind: 'planMeal', title: 'Share walk No Who', at: Date.now() });
await push({ kind: 'planMeal', title: 'Share walk Too Old', at: old, who });
await push({ kind: 'groceryDone', id: tick2.id, text: 'Share walk keep me', at: Date.now(), who: 'someone-else' });
await push({ kind: 'groceryDone', id: tick2.id, text: 'Share walk keep me', at: old, who });
await push({ kind: 'groceryDone', id: tick2.id, text: 'Some other words', at: Date.now(), who });
await push({ kind: 'groceryDone', id: 987654, text: 'Share walk keep me', at: Date.now(), who });
await push({ kind: 'groceryDone', id: tick1.id, text: 'Share walk tick me', at: Date.now() + 7, who });
await kick();
const mealsNow = await dinners();
check('a wrong stamp, no stamp or an old note adds no meal', !mealsNow.some((m) => /Share walk (Wrong Who|No Who|Too Old)/.test(m.recipe_title || m.title || '')), JSON.stringify(mealsNow));
check('a wrong stamp, an old note, other words or another id ticks nothing', (await lineNow(tick2.id))?.done === false);
check('none of them made a change request (a line already done is left alone)', changes.length === 0, changes.join('; '));

// Switch off: notes that arrive after are not taken, so nothing changes.
await page.locator('input[name=share-cards-on]').uncheck(); await wait(1200);
changes.length = 0;
await push({ kind: 'planMeal', title: 'Share walk After Off', at: Date.now(), who });
await push({ kind: 'groceryDone', id: tick2.id, text: 'Share walk keep me', at: Date.now(), who });
await kick();
check('after the switch is turned off a note changes nothing and is not even taken', (await named('Share walk After Off')).length === 0 && (await lineNow(tick2.id))?.done === false && changes.length === 0 && (await pendingNotes()) === 2, `${changes.join('; ')} pending ${await pendingNotes()}`);
// The stand-in kept those two (a real phone has the Messages app write only while it holds a picture); drop them, then check that turning the switch off clears notes that were waiting.
await page.evaluate(() => window.lifeisTryShare.takeActions());
await page.locator('input[name=share-cards-on]').check(); await wait(3500);
await push({ kind: 'planMeal', title: 'Share walk Waiting', at: Date.now(), who });
await page.locator('input[name=share-cards-on]').uncheck(); await wait(1200);
check('turning the switch off clears waiting notes too', (await pendingNotes()) === 0 && (await named('Share walk Waiting')).length === 0);
await page.locator('input[name=share-cards-on]').check(); await wait(3500);

// ---- Turn it off ----
await page.locator('input[name=share-cards-on]').uncheck(); await wait(1200);
check('turning it off clears the picture', !(await has()));
const afterOff = await writes();
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1500);
check('and nothing is written again while it stays off', (await writes()) === afterOff && !(await has()));

// ---- The cover clears it, and nothing is written while it is up ----
// (The hosted app's Hide now. The phone-only app's cover is the same code in App.jsx, but it is not run in this walk-through.)
await page.locator('input[name=share-cards-on]').check(); await wait(3500);
check('turned on again, the picture is back', await has());
await page.evaluate(() => localStorage.setItem('lifeis.hide-now', '1'));
await page.goto(base + '/'); await wait(3500);
check('after a reload the picture is made again', await has());
await page.locator('[data-hide-now]').click(); await wait(1500);
check('with the cover up the picture is deleted', await page.locator('[data-cover]').isVisible() && !(await has()));
const coveredWrites = await writes();
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(2500);
check('and it is not written again when the page becomes visible', (await writes()) === coveredWrites && !(await has()));
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(3500);
check('after the cover is down and the person is signed in, the picture is made again', await has());
await page.evaluate(() => localStorage.removeItem('lifeis.hide-now'));

// ---- Sign out clears it ----
await page.goto(base + '/settings/account'); await wait(1500);
await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await wait(3000);
check('signing out clears the picture', !(await has()));

// ---- Tidy up ----
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2500);
for (const g of (await send('GET', '/api/kitchen/grocery')).filter((x) => /^Share walk /.test(x.label))) await send('DELETE', `/api/kitchen/grocery/${g.id}`);
if (recipe?.id) await send('DELETE', `/api/kitchen/recipes/${recipe.id}`);
if (meal?.id) await send('DELETE', `/api/kitchen/plan/${meal.id}`);
for (const m of (await send('GET', `/api/kitchen/plan?start=${dayOf(0)}&days=1`)).filter((x) => /^Share walk /.test(x.recipe_title || x.title || ''))) await send('DELETE', `/api/kitchen/plan/${m.id}`);
for (const e of [shared, secret]) if (e?.id) await send('DELETE', `/api/calendar/events/${e.id}`);
void line;
check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();

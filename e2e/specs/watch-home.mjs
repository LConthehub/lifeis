// The grocery list, today's meals and "add a grocery item" on the watch, in a browser. There is no watch here: the page
// is handed a stand-in (window.lifeisTryWatch) that keeps every home picture it is shown and lets this walk-through
// send what the watch would (a check, an added line). It checks the page's side only: what the watch is handed, that a
// check, an added line and a project step are applied through the same addresses the Groceries page uses, that a check for a line that
// is gone does nothing and fails nothing, and that a fresh picture follows. The watch app and the iPhone's own code are
// not run here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const standIns = () => {
  const watch = { homes: [], listeners: [] };
  // homeEvery: how often the page looks again for changes (the real app waits 30 seconds); the walk-through asks for half a second.
  window.lifeisTryWatch = {
    homeEvery: 500,
    // faceEvery: how often the reminders setting, the calendar and the events are read again (the real app waits 5 minutes).
    faceEvery: 500,
    show: async () => {},
    showHome: async ({ home }) => { watch.homes.push(JSON.parse(home)); },
    addListener: async (name, handler) => { const entry = { name, handler }; watch.listeners.push(entry); return { remove: () => { watch.listeners = watch.listeners.filter((e) => e !== entry); } }; },
  };
  window.playWatch = { last: () => watch.homes[watch.homes.length - 1] ?? null, count: () => watch.homes.length, send: (m, raw = false) => watch.listeners.filter((e) => e.name === 'fromWatch').forEach((e) => e.handler(raw ? m : { ...m, who: (watch.homes[watch.homes.length - 1] ?? {}).who })), listening: () => watch.listeners.length };
};
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
await context.addInitScript(standIns);
const page = await context.newPage();
const bad = [];
const posts = [];
const projectReads = [];   // every GET of one project's own steps
page.on('request', (r) => { if (r.method() === 'GET' && /\/api\/projects\/\d+$/.test(new URL(r.url()).pathname)) projectReads.push(new URL(r.url()).pathname); });
page.on('request', (r) => { if (r.url().includes('/api/') && r.method() !== 'GET') posts.push(`${r.method()} ${new URL(r.url()).pathname}`); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const last = () => page.evaluate(() => window.playWatch.last());
const count = () => page.evaluate(() => window.playWatch.count());
const listed = async () => (await send('GET', '/api/kitchen/grocery')).filter((g) => /^Watch walk /.test(g.label));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2000);

// ---- Nothing is sent until the person turns it on, on a screen that says what is copied ----
check('nothing goes to the watch while the switch is off', (await count()) === 0, String(await count()));
await page.goto(base + '/settings/connections#apple-watch'); await wait(1800);
const row = page.locator('[data-watch-setting]');
const watchBox = page.locator('input[name=watch-on]');
if (!(await watchBox.isVisible())) { await row.getByRole('button').first().click(); await wait(500); }
check('Settings says what is copied to the watch before it is on', /your grocery list/.test(await row.locator('[data-sends]').innerText()) && !(await watchBox.isChecked()));
check('the switch fits a phone', await page.evaluate(() => document.documentElement.scrollWidth <= 375));
await page.screenshot({ path: `${shots}/apple-watch-switch.png` });
await watchBox.click(); await wait(1500);
check('turning it on sends the first picture', (await count()) > 0);
await watchBox.click(); await wait(1000);
check('turning it off empties the watch', (await last()).groceries.length === 0 && (await last()).pantry.length === 0 && (await page.evaluate(() => window.playWatch.listening())) === 0);
await watchBox.click(); await wait(1000);
await page.goto(base + '/'); await wait(2000);

// ---- Sent once it is on ----
let pic = await last();
check('a home picture is sent to the watch after sign-in, with the watch\'s words', Boolean(pic) && Array.isArray(pic.groceries) && Array.isArray(pic.today) && pic.words?.groceries === 'Groceries' && pic.words.today === 'Today' && pic.at > 0, JSON.stringify(pic).slice(0, 300));

const todayText = await page.evaluate(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
check('the picture carries `day`, the phone\'s own date it was made for', pic.day === todayText, pic.day);
check('the picture carries an opaque stamp (random hex, not an id)', /^[0-9a-f]{32}$/.test(pic.who ?? ''), pic.who);

// ---- A change made on the phone reaches the watch by itself ----
await send('POST', '/api/kitchen/grocery', { label: 'Watch walk poll' });
await wait(1800);
check('a line added through the API while the page is open reaches the watch picture (no event, no page change)', (await last()).groceries.some((g) => /^Watch walk poll/.test(g.text)));
const steady = await count(); await wait(1600);
check('an unchanged picture is not sent again', (await count()) === steady, `${steady} -> ${await count()}`);

// ---- The list and today's meals ----
const today = await page.evaluate(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
await send('POST', '/api/kitchen/grocery', { label: 'Watch walk oats' });
await send('POST', '/api/kitchen/grocery', { label: 'Watch walk limes' });
const meal = await send('POST', '/api/kitchen/plan', { day: today, meal: 'dinner', title: 'Watch walk Tomato Stew' });
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1200);
pic = await last();
const oats = pic.groceries.find((g) => /^Watch walk oats/.test(g.text));
const limes = pic.groceries.find((g) => /^Watch walk limes/.test(g.text));
check('the home picture carries the theme\'s colors for the watch app', /^#[0-9a-f]{6}$/.test(pic.colors?.page ?? '') && Object.keys(pic.colors).sort().join() === 'button,mark,page,row,soft,text', JSON.stringify(pic.colors));
check('when the page is shown again, the picture holds the grocery lines (id, text, done)', Boolean(oats && limes) && Number.isInteger(oats.id) && oats.done === false, JSON.stringify(pic.groceries.slice(0, 4)));
check('and today\'s planned meal, with its meal name', pic.today.some((m) => m.label === 'Dinner' && m.title === 'Watch walk Tomato Stew'), JSON.stringify(pic.today));
check('the list is capped at 150 lines', pic.groceries.length <= 150);

// ---- A check on the watch ----
let before = await count();
await page.evaluate(([id]) => window.playWatch.send({ kind: 'grocery', id, done: true, at: Date.now() }), [oats.id]);
await wait(1500);
const afterCheck = await listed();
check('a check from the watch checks the line off in Life Is', afterCheck.find((g) => g.id === oats.id)?.done === true && afterCheck.find((g) => g.id === limes.id)?.done === false, JSON.stringify(afterCheck.map((g) => [g.label, g.done])));
pic = await last();
check('a fresh picture is sent after it, showing the line checked', (await count()) > before && pic.groceries.find((g) => g.id === oats.id)?.done === true);

// An older check for the same line does not undo a newer one.
await page.evaluate(([id]) => window.playWatch.send({ kind: 'grocery', id, done: false, at: Date.now() - 60_000 }), [oats.id]);
await wait(1000);
check('an older check for the same line changes nothing', (await listed()).find((g) => g.id === oats.id)?.done === true);

// ---- A line added on the watch ----
before = await count();
await page.evaluate(() => window.playWatch.send({ kind: 'addGrocery', text: 'Watch walk dish soap', at: Date.now() }));
await wait(1500);
check('a line typed or spoken on the watch is added to the list', (await listed()).some((g) => g.label === 'Watch walk dish soap'), JSON.stringify((await listed()).map((g) => g.label)));
check('and a fresh picture follows with it', (await count()) > before && (await last()).groceries.some((g) => /^Watch walk dish soap/.test(g.text)));
await page.evaluate(() => window.playWatch.send({ kind: 'addGrocery', text: '   ', at: Date.now() })); await wait(500);

// ---- Events the page must not trust ----
const postsBefore = posts.length;
const stamp = (await last()).who;
await page.evaluate(() => window.playWatch.send({ kind: 'addGrocery', text: 'Watch walk wrong who', at: Date.now(), who: 'not-this-person' }, true));
await page.evaluate(() => window.playWatch.send({ kind: 'addGrocery', text: 'Watch walk no who', at: Date.now() }, true));
await page.evaluate(([w]) => window.playWatch.send({ kind: 'addGrocery', text: 'Watch walk too old', at: Date.now() - 25 * 3600 * 1000, who: w }, true), [stamp]);
await page.evaluate(([id]) => window.playWatch.send({ kind: 'grocery', id, done: true, at: Date.now(), who: 'not-this-person' }, true), [limes.id]);
await wait(1500);
check('an event with a wrong or missing stamp, or older than a day, changes nothing and makes no change request', posts.length === postsBefore && !(await listed()).some((g) => /wrong who|no who|too old/.test(g.label)) && (await listed()).find((g) => g.id === limes.id)?.done === false, posts.slice(postsBefore).join('; '));
// The same added line delivered twice adds one line.
await page.evaluate(([w]) => { const m = { kind: 'addGrocery', text: 'Watch walk twice', at: Date.now(), who: w }; window.playWatch.send(m, true); window.playWatch.send(m, true); }, [stamp]);
await wait(1800);
check('the same added line delivered twice adds one line', (await listed()).filter((g) => g.label === 'Watch walk twice').length === 1, JSON.stringify((await listed()).map((g) => g.label)));

// ---- A check for a line that is gone ----
const failedBefore = bad.length;
before = await count();
await page.evaluate(() => window.playWatch.send({ kind: 'grocery', id: 99999999, done: true, at: Date.now() }));
await page.evaluate(() => window.playWatch.send({ kind: 'place', id: 1, step: 1, cs: [], at: Date.now() }));   // not ours: ignored
await wait(1500);
check('a check for a line that no longer exists does nothing and causes no failed request', bad.length === failedBefore, bad.slice(failedBefore).join('; '));
check('a fresh picture is sent afterwards', (await count()) > before);
check('lines are all still unchanged', (await listed()).length === 5, JSON.stringify((await listed()).map((g) => g.label)));

// ---- "Out of it" ----
const food = await send('PUT', '/api/kitchen/pantry', { name: 'Watch walk rice', quantity: 2 });
const lowFood = await send('PUT', '/api/kitchen/pantry', { name: 'Watch walk beans', quantity: 1, low_at: 3 });
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1200);
pic = await last();
const rice = (pic.pantry ?? []).find((p) => p.name === 'Watch walk rice');
const beans = (pic.pantry ?? []).find((p) => p.name === 'Watch walk beans');
check('the picture carries pantry names (id and name only), capped at 150', Array.isArray(pic.pantry) && pic.pantry.length <= 150 && Boolean(rice && beans) && Number.isInteger(rice.id) && Object.keys(rice).every((k) => ['id', 'name', 'onList'].includes(k)), JSON.stringify((pic.pantry ?? []).slice(0, 3)));
check('foods running low come before the others', pic.pantry.findIndex((p) => p.id === beans.id) < pic.pantry.findIndex((p) => p.id === rice.id));
check('the watch\'s words for it are in the picture', pic.words.outTitle === "Out of it" && pic.words.onList === 'On the list' && Boolean(pic.words.noPantry));
before = await count();
const pantryBefore = await send('GET', '/api/kitchen/pantry');
await page.evaluate(([id]) => window.playWatch.send({ kind: 'outOf', id, at: Date.now() }), [rice.id]);
await wait(1500);
check('"out of it" puts the food on the grocery list', (await send('GET', '/api/kitchen/grocery')).some((g) => g.label === 'Watch walk rice' && !g.done));
const pantryAfter = await send('GET', '/api/kitchen/pantry');
check('and changes nothing in the pantry', JSON.stringify(pantryAfter.items.map((p) => [p.id, p.quantity])) === JSON.stringify(pantryBefore.items.map((p) => [p.id, p.quantity])));
check('a fresh picture follows, showing the food as on the list', (await count()) > before && (await last()).pantry.find((p) => p.id === rice.id)?.onList === true);
await page.evaluate(([id]) => window.playWatch.send({ kind: 'outOf', id, at: Date.now() + 5 }), [rice.id]);
await wait(1000);
check('the same food again does not add a second line', (await send('GET', '/api/kitchen/grocery')).filter((g) => g.label === 'Watch walk rice').length === 1);
const failedOut = bad.length;
await page.evaluate(() => window.playWatch.send({ kind: 'outOf', id: 99999999, at: Date.now() }));
await wait(1200);
check('"out of it" for a food that does not exist does nothing and causes no failed request', bad.length === failedOut, bad.slice(failedOut).join('; '));
// ---- Project steps ----
const project = await send('POST', '/api/projects', { name: 'Watch walk shelf', status: 'active' });
const stepIds = [];
for (const text of ['Watch walk sand', 'Watch walk stain', 'Watch walk mount', 'Watch walk dust']) {
  await send('POST', `/api/projects/${project.id}/steps`, { text });
  stepIds.length = 0;
  stepIds.push(...(await send('GET', `/api/projects/${project.id}`)).steps.map((x) => x.id));
}
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1500);
pic = await last();
const mine = (pic.projects ?? []).find((p) => p.id === project.id);
check('the picture carries the project with its next steps not done (6 at most), in order, with how far along it is', Boolean(mine) && mine.name === 'Watch walk shelf' && JSON.stringify(mine.steps.map((x) => x.id)) === JSON.stringify(stepIds.slice(0, 6)) && mine.steps.every((x) => Object.keys(x).sort().join() === 'id,text') && Object.keys(mine).sort().join() === 'done,id,name,steps,total' && mine.done === 0 && mine.total === 4, JSON.stringify(mine));
check('and at most 12 projects, with the watch\'s words for the page', pic.projects.length <= 12 && pic.words.projects === 'Projects' && Boolean(pic.words.noProjectSteps));
const readsBefore = projectReads.length;
await wait(2200);   // four passes at half a second, with nothing changed
check('passes with no change in the projects make no request for any project\'s steps', projectReads.length === readsBefore, projectReads.slice(readsBefore).join('; '));
await send('POST', `/api/projects/${project.id}/steps`, { text: 'Watch walk paint' });
await wait(1800);
check('a project whose list entry changed is read again, and only that one', projectReads.length > readsBefore && projectReads.slice(readsBefore).every((a) => a === `/api/projects/${project.id}`), projectReads.slice(readsBefore).join('; '));
before = await count();
const stepEvent = { kind: 'projectStep', project: project.id, step: stepIds[0], at: Date.now() };
await page.evaluate((m) => window.playWatch.send(m), stepEvent);
await wait(1500);
let shelf = await send('GET', `/api/projects/${project.id}`);
check('a projectStep event checks the step off in Life Is, and only that step', Boolean(shelf.steps.find((x) => x.id === stepIds[0])?.done_on) && shelf.steps.filter((x) => x.done_on).length === 1, JSON.stringify(shelf.steps.map((x) => [x.id, x.done_on])));
pic = await last();
check('a fresh picture follows, showing the following step first', (await count()) > before && (pic.projects.find((p) => p.id === project.id)?.steps ?? [])[0]?.id === stepIds[1], JSON.stringify(pic.projects));
const stepPosts = posts.length;
const stampNow = (await last()).who;
await page.evaluate((m) => window.playWatch.send({ ...m, step: m.step, at: Date.now() }, true), { kind: 'projectStep', project: project.id, step: stepIds[1], who: 'not-this-person' });
await page.evaluate(([w, id]) => window.playWatch.send({ kind: 'projectStep', project: id, step: 99999999, at: Date.now(), who: w }, true), [stampNow, project.id]);
await page.evaluate(([w]) => window.playWatch.send({ kind: 'projectStep', project: 99999999, step: 1, at: Date.now(), who: w }, true), [stampNow]);
await page.evaluate((m) => window.playWatch.send(m), stepEvent);   // the same tap delivered again
await wait(1800);
shelf = await send('GET', `/api/projects/${project.id}`);
check('a wrong stamp, an unknown step or project, and a replayed event change nothing and make no change request', posts.length === stepPosts && shelf.steps.filter((x) => x.done_on).length === 1, posts.slice(stepPosts).join('; '));
check('a fresh picture still follows them', (await last()).projects.some((p) => p.id === project.id));
await send('DELETE', `/api/projects/${project.id}`);

// ---- Stores, things, tonight's dinner and the receipt the watch gets back ----
const soap = (await listed()).find((g) => g.label === 'Watch walk oats');
await send('PUT', '/api/shopping/settings', { store: 'Watch walk Market' });
await send('PUT', `/api/shopping/move/${soap.id}`, { store: 'Watch walk Market' });
await send('PUT', '/api/shopping/settings', { store: null });
const shed = (await send('POST', '/api/things/places', { name: 'Watch walk closet' })).find((p) => p.name === 'Watch walk closet');
await send('POST', '/api/things/catalog/make', { key: 'kitchen.cookware' });
const kind = (await send('GET', '/api/things/kinds')).find((k) => k.name === 'Cookware');
const drill = await send('POST', '/api/things/items', { kind_id: kind.id, name: 'Watch walk drill', place_id: shed.id });
const recipe = await send('POST', '/api/kitchen/recipes', { title: 'Watch walk Soup', ingredients_text: '1 onion', steps_text: 'Chop the onion.\n\nSimmer for 20 minutes.' });
const stew = await send('GET', '/api/kitchen/plan?start=' + today + '&days=1');
for (const m of stew.filter((x) => x.meal === 'dinner')) await send('DELETE', `/api/kitchen/plan/${m.id}`);
const supper = await send('POST', '/api/kitchen/plan', { day: today, meal: 'dinner', recipe_id: recipe.id });
await wait(1800);
pic = await last();
check('the picture offers the stores, and a line says which store it is for', pic.stores.includes('Watch walk Market') && pic.groceries.find((g) => g.id === soap.id)?.store === 'Watch walk Market', JSON.stringify([pic.stores, pic.groceries.slice(0, 3)]));
const found = pic.things.find((x) => x.id === drill.id);
check('the picture carries your things with where they are (id, name and place only)', Boolean(found) && found.place.includes('Watch walk closet') && Object.keys(found).sort().join() === 'id,name,place', JSON.stringify(pic.things));
check('tonight\'s dinner comes with its steps, so the watch can start it', pic.dinner?.id === recipe.id && pic.dinner.steps.length === 2 && pic.dinner.steps[1].min === 20, JSON.stringify(pic.dinner));
const tapped = Date.now();
await page.evaluate((at) => window.playWatch.send({ kind: 'trip', store: 'Watch walk Market', at }), tapped);
await wait(1500);
check('starting a store trip on the watch picks that store in Life Is', (await send('GET', '/api/shopping')).store === 'Watch walk Market');
check('and the picture says it has dealt with it', (await last()).heard >= tapped, `${(await last()).heard} < ${tapped}`);
await page.evaluate(() => window.playWatch.send({ kind: 'trip', store: 'Somewhere never listed', at: Date.now() })); await wait(1200);
check('a store Life Is does not list changes nothing', (await send('GET', '/api/shopping')).store === 'Watch walk Market');
await send('PUT', '/api/shopping/settings', { store: null });
await send('DELETE', `/api/kitchen/plan/${supper.id}`);
await send('DELETE', `/api/kitchen/recipes/${recipe.id}`);
await send('DELETE', `/api/things/items/${drill.id}`);

// ---- What's next on the watch face ----
const clockOf = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const when = (dayOffset, time) => page.evaluate(([o, t]) => { const d = new Date(); d.setDate(d.getDate() + o); const [h, m] = t.split(':').map(Number); d.setHours(h, m, 0, 0); const p = (n) => String(n).padStart(2, '0'); return { day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, at: d.getTime() }; }, [dayOffset, time]);
const soonToday = await page.evaluate(() => { const d = new Date(); if (d.getHours() >= 22) return null; d.setHours(d.getHours() + 1); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; });
const longTitle = 'Watch walk long title ' + 'x'.repeat(80);
const made = [];
const make = async (title, offset, time, extra = {}) => {
  const w = await when(offset, time ?? '00:00');
  const e = await send('POST', '/api/calendar/events', { title, day: w.day, ...(time ? { time } : {}), just_me: false, ...extra });
  made.push(e.id);
  return { id: e.id, at: time ? w.at : null };
};
const later = soonToday ? await make('Watch walk later today', 0, soonToday) : null;
const tomorrowShared = await make(longTitle, 1, '07:41');
const tomorrowPrivate = await make('Watch walk just me', 1, '07:43', { just_me: true });
await make('Watch walk all day', 1, null);
const wasSaying = (await send('GET', '/api/reminders')).settings?.say?.phone === true;
await send('PUT', '/api/reminders', { say: { phone: false } });
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1500);
pic = await last();
const times = (pic.next ?? []).map((x) => x.at);
check('the picture has a next list, soonest first, at most 8', Array.isArray(pic.next) && pic.next.length <= 8 && times.every((t, i) => i === 0 || times[i - 1] <= t), JSON.stringify(pic.next));
check('a timed event later today is in next, with its time', later === null || times.includes(later.at), `${later?.at} in ${JSON.stringify(times)}`);
check('a timed event tomorrow is in next', times.includes(tomorrowShared.at));
check('an event marked "just me" is not in next', !times.includes(tomorrowPrivate.at));
check('an all-day item is not in next (every item has a time ahead)', pic.next.every((x) => Number.isFinite(x.at) && x.at > Date.now() - 1000));
check('with private wording on (the default), faceWords is "counts"', pic.faceWords === 'counts', pic.faceWords);
check('in counts mode no next item carries any text, so no title can reach the face', pic.next.every((x) => Object.keys(x).join() === 'at') && !JSON.stringify(pic.next).includes('Watch walk'), JSON.stringify(pic.next));
await send('PUT', '/api/reminders', { say: { phone: true } });
await wait(1800);
pic = await last();
const named = (pic.next ?? []).find((x) => x.at === tomorrowShared.at);
check('when the person chose to say what each thing is, faceWords is "names" and next items carry their text', pic.faceWords === 'names' && Boolean(named) && named.text.startsWith('Watch walk long title'), JSON.stringify(pic.next));
check('a long title is cut to 60 characters', named.text.length <= 60, named.text.length);
check('an event marked "just me" is still not in next with names on', !(pic.next ?? []).some((x) => x.at === tomorrowPrivate.at || /just me/.test(x.text ?? '')));
await page.route('**/api/reminders', (route) => route.abort());
await wait(1800);
check('when the reminder setting cannot be read, faceWords is "counts" again and the texts are gone', (await last()).faceWords === 'counts' && (await last()).next.every((x) => !('text' in x)), JSON.stringify((await last()).next));
await page.unroute('**/api/reminders');
await send('PUT', '/api/reminders', { say: { phone: wasSaying } });
for (const id of made) await send('DELETE', `/api/calendar/events/${id}`);
await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await wait(1200);
check('the picture has the words for the grocery count on the watch face', pic.words.leftN === '{n} to buy' && pic.words.left0 === 'Nothing to buy.' && pic.words.groceries === 'Groceries');
check('the face words are in the picture, in the app\'s language', pic.words.nothingNext === 'Nothing coming up.' && pic.words.dinner === 'Dinner' && pic.words.tomorrow === 'Tomorrow' && pic.words.more1 === '1 more ahead' && pic.words.moreN === '{n} more ahead', JSON.stringify(pic.words));

// ---- Tidy up ----
for (const g of (await send('GET', '/api/kitchen/grocery')).filter((x) => x.label === 'Watch walk rice')) await send('DELETE', `/api/kitchen/grocery/${g.id}`);
await send('DELETE', `/api/kitchen/pantry/${food.id}`);
await send('DELETE', `/api/kitchen/pantry/${lowFood.id}`);
// ---- Tidy up the rest ----
for (const g of await listed()) await send('DELETE', `/api/kitchen/grocery/${g.id}`);
await send('DELETE', `/api/kitchen/plan/${meal.id}`);
check('no failed requests or page errors', bad.length === 0, bad.join('; '));

// ---- Signing out clears the watch ----
const picturesBefore = await count();
await page.evaluate(() => { history.pushState({}, '', '/settings/account'); window.dispatchEvent(new PopStateEvent('popstate')); }); await wait(1200);
await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await wait(2500);
const cleared = await last();
check('signing out hands the watch an empty picture (words kept)', (await count()) > picturesBefore && cleared.groceries.length === 0 && cleared.today.length === 0 && cleared.pantry.length === 0 && cleared.words?.groceries === 'Groceries', JSON.stringify(cleared).slice(0, 300));
check('and nothing is listening for the watch any more', (await page.evaluate(() => window.playWatch.listening())) === 0);
check('the empty picture has no next items and counts only, so the watch face is cleared', Array.isArray(cleared.next) && cleared.next.length === 0 && cleared.faceWords === 'counts', JSON.stringify([cleared.next, cleared.faceWords]));
check('the empty picture has no projects', Array.isArray(cleared.projects) && cleared.projects.length === 0, JSON.stringify(cleared.projects));
await browser.close();

// The app's new voice, on three sample pages (Medicines, Upkeep, Places), at 375px wide. It makes its own sample data (Charlie, Hank,
// Loretta, George the dog) so each page has real content: a late chore and a late bill and renewal in Upkeep, a late job by miles, one
// medicine, and two places with the sticker sheet. Then it checks, on each page: no sideways scroll; "How this works" starts closed, is at
// least 44px tall, opens with a tap or the keyboard and holds its words; and the lines that must stay on the screen (who can see a medicine,
// no medical advice, what is late and since when, who can see inside a sticker) are there while it is closed.
//
// VOICE_SHOT is the start of the picture names (default "after"): voice-<prefix>-medicines-375.png and so on. With VOICE_SHOT=before it only
// makes the data and takes the pictures, with no voice checks, so the same file can run against the old pages. Its selectors are roles,
// routes and data attributes, never the words that changed.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8061';
const prefix = process.env.VOICE_SHOT || 'after';
const voiceChecks = prefix !== 'before';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ': ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const day = (n) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
page.on('dialog', (d) => d.accept());

// The header and the bottom bar stay put while a page scrolls, so they would show in the middle of a tall picture.
const hideBars = () => page.addStyleTag({ content: 'header { position: static !important; } nav[aria-label="Home and sections"] { display: none !important; }' });
const api = (method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const mainText = () => page.locator('main').innerText();
const open = async (route) => { await page.goto(base + route); await wait(1500); await hideBars(); };

// ---- Charlie signs in (the first account), and the sample things are made ----
await page.goto(base + '/'); await wait(1000);
await page.getByRole('textbox').first().fill('charlie');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }

// With nothing in them yet, Upkeep and Places say what to do first and offer How this works.
if (voiceChecks) {
  await open('/things/upkeep');
  check('Upkeep, empty: says what to do first', /Say how often to see when it's due/.test(await mainText()));
  await howThisWorks('Upkeep, empty');
  await open('/things/places');
  check('Places, empty: says what to do first and why', /so you can find what's in each one/.test(await mainText()));
  await howThisWorks('Places, empty');
  await open('/routines');
  check('Routines, empty: says what to do first and why', /Add a routine to see today's steps on the front page\./.test(await mainText()));
  await howThisWorks('Routines, empty');
}

const made = [];
const make = async (what, method, url, body) => { const r = await api(method, url, body); made.push(`${what} ${r.status}`); return r; };
// Upkeep: a late chore (weekly, last done 10 days ago, so due 3 days ago), a late bill, a late renewal, and a job late by its miles.
const members = await make('member', 'POST', '/api/things/upkeep/members', { name: 'Loretta' });
const loretta = members.json?.find((m) => m.name === 'Loretta')?.id ?? null;
await make('chore', 'POST', '/api/things/upkeep', { name: 'Walk George', kind: 'chore', points: 2, assigned_member: loretta, every_n: 1, every_unit: 'week', last_done: { day: day(-10), reading: null } });
await make('bill', 'POST', '/api/things/upkeep', { name: 'Electricity', kind: 'bill', amount_cents: 8450, first_due: day(-5), every_n: 1, every_unit: 'month' });
await make('renewal', 'POST', '/api/things/upkeep', { name: "Hank's car registration", kind: 'renewal', first_due: day(-9), every_n: 1, every_unit: 'year' });
const oil = await make('job', 'POST', '/api/things/upkeep', { name: 'Change the oil', kind: 'job', every_n: 6, every_unit: 'month', every_reading: 5000, reading_unit: 'miles', last_done: { day: day(-20), reading: 40000 } });
if (oil.json?.id) await make('reading', 'POST', `/api/things/upkeep/${oil.json.id}/reading`, { value: 45800 });
await make('later job', 'POST', '/api/things/upkeep', { name: 'Change the furnace filter', kind: 'job', every_n: 3, every_unit: 'month', last_done: { day: day(-10), reading: null } });
// Medicines: one for Charlie, in a Morning routine.
await make('medicine', 'POST', '/api/medicines', { name: 'Allergy tablet', dose: '5 mg, one tablet', when_taken: 'With breakfast', left: 12, per_dose: 1, fill_size: 30, make: ['Morning'] });
// Places: a garage, and a shelf in it.
const garage = await make('garage', 'POST', '/api/things/places', { name: 'Garage' });
const garageId = garage.json?.find((p) => p.name === 'Garage')?.id ?? null;
await make('shelf', 'POST', '/api/things/places', { name: 'Shelf 2', parent_id: garageId, note: 'George\'s leash and Hank\'s tools' });
check('the sample things were made', made.every((m) => /\b(200|201)$/.test(m)), made.join(', '));

// Checks that every page has in common: it fits 375px, and "How this works" is closed, tall enough, and opens.
async function howThisWorks(label, { keyboard = false, within = 'main' } = {}) {
  const how = page.locator(`${within} [data-how]`).first();
  check(`${label}: has a How this works`, (await how.count()) === 1);
  if (!(await how.count())) return;
  check(`${label}: How this works starts closed`, (await how.evaluate((el) => el.open)) === false);
  const summary = how.locator('summary');
  await summary.scrollIntoViewIfNeeded();
  const box = await summary.boundingBox();
  check(`${label}: its tap target is at least 44px tall`, !!box && box.height >= 43.5, box ? `${box.height}px` : 'not seen');
  check(`${label}: it is named "How this works"`, (await summary.innerText()).trim() === 'How this works');
  if (keyboard) { await summary.focus(); await page.keyboard.press('Enter'); } else { await summary.click(); }
  await wait(300);
  const opened = await how.evaluate((el) => el.open);
  const words = (await how.innerText()).replace(/\s+/g, ' ');
  check(`${label}: it opens${keyboard ? ' from the keyboard' : ''} and shows its words`, opened === true && words.length > 40, words.slice(0, 120));
  check(`${label}: still no sideways scroll when open`, (await sideways()) <= 0);
  await summary.click(); await wait(200);
}

// ---------------- Medicines ----------------
await open('/medicines');
await page.screenshot({ path: `${shots}/voice-${prefix}-medicines-375.png`, fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  check('Medicines: no sideways scroll', (await sideways()) <= 0);
  check('Medicines: it says Life Is gives no medical advice and checks no doses, with How this works closed', /doesn't give medical advice/.test(t) && /check doses/.test(t), t.slice(0, 200));
  check('Medicines: it says who can see a list, with How this works closed', /Only you can see your medicines, unless you share one/.test(t));
  check('Medicines: the sample medicine is shown', /Allergy tablet/.test(t));
  await howThisWorks('Medicines', { keyboard: true });
}

// ---------------- Home ----------------
await open('/');
await page.screenshot({ path: `${shots}/voice-${prefix}-home-375.png`, fullPage: true });
await page.getByRole('button', { name: 'Customize' }).click(); await wait(500);
await page.screenshot({ path: `${shots}/voice-${prefix}-home-customize-375.png` });
if (voiceChecks) {
  const box = page.getByRole('dialog');
  const said = await box.innerText();
  check('Customize Home: it says hiding a card deletes nothing, with How this works closed', /Hiding a card deletes nothing/.test(said), said.slice(0, 160));
  await howThisWorks('Customize Home', { within: '[role=dialog]' });
}
await page.keyboard.press('Escape'); await wait(400);
if (voiceChecks) {
  // The Upkeep box on Home is one line until tapped, and a long list shows a few lines, then Show all.
  const fold = page.locator('section[data-fold="Upkeep"]');
  check('Home: the Upkeep box is one line with the number of jobs until tapped', await fold.count() === 1 && /\d+ jobs?/.test(await fold.innerText()), await fold.innerText().catch(() => 'no fold'));
  await page.getByRole('button', { name: 'Open Upkeep' }).click(); await wait(500);
  const showAll = page.locator('main section[aria-label="Upkeep"]').getByRole('button', { name: /^Show all \d+/ });
  if (await showAll.count()) { await showAll.click(); await wait(400); }
  check('Home: after Show all, no Show all line is left in Upkeep', (await page.locator('main section[aria-label="Upkeep"]').getByRole('button', { name: /^Show all/ }).count()) === 0);
  // Each job is shown once: the late chore, bill and renewal are in The next three days (under Today), so only the job by miles is left in Upkeep.
  const flatText = (s) => s.replace(/\s+/g, ' ');
  const upkeepBox = flatText(await page.locator('main section[aria-label="Upkeep"]').innerText());
  const daysBox = flatText(await page.locator('main section[aria-label="The next three days"]').innerText());
  check('Home: each job is shown once, the late ones under The next three days and the job by miles in Upkeep', /Electricity/.test(daysBox) && /Walk George/.test(daysBox) && !/Electricity|Walk George/.test(upkeepBox) && /Change the oil/.test(upkeepBox) && !/Change the oil/.test(daysBox), `${daysBox} | ${upkeepBox}`);
  const card = `${daysBox} ${upkeepBox}`;
  // The greeting says "Up late" between midnight and 5 am; that is not a count of days.
  const t = (await mainText()).replace(/\bUp late\b/, '');
  check('Home: no sideways scroll', (await sideways()) <= 0);
  check('Home: nothing on it counts days late', !/\blate\b/i.test(t), (t.match(/.{0,30}\blate\b.{0,30}/i) || [''])[0]);
  check('Home: a late chore says Was due with its day', /Walk George.*?Was due [A-Z][a-z]{2} \d{1,2}/.test(card), card);
  check('Home: a late bill and a late renewal say Past due since with their days', (card.match(/Past due since [A-Z][a-z]{2} \d{1,2}/g) || []).length >= 2, card);
  check('Home: a job late by its miles says which mile it passed', /Past its 45,000 miles/.test(card), card);
}

// ---------------- Upkeep ----------------
await open('/things/upkeep');
await page.screenshot({ path: `${shots}/voice-${prefix}-upkeep-375.png`, fullPage: true });
// The late things, in view: the first one that is late, a little below the top of the screen.
await page.locator('[data-state="overdue"]').first().scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -150));
await wait(300);
await page.screenshot({ path: `${shots}/voice-${prefix}-upkeep-late-375.png` });
if (voiceChecks) {
  const badges = await page.locator('[data-state="overdue"]').allInnerTexts();
  const flat = badges.join(' | ');
  const t = await mainText();
  check('Upkeep: no sideways scroll', (await sideways()) <= 0);
  check('Upkeep: late things are shown (a chore, a bill, a renewal, a job by miles)', badges.length >= 4, flat);
  check('Upkeep: a late chore says Was due with its day, no count of days', /Was due [A-Z][a-z]{2} \d{1,2}/.test(flat) && !/late by/i.test(t), flat);
  check('Upkeep: a late bill and a late renewal say Past due since with their days', (flat.match(/Past due since [A-Z][a-z]{2} \d{1,2}/g) || []).length >= 2, flat);
  check('Upkeep: a job late by its miles says which mile it passed', /Past its 45,000 miles/.test(flat), flat);
  check('Upkeep: the heading above them is true for bills and chores alike', /Due now/.test(t) && !/Ready when you are/.test(t));
  check('Upkeep: no help in the way once there are things', (await page.locator('main [data-how]:visible').count()) === 0);
  const rows = await page.locator('main li:has([data-state])').evaluateAll((list) => list.map((li) => {
    const name = li.querySelector('a[href*="/things/upkeep/"]').getBoundingClientRect();
    const due = li.querySelector('[data-state]').getBoundingClientRect();
    return { wide: Math.round(name.width), apart: due.top >= name.bottom - 1 };
  }));
  check('Upkeep: on a phone each due date is under its name, and names have room', rows.length >= 5 && rows.every((r) => r.apart && r.wide >= 130), JSON.stringify(rows));
}

// ---------------- Places ----------------
await open('/things/places');
await page.screenshot({ path: `${shots}/voice-${prefix}-places-375.png`, fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  check('Places: no sideways scroll', (await sideways()) <= 0);
  check('Places: the sample room is listed with what is inside it, and its shelf is found by typing', /Garage/.test(t) && /Find a place/.test(await page.locator('main input').first().getAttribute('aria-label')) && (await (async () => { await page.getByLabel('Find a place').fill('shelf 2'); return /Shelf 2/.test(await mainText()); })()));
  check('Places: no help in the way once there are places', (await page.locator('main [data-how]:visible').count()) === 0);
}

// The sticker sheet, with both places checked.
await open('/things/places/stickers');
await page.screenshot({ path: `${shots}/voice-${prefix}-places-stickers-375.png`, fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  check('Stickers: no sideways scroll', (await sideways()) <= 0);
  check('Stickers: it says to print them and scan one, with How this works closed', /Print these, then scan one to see what's inside\./.test(t), t.slice(0, 200));
  check('Stickers: it says who can see inside, with How this works closed', /Only you can see inside, once you're signed in\./.test(t));
  check('Stickers: every place has a sticker to print (the two sample places, and Kitchen, Fridge and Freezer once the pantry has been looked at)', (await page.locator('img[data-code]').count()) === (await api('GET', '/api/things/places')).json.length);
  await howThisWorks('Stickers');
}

// ---------------- Pets ----------------
// Made here, after the pages above, so George's care is not in their pictures.
if (voiceChecks) {
  await open('/things/pets');
  check('Pets, empty: says what to do first and why', /Add a pet to see when their care is due\./.test(await mainText()));
  await howThisWorks('Pets, empty');
}
const george = await api('POST', '/api/things/pets', { name: 'George', species: 'dog', breed: 'Beagle', born_on: day(-1500), vet_name: 'Oak Lane Vets', vet_phone: '555 0100' });
const georgeId = george.json?.id;
const care = [];
for (const c of [
  { name: 'Flea and tick treatment', every_n: 1, every_unit: 'month', kind: 'job', last_done: day(-45) },
  { name: 'Renew the license', every_n: 1, every_unit: 'year', kind: 'renewal', last_done: day(-372) },
  { name: 'Nail trim', every_n: 6, every_unit: 'week', kind: 'job', last_done: day(-10) },
]) care.push((await api('POST', '/api/things/pets/' + georgeId + '/care', c)).status);
const weighed = await api('POST', '/api/things/pets/' + georgeId + '/weights', { value: 24, unit: 'lb' });
check('George, his care and his weight were made', [george.status, ...care, weighed.status].every((s) => s === 200 || s === 201), [george.status, ...care, weighed.status].join(', '));
await open('/things/pets');
await page.screenshot({ path: shots + '/voice-' + prefix + '-pets-375.png', fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  check('Pets: no sideways scroll', (await sideways()) <= 0);
  check('Pets: what is next for a pet gives its day, no count of days late', /(Was due|Past due since) [A-Z][a-z]{2} \d{1,2}/.test(t) && !/\blate\b/i.test(t), t.replace(/\s+/g, ' ').slice(0, 160));
  check('Pets: no help in the way once there is a pet', (await page.locator('main [data-how]:visible').count()) === 0);
}
await open('/things/pets/' + georgeId);
await page.screenshot({ path: shots + '/voice-' + prefix + '-pet-375.png', fullPage: true });
if (voiceChecks) {
  const box = page.getByRole('region', { name: 'Care', exact: true });
  const t = (await box.innerText()).replace(/\s+/g, ' ');
  check('A pet: no sideways scroll', (await sideways()) <= 0);
  check('A pet: late care says Was due with its day, no count of days', /Flea and tick treatment.*?Was due [A-Z][a-z]{2} \d{1,2}/.test(t) && !/\blate\b/i.test(t), t.slice(0, 200));
  check('A pet: a late license says Past due since with its day', /Renew the license.*?Past due since [A-Z][a-z]{2} \d{1,2}/.test(t), t.slice(0, 200));
  check('A pet: no date is written like 2026-11-29', !/\d{4}-\d{2}-\d{2}/.test(await mainText()));
  const rows = await box.locator('li:has([data-state])').evaluateAll((list) => list.map((li) => {
    const name = li.querySelector('a').getBoundingClientRect();
    const due = li.querySelector('[data-state]').getBoundingClientRect();
    return { wide: Math.round(name.width), apart: due.top >= name.bottom - 1 };
  }));
  check('A pet: on a phone each due date is under its name, and names have room', rows.length === 3 && rows.every((r) => r.apart && r.wide >= 130), JSON.stringify(rows));
}

// ---------------- Checkups ----------------
if (voiceChecks) {
  await open('/checkups');
  check('Checkups, empty: says what to do first and why', /Add your last checkup to see when the next one is due\./.test(await mainText()));
}
const visits = [];
for (const c of [
  { name: 'Dentist', every_n: 6, every_unit: 'month', last_on: day(-200), cost_cents: 8900 },
  { name: 'Eyes', every_n: 1, every_unit: 'year', last_on: day(-350), note: 'Bring the old glasses.' },
  { name: 'Bloodwork', every_n: 1, every_unit: 'year', last_on: day(-100) },
  { name: 'Skin check', every_n: 1, every_unit: 'year', last_on: null },
]) visits.push((await api('POST', '/api/checkups', c)).status);
check('the sample checkups were made', visits.every((s) => s === 201), visits.join(', '));
await open('/checkups');
await page.screenshot({ path: shots + '/voice-' + prefix + '-checkups-375.png', fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  const next = async (name) => page.locator('[data-checkup="' + name + '"] [data-next]').innerText();
  check('Checkups: no sideways scroll', (await sideways()) <= 0);
  check('Checkups: it says who can see them, with How this works closed', /Only visible to you\./.test(t), t.slice(0, 260));
  check('Checkups: it says Life Is gives no medical advice, with How this works closed', /doesn't give medical advice/.test(t));
  check('Checkups: it says what a reminder names, with How this works closed', /If your morning reminder is on, it names checkups/.test(t));
  check('Checkups: one that was due gives its day, under Ready when you are', /^Was due [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/.test(await next('Dentist')) && /Ready when you are/.test(t), await next('Dentist'));
  check('Checkups: nothing counts days late', !/\blate\b|overdue/i.test(t), (t.match(/.{0,30}(\blate\b|overdue).{0,30}/i) || [''])[0]);
  check('Checkups: one coming up gives its day and how soon', /^Due [A-Z][a-z]{2} \d{1,2}(, \d{4})?, in \d+ days$/.test(await next('Eyes')), await next('Eyes'));
  check('Checkups: one with no last date says what to add', /Add the last date to see when it's due/.test(await next('Skin check')), await next('Skin check'));
  await howThisWorks('Checkups');
}

// ---------------- Routines ----------------
// The pet's box first, before George has a routine, so the ready-made one is offered in it.
const boxShot = async (name) => {
  await page.locator('[data-pet-routines]').screenshot({ path: shots + '/voice-' + prefix + '-' + name + '-375.png' });
};
await open('/things/pets/' + georgeId);
await boxShot('pet-routines');
if (voiceChecks) {
  const t = (await page.locator('[data-pet-routines]').innerText()).replace(/\s+/g, ' ');
  check('A pet\'s routines: it says who can see them, with How this works closed', /Every adult here can see these and check them off\. So can any helper given routines\./.test(t), t.slice(0, 240));
  await howThisWorks('A pet\'s routines', { within: '[data-pet-routines]' });
}
const people = await api('GET', '/api/routines/people');
const me = people.json?.me;
const lorettaMember = people.json?.members?.find((m) => m.name === 'Loretta')?.id ?? null;
const step = (words, more = {}) => ({ words, rule: 'daily', ...more });
const routines = [];
for (const r of [
  { name: 'Skincare', for_user: me, times: [{ name: 'Morning', at: '07:30', steps: [step('Wash your face'), step('Moisturizer')] }, { name: 'Evening', steps: [step('Wash your face'), step('Night cream', { rule: 'every', every: 2, start: day(-1) })] }] },
  { name: 'Bedtime', for_member: lorettaMember, points: 2, times: [{ name: 'Bedtime', steps: [step('Brush teeth'), step('Pick a book')] }] },
  { name: 'Leg day', kind: 'workout', for_user: me, times: [{ name: 'Morning', steps: [step('Goblet squat', { nums: { sets: 3, reps: 10, weight: 25, weight_unit: 'lb' } })] }] },
]) routines.push((await api('POST', '/api/routines', r)).status);
routines.push((await api('POST', '/api/routines/starters', { slug: 'dog-daily', for_pet: georgeId, food: null })).status);
check('the sample routines were made', routines.every((s) => s === 200 || s === 201), routines.join(', '));
await open('/routines');
await page.screenshot({ path: shots + '/voice-' + prefix + '-routines-375.png', fullPage: true });
const routinesTall = await page.evaluate(() => document.querySelector('main').scrollHeight);
check('Routines: the page was measured', routinesTall > 0, routinesTall + 'px tall');
if (voiceChecks) {
  const t = await mainText();
  check('Routines: no sideways scroll', (await sideways()) <= 0);
  check('Routines: all four sample routines are listed', ['Skincare', 'Bedtime', 'Leg day', 'Dog, daily'].every((n) => t.includes(n)), t.slice(0, 300));
  check('Routines: no help in the way once there are routines', (await page.locator('main [data-how]:visible').count()) === 0);
  const names = await page.locator('main li[data-routine]').evaluateAll((list) => list.map((li) => {
    const h = li.querySelector('h2');
    const buttons = [...li.querySelectorAll('button')].map((b) => b.getBoundingClientRect().top);
    return { name: h.textContent, wide: Math.round(h.getBoundingClientRect().width), under: buttons.every((top) => top >= h.getBoundingClientRect().bottom - 1) };
  }));
  check('Routines: on a phone each name has room, with the buttons under it', names.length >= 5 && names.every((n) => n.wide >= 200 && n.under), JSON.stringify(names));
}
// The form, all of it: the screen is made tall enough for the whole form, for the picture only.
const formShot = async (button, name) => {
  await page.getByRole('button', { name: button, exact: true }).click(); await wait(600);
  await page.setViewportSize({ width: 375, height: 2600 }); await wait(400);
  await page.getByRole('dialog').locator('form').screenshot({ path: shots + '/voice-' + prefix + '-' + name + '-375.png' });
  await page.setViewportSize({ width: 375, height: 812 }); await wait(300);
};
await formShot('Change Skincare', 'routine-form');
if (voiceChecks) {
  const t = (await page.getByRole('dialog').innerText()).replace(/\s+/g, ' ');
  check('The routine form: it says who can see it, with How this works closed', /Only visible to you\./.test(t), t.slice(0, 260));
  check('The routine form: your own routine asks for no chore points', (await page.getByRole('dialog').getByLabel('Chore points').count()) === 0);
  await page.getByRole('dialog').getByLabel('Whose is it').selectOption('everyone');
  check('The routine form: everyone\'s says every adult can see it', /Every adult here can see this and check it off\./.test(await page.locator('[data-who-sees]').innerText()), await page.locator('[data-who-sees]').innerText());
  await page.getByRole('dialog').getByLabel('Whose is it').selectOption('m' + lorettaMember);
  check('The routine form: a household member\'s says who can see it, and asks for chore points', /Kid sign-in/.test(await page.locator('[data-who-sees]').innerText()) && (await page.getByRole('dialog').getByLabel('Chore points').count()) === 1);
  await page.getByRole('dialog').getByLabel('Whose is it').selectOption('me');
  await howThisWorks('The routine form', { within: '[role=dialog]' });
}
await page.keyboard.press('Escape'); await wait(400);
await openMore(); await formShot('+ New workout', 'workout-form');
await page.keyboard.press('Escape'); await wait(400);
await page.getByRole('button', { name: 'Look back at Leg day' }).click(); await wait(800);
await page.screenshot({ path: shots + '/voice-' + prefix + '-workout-history-375.png' });
await page.keyboard.press('Escape'); await wait(300);

// ---------------- Measures ----------------
await open('/measures');
await page.screenshot({ path: shots + '/voice-' + prefix + '-measures-empty-375.png', fullPage: true });
if (voiceChecks) {
  check('Measures, empty: says what to do first and why', /Add a measure to see your numbers over time\./.test(await mainText()));
  await howThisWorks('Measures, empty');
}
const weight = await api('POST', '/api/measures', { name: 'Weight', unit: 'lb', target: 175 });
const read = await api('POST', '/api/measures', { name: 'Pages read', unit: null, target: null });
const kept = [weight.status, read.status];
for (const [n, d] of [[183.4, -400], [182.9, -6], [181.6, 0]]) kept.push((await api('POST', '/api/measures/' + weight.json?.id + '/entries', { value: n, day: day(d) })).status);
kept.push((await api('POST', '/api/measures/' + read.json?.id + '/entries', { value: 40, day: day(-1) })).status);
check('the sample measures were made', kept.every((s) => s === 201), kept.join(', '));
await open('/measures');
await page.screenshot({ path: shots + '/voice-' + prefix + '-measures-375.png', fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  check('Measures: no sideways scroll', (await sideways()) <= 0);
  check('Measures: it says who can see them', /Only visible to you\./.test(t), t.slice(0, 260));
  const days = await page.locator('[data-measure="Weight"] [data-entry] span:first-child').allInnerTexts();
  check('Measures: days are short, with the year only when it is not this one', days.length === 3 && /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(days[2]) && days.every((d) => /^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/.test(d)), days.join(' | '));
  check('Measures: the number box names the unit, not a day that can be changed', /Number \(lb\)/.test(t) && !/Today, in/.test(t));
  check('Measures: no help in the way once there are measures', (await page.locator('main [data-how]:visible').count()) === 0);
}
await page.getByRole('button', { name: 'Change Weight', exact: true }).click(); await wait(500);
await page.screenshot({ path: shots + '/voice-' + prefix + '-measure-form-375.png' });
await page.keyboard.press('Escape'); await wait(300);

// ---------------- Check-in ----------------
await open('/check-in');
await page.screenshot({ path: shots + '/voice-' + prefix + '-checkin-empty-375.png', fullPage: true });
if (voiceChecks) {
  check('Check-in, empty: says what to do first and why', /Check in to see your last four weeks here\./.test(await mainText()));
  await howThisWorks('Check-in, empty');
}
const checkins = [];
for (const c of [
  { day: day(-2), sleep_hours: 6, water: 4, energy: 2, line: 'Long day.' },
  { day: day(-1), sleep_hours: 7.5, water: null, energy: 4, line: null },
  { day: day(0), sleep_hours: 8, water: 6, energy: 3, line: 'Walked George before work.' },
]) checkins.push((await api('PUT', '/api/check-ins', c)).status);
check('the sample check-ins were made', checkins.every((s) => s === 200 || s === 201), checkins.join(', '));
await open('/check-in');
await page.screenshot({ path: shots + '/voice-' + prefix + '-checkin-375.png', fullPage: true });
if (voiceChecks) {
  const t = await mainText();
  check('Check-in: no sideways scroll', (await sideways()) <= 0);
  check('Check-in: it says who can see it, and that any part can be left out', /Only visible to you\. Fill in as much or as little as you like\./.test(t), t.slice(0, 260));
  check('Check-in: a part that was left out says blank', /Water: blank/.test(t) && !/not kept/.test(t));
  check('Check-in: a day already filled in says Save changes', await page.getByRole('button', { name: 'Save changes', exact: true }).isVisible());
  check('Check-in: no help in the way once there are check-ins', (await page.locator('main [data-how]:visible').count()) === 0);
}

// ---------------- Incident log ----------------
// This is a Life Is someone hosts, so the warning about whoever runs it is always on the page.
const incidentFacts = async (label) => {
  const said = (await page.locator('[data-private]').innerText()).replace(/\s+/g, ' ');
  check(`${label}: it says who can see it, and warns about whoever runs this Life Is`, /Only visible to you in the app\. Whoever runs this Life Is may be able to read it from its files or backups\./.test(said), said);
  check(`${label}: it says Life Is gives no advice`, /Life Is doesn't give advice\./.test(said), said);
  const rule = (await page.locator('main [data-lock-rule]').innerText()).replace(/\s+/g, ' ');
  check(`${label}: the 24 hour rule is on the page`, /change or delete an entry for 24 hours after you write it\. After that, it can only be added to\. What you add can't be changed\./.test(rule), rule);
};
await open('/incident-log');
await page.screenshot({ path: shots + '/voice-' + prefix + '-incident-empty-375.png', fullPage: true });
if (voiceChecks) {
  await incidentFacts('Incident log, empty');
  check('Incident log, empty: says what to do first and why', /Add an entry when something happens, so you have a record of it\./.test(await mainText()));
  await howThisWorks('Incident log, empty');
}
const incident = await api('POST', '/api/incidents', { happened_on: day(-2), happened_time: 'about 9 pm', what: 'The back door was open when we got home.', who: 'Charlie and Hank', kept: 'Four photos on my phone' });
const added = await api('POST', '/api/incidents/' + incident.json?.id + '/additions', { words: 'The landlord called back the next morning.' });
check('the sample incident was made', incident.status === 201 && added.status === 201, incident.status + ', ' + added.status);
await open('/incident-log');
await page.screenshot({ path: shots + '/voice-' + prefix + '-incident-375.png', fullPage: true });
if (voiceChecks) {
  await incidentFacts('Incident log');
  check('Incident log: no sideways scroll', (await sideways()) <= 0);
  check('Incident log: no help in the way once there are entries', (await page.locator('main [data-how]:visible').count()) === 0);
}
await page.getByRole('button', { name: /^Add to the entry of/ }).click(); await wait(400);
await page.locator('[data-entry]').first().screenshot({ path: shots + '/voice-' + prefix + '-incident-add-375.png' });
if (voiceChecks) check('Incident log: adding says it cannot be changed, before it is saved', /It's saved with the date and time, and can't be changed\./.test(await mainText()));
await formShot('+ New entry', 'incident-form');
if (voiceChecks) check('Incident log: the form says the 24 hour rule too', /24 hours/.test(await page.getByRole('dialog').locator('[data-lock-rule]').innerText()));
await page.keyboard.press('Escape'); await wait(300);

// ---------------- Caring for ----------------
const careFacts = async (label) => {
  const said = (await page.locator('[data-care-about]').innerText()).replace(/\s+/g, ' ');
  check(`${label}: it says who can see a page`, /Only you can see a page you add, unless you share it\./.test(said), said);
  check(`${label}: it says Life Is gives no medical advice`, /Life Is doesn't give medical advice\./.test(said), said);
};
await open('/care');
await page.screenshot({ path: shots + '/voice-' + prefix + '-care-empty-375.png', fullPage: true });
if (voiceChecks) {
  await careFacts('Caring for, empty');
  check('Caring for, empty: says what to do first and why', /Add the person you look after to keep their appointments, medicines and papers together\./.test(await mainText()));
  await howThisWorks('Caring for, empty');
}
await formShot('+ Add someone', 'care-person-form');
await page.keyboard.press('Escape'); await wait(300);
const other = await api('POST', '/api/users', { username: 'hank', password: PASS });
const cared = await api('POST', '/api/care', { name: 'Loretta Mae', relation: 'My mother', emergency: 'Call 911, then Dr. Ames.', note: 'Likes the window seat.' });
const carePath = '/care/' + cared.json?.id;
check('the sample person was added', other.status < 300 && cared.status === 201, other.status + ', ' + cared.status);
await open(carePath);
await page.screenshot({ path: shots + '/voice-' + prefix + '-care-new-375.png', fullPage: true });
const careMade = [];
for (const [part, body] of [
  ['visits', { kind: 'appointment', title: 'Heart clinic', day: day(3), time: '09:30', place: 'Oak Clinic', driver: 'Hank' }],
  ['contacts', { name: 'Dr. Ames', role: 'Heart doctor', phone: '555-0100' }],
  ['papers', { name: 'Power of attorney', where_kept: 'Gray folder in the desk' }],
  ['notes', { words: 'Ate well. Sounded cheerful on the phone.' }],
]) careMade.push((await api('POST', '/api' + carePath + '/' + part, body)).status);
check('her appointment, contact, paper and note were made', careMade.every((s) => s === 201), careMade.join(', '));
await open('/care');
await page.screenshot({ path: shots + '/voice-' + prefix + '-care-list-375.png', fullPage: true });
if (voiceChecks) {
  await careFacts('Caring for');
  check('Caring for: no sideways scroll', (await sideways()) <= 0);
  check('Caring for: no help in the way once there is someone', (await page.locator('main [data-how]:visible').count()) === 0);
}
await open(carePath);
await page.screenshot({ path: shots + '/voice-' + prefix + '-care-page-375.png', fullPage: true });
if (voiceChecks) {
  check("Their page: says it is only visible to you", (await page.locator('[data-care-who]').innerText()).trim() === 'Only visible to you.');
  check('Their page: the papers rule stays on the page', /Leave out the numbers on them\./.test(await page.locator('[data-papers-rule]').innerText()));
  check('Their page: sharing says what people can see and do, before it is shared', /can see everything here, including medicines, and add to the care log\. They can't change anything else\./.test((await page.locator('[data-care-part="Share"]').innerText()).replace(/\s+/g, ' ')));
  check('Their page: no sideways scroll', (await sideways()) <= 0);
}
await formShot('+ Add an appointment or ride', 'care-visit-form');
await page.keyboard.press('Escape'); await wait(300);
await formShot('+ Add a contact', 'care-contact-form');
await page.keyboard.press('Escape'); await wait(300);
await formShot('+ Add a paper', 'care-paper-form');
if (voiceChecks) check('The paper form: it names the numbers to leave out', /account, policy, ID and Social Security numbers/.test(await page.getByRole('dialog').innerText()));
await page.keyboard.press('Escape'); await wait(300);
// The red button, one tap before anything is deleted. It is the first button in the form; it is never tapped here.
await page.getByRole('button', { name: 'Change details', exact: true }).click(); await wait(600);
await page.getByRole('dialog').locator('form button[type=button]').first().click(); await wait(300);
await page.setViewportSize({ width: 375, height: 2600 }); await wait(400);
await page.getByRole('dialog').locator('form').screenshot({ path: shots + '/voice-' + prefix + '-care-delete-375.png' });
await page.setViewportSize({ width: 375, height: 812 }); await wait(300);
if (voiceChecks) {
  const said = (await page.getByRole('dialog').innerText()).replace(/\s+/g, ' ');
  check('Deleting someone: it names everything that goes, routines too, before the last tap', ['medicines', 'routines', 'appointments', 'rides', 'contacts', 'papers', 'care log'].every((w) => said.includes(w)), said.slice(-260));
}
await page.keyboard.press('Escape'); await wait(300);
check('opening the delete button deleted nothing', (await api('GET', '/api' + carePath)).status === 200);
await open(carePath + '/sheet');
await page.screenshot({ path: shots + '/voice-' + prefix + '-care-sheet-375.png', fullPage: true });
if (voiceChecks) check('The care sheet: it says it is made here and only leaves if you print or save it', /Made on this device\. It only leaves if you print or save it\./.test(await mainText()));

// ---------------- Jottings ----------------
await open('/jottings');
await page.screenshot({ path: shots + '/voice-' + prefix + '-jottings-empty-375.png', fullPage: true });
if (voiceChecks) {
  check('Jottings, empty: says it is only visible to you', (await page.locator('[data-jottings-private]').innerText()).trim() === 'Only visible to you.');
  check('Jottings, empty: says what to do first and why', /Jot down a thought, so you don't have to remember it\./.test(await mainText()));
  await howThisWorks('Jottings, empty');
}
const jotted = [];
for (const text of ['Call the vet about George', 'The blue pen is in the car', 'Buy two stamps']) jotted.push(await api('POST', '/api/jottings', { text }));
const checkedOff = await api('PUT', '/api/jottings/' + jotted[0].json?.id, { done: true });
check('the sample jottings were made', jotted.every((j) => j.status === 201) && checkedOff.status === 200, jotted.map((j) => j.status).join(', ') + ', ' + checkedOff.status);
await open('/jottings');
await page.locator('[data-checked-jottings] summary').click(); await wait(300);
// The red button on the first one, one tap before anything is deleted. It is never tapped here.
await page.locator('li[data-jotting]').first().locator('button').last().click(); await wait(300);
await page.screenshot({ path: shots + '/voice-' + prefix + '-jottings-375.png', fullPage: true });
if (voiceChecks) {
  const t = (await mainText()).replace(/\s+/g, ' ');
  check('Jottings: says it is only visible to you', (await page.locator('[data-jottings-private]').innerText()).trim() === 'Only visible to you.');
  check('Jottings: no sideways scroll', (await sideways()) <= 0);
  check('Jottings: no help in the way once there are some', (await page.locator('main [data-how]:visible').count()) === 0);
  check('Jottings: a day this year has no year on it', !new RegExp('[A-Z][a-z]{2} \\d{1,2}, ' + new Date().getFullYear()).test(t), t.slice(0, 200));
  check('Jottings: deleting asks first', /Yes, delete it/.test(t), t.slice(0, 240));
}
check('opening the delete button deleted no jotting', (await api('GET', '/api/jottings')).json?.length === 3);
// A list that can't be loaded says so. It never looks like an empty one.
if (voiceChecks) {
  await page.route('**/api/jottings', (route) => route.abort());
  await open('/jottings');
  const t = await mainText();
  check("Jottings that can't be loaded: the page says so, and does not look empty", /Your jottings couldn't be loaded\. Try again in a moment\./.test(t) && !/Jot down a thought/.test(t), t.slice(0, 200));
  await page.unroute('**/api/jottings');
}

// ---------------- Pantry ----------------
await open('/pantry');
await page.screenshot({ path: shots + '/voice-' + prefix + '-pantry-empty-375.png', fullPage: true });
if (voiceChecks) {
  check('Pantry, empty: says what to do first and why', /Add what you have, so you can see what's running low\./.test(await mainText()));
  await howThisWorks('Pantry, empty');
}
const food = [];
for (const item of [
  { name: 'Yogurt', quantity: 1, unit: 'cup', location: 'fridge', expires_on: day(-1), low_at: null },
  { name: 'Spinach', quantity: 1, unit: 'bag', location: 'fridge', expires_on: day(2), low_at: null },
  { name: 'Flour', quantity: 1, unit: 'lb', location: 'pantry', expires_on: null, low_at: 2 },
]) food.push((await api('PUT', '/api/kitchen/pantry', item)).status);
check('the sample food was made', food.every((s) => s === 200 || s === 201), food.join(', '));
await open('/pantry');
await page.screenshot({ path: shots + '/voice-' + prefix + '-pantry-375.png', fullPage: true });
if (voiceChecks) {
  const t = (await mainText()).replace(/\s+/g, ' ');
  check('Pantry: no sideways scroll', (await sideways()) <= 0);
  check('Pantry: the date lines say Check the dates, not Use soon or Going off', /Check the dates: /.test(t) && !/Use soon|Going off/i.test(t), t.slice(0, 260));
  const useUp = (await page.locator('[data-use-it-up]').innerText()).replace(/\s+/g, ' ');
  check('Pantry: Use it up has the spinach and leaves out the yogurt past its date', /Spinach/i.test(useUp) && !/yogurt|past its date/i.test(useUp), useUp);
  check('Pantry: the yogurt is still listed, marked past its date', /Yogurt past its date/.test(t), t.slice(0, 300));
  check('Pantry: no help in the way once there is food', (await page.locator('main :not([data-section="leftovers"]) > [data-how]:visible, main > [data-how]:visible').count()) === 0);
  await open('/');
  // The Pantry box is one line until tapped (unless a seal is waiting).
  await page.getByRole('button', { name: 'Open Pantry' }).click().catch(() => {}); await wait(500);
  const homeText = await mainText();
  check('Home: the date line says Check the dates, not Use soon', /Yogurt/.test(homeText) && /Check the dates:/.test(homeText) && !/Use soon/i.test(homeText));
  const homeUse = (homeText.match(/Use up soon:.*/) || [''])[0];
  check('Home: Use up soon has the spinach and leaves out the yogurt past its date', /spinach/i.test(homeUse) && !/yogurt/i.test(homeUse), homeUse);
  await open('/pantry');
}
await page.getByRole('button', { name: /Flour/ }).first().click(); await wait(500);
// A tap on a food shows its batches first; the form is behind "Edit food".
await page.getByRole('button', { name: 'Edit food' }).click(); await wait(500);
await page.getByRole('dialog').locator('form').screenshot({ path: shots + '/voice-' + prefix + '-pantry-form-375.png' });
if (voiceChecks) {
  // Deleting that fails says so, and the food is still there.
  await page.route('**/api/kitchen/pantry/*', (route) => (route.request().method() === 'DELETE' ? route.abort() : route.continue()));
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click(); await wait(600);
  check('Pantry: a delete that cannot reach Life Is says so, and keeps the form open', /Life Is can't be reached right now\./.test(await page.getByRole('dialog').innerText()));
  await page.unroute('**/api/kitchen/pantry/*');
}
await page.keyboard.press('Escape'); await wait(300);
if (voiceChecks) {
  await page.route('**/api/kitchen/pantry', (route) => route.abort());
  await open('/pantry');
  const t = await mainText();
  check("A pantry that can't be loaded says so, and does not look empty", /Your pantry couldn't be loaded\. Try again in a moment\./.test(t) && !/Add what you have/.test(t), t.slice(0, 200));
  await page.unroute('**/api/kitchen/pantry');
}

// ---------------- Prices ----------------
await open('/prices');
await page.screenshot({ path: shots + '/voice-' + prefix + '-prices-empty-375.png', fullPage: true });
if (voiceChecks) {
  check('Prices, empty: says what to do first and why', /to see how it changes\./.test(await mainText()) && (await page.locator('main a[href="/groceries"]').count()) >= 1);
  await howThisWorks('Prices, empty');
}
const store = await api('POST', '/api/shopping/stores', { name: 'Aldi', note: 'Closes at 8', adjust_days: 14 });
const line = await api('POST', '/api/kitchen/grocery', { label: 'Coffee' });
const listed = (await api('GET', '/api/kitchen/grocery')).json ?? [];
const coffee = listed.find((g) => /coffee/i.test(g.label))?.id;
const price = await api('PUT', '/api/shopping/prices/' + coffee, { cents: 899 });
check('the sample store and price were made', store.status === 201 && line.status === 201 && price.status === 200, [store.status, line.status, price.status].join(', '));
await open('/prices');
await page.screenshot({ path: shots + '/voice-' + prefix + '-prices-375.png', fullPage: true });
if (voiceChecks) {
  const t = (await mainText()).replace(/\s+/g, ' ');
  check('Prices: no sideways scroll', (await sideways()) <= 0);
  check('Prices: it counts items, not things', /1 item priced/.test(t) && !/\bthings? priced\b/.test(t), t.slice(0, 260));
  check('Prices: no help in the way once there is a price', (await page.locator('main [data-how]:visible').count()) === 0);
}
await page.getByRole('button', { name: /^Aldi/ }).click(); await wait(500);
await page.setViewportSize({ width: 375, height: 1600 }); await wait(300);
await page.getByRole('dialog').locator('form').screenshot({ path: shots + '/voice-' + prefix + '-prices-store-375.png' });
await page.setViewportSize({ width: 375, height: 812 }); await wait(300);
if (voiceChecks) {
  const t = (await page.getByRole('dialog').innerText()).replace(/\s+/g, ' ');
  check('The store form: it says what renaming and removing do, with How this works closed', /A new name also shows on its prices and coupons\./.test(t) && /its prices stay\. Its note, adjustment days and aisle order are deleted\./.test(t), t);
  await howThisWorks('The store form', { within: '[role=dialog]' });
}
await page.keyboard.press('Escape'); await wait(300);
if (voiceChecks) {
  await page.route('**/api/shopping/trends', (route) => route.abort());
  await open('/prices');
  const t = await mainText();
  check("Prices that can't be loaded: the page says so, and does not look empty", /Your prices couldn't be loaded\. Try again in a moment\./.test(t) && !/to see how it changes/.test(t), t.slice(0, 200));
  await page.unroute('**/api/shopping/trends');
}

await browser.close();
/** Now-and-then tools sit behind More: open it (once) before using one. */
async function openMore(p = page) {
  const more = p.getByRole('button', { name: 'More', exact: true });
  if ((await more.count()) && (await more.first().getAttribute('aria-expanded')) === 'false') { await more.first().click(); await p.waitForTimeout(250); }
}

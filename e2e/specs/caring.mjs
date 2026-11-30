// Caring for a parent, on a 375px phone: a person adds the one they look after (a household member with no sign-in), files an appointment and a ride
// with who is driving, a medicine in the ordinary Medicines list, a contact, a paper (by name and date only: a number is refused) and a care log note;
// the visits are on the calendar under their name; it is private, then shared with one person who can look and add to the log and nothing else; the
// care sheet is one page, the parts of it are chosen each time, and it is made on the device. Pictures at 375px of the list, the page, the forms and the sheet.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8051';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = (look = 'light') => browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: look, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => {
  page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message));
  page.on('dialog', (d) => d.accept());
};
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const short = (page, scope = 'main') => page.locator(`${scope} button, ${scope} a, ${scope} input, ${scope} select, ${scope} textarea, ${scope} summary`).evaluateAll((els) => els.filter((e) => !e.closest('[data-demo-banner]') && e.type !== 'file' && e.type !== 'checkbox' && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.textContent || e.getAttribute('aria-label') || e.type).trim().slice(0, 30)));
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA');

// ---- the person in charge, and two people ----
const chiefContext = await phone();
const chief = await chiefContext.newPage();
watch(chief, 'in charge');
await signIn(chief, 'boss', true);
for (const name of ['ana', 'bob']) await api(chief, 'POST', '/api/users', { username: name, password: PASS });

const anaContext = await phone();
const ana = await anaContext.newPage();
watch(ana, 'ana');
await signIn(ana, 'ana', false);

// ---- the list, empty, then adding the person ----
await ana.goto(base + '/care'); await wait(1500);
let main = await ana.locator('main').innerText();
check('the page says who it is for, that it is private, and that it gives no medical advice', /Only you can see a page you add, unless you share it/.test(main) && /doesn't give medical advice/.test(main) && /Add the person you look after/.test(main), main.slice(0, 300));
check('Caring for is one of the chips with Routines and Medicines', (await ana.locator('nav[aria-label="Routines, measures and medicines"] a', { hasText: 'Caring for' }).count()) === 1);
await ana.getByRole('button', { name: '+ Add someone' }).click(); await wait(600);
const person = ana.getByRole('dialog');
await person.getByLabel('Their name').fill('Loretta');
await person.getByLabel('How they are related').fill('My mother');
await person.getByLabel('What to do in an emergency').fill('Call 911. Then call Dr. Ames.\nShe is allergic to nothing we know of.');
await ana.screenshot({ path: `${shots}/caring-person-form-375.png` });
check('the form fits 375px and its controls are 44px tall or more', (await sideways(ana)) <= 0 && (await short(ana, '[role=dialog]')).length === 0, (await short(ana, '[role=dialog]')).join(', '));
await person.getByRole('button', { name: 'Save' }).click(); await wait(1800);
check('saving opens their page', /\/care\/\d+$/.test(ana.url()) && (await ana.locator('[data-care-name]').innerText()) === 'Loretta');
const careId = Number(ana.url().split('/').pop());
const list = (await api(ana, 'GET', '/api/care')).json;
check('they are kept as one of hers', list.mine.length === 1 && list.mine[0].name === 'Loretta' && list.shared.length === 0);
check('they are not in the household chores', !(await api(ana, 'GET', '/api/things/upkeep/members')).text.includes('Loretta'));

// ---- an appointment and a ride, with who is driving ----
await ana.getByRole('button', { name: '+ Add an appointment or ride' }).click(); await wait(600);
let form = ana.getByRole('dialog');
await form.getByLabel('What it is').fill('Heart clinic');
await form.getByLabel('Day').fill(inDays(2));
await form.getByLabel('Time').fill('09:30');
await form.getByLabel('Who is driving').fill('Hank');
await form.getByLabel('Where').fill('Oak Clinic');
await ana.screenshot({ path: `${shots}/caring-visit-form-375.png` });
check('the visit form fits 375px and its controls are 44px tall or more', (await sideways(ana)) <= 0 && (await short(ana, '[role=dialog]')).length === 0, (await short(ana, '[role=dialog]')).join(', '));
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
await ana.getByRole('button', { name: '+ Add an appointment or ride' }).click(); await wait(600);
form = ana.getByRole('dialog');
await form.getByRole('button', { name: 'Ride' }).click();
await form.getByLabel('What it is').fill('Ride to the pharmacy');
await form.getByLabel('Day').fill(inDays(1));
await form.getByLabel('Who is driving').fill('Charlie');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
let page1 = await ana.locator('[data-care-part="Appointments and rides"]').innerText();
check('both are listed soonest first, with who is driving', page1.indexOf('Ride to the pharmacy') < page1.indexOf('Heart clinic') && /Hank is driving/.test(page1) && /Charlie is driving/.test(page1) && /Oak Clinic/.test(page1), page1);

// ---- a contact, a paper (a number is refused), a note ----
await ana.getByRole('button', { name: '+ Add a contact' }).click(); await wait(600);
form = ana.getByRole('dialog');
await form.getByLabel('Contact name').fill('Dr. Ames');
await form.getByLabel('Who they are').fill('Heart doctor');
await form.getByLabel('Phone').fill('555-0100');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
check('the contact is listed, and its phone is a link to call', (await ana.locator('[data-contact="Dr. Ames"] a[href="tel:5550100"]').count()) === 1);
await ana.getByRole('button', { name: '+ Add a paper' }).click(); await wait(600);
form = ana.getByRole('dialog');
await form.getByLabel('Name of the paper').fill('Medicare card 123-45-6789');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1000);
check('a paper with a number on it is refused, and says why', /long number in this/.test(await form.innerText()) && (await ana.locator('[data-paper]').count()) === 0);
await form.getByLabel('Name of the paper').fill('Power of attorney');
await form.getByLabel('Its date').fill('2044-06-01');
await form.getByLabel('Where it is kept').fill('Gray folder in the desk');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1500);
check('the paper is kept by name, date and where', /Power of attorney/.test(await ana.locator('[data-paper]').innerText()) && /Gray folder/.test(await ana.locator('[data-paper]').innerText()));
await ana.getByLabel('A short note for today').fill('Ate well. Sounded cheerful on the phone.');
await ana.getByRole('button', { name: 'Add to the log' }).click(); await wait(1200);
check('the care log shows the note with the day', (await ana.locator('[data-note]').count()) === 1 && /Sounded cheerful/.test(await ana.locator('[data-note]').innerText()));

// ---- a medicine, through the ordinary Medicines list ----
await ana.locator('[data-medicines-link]').click(); await wait(1500);
check('the link opens the Medicines list for them', ana.url().endsWith(`/medicines?member=${list.mine[0].member_id}`) && /No medicines yet for Loretta/.test(await ana.locator('main').innerText()));
await ana.getByRole('button', { name: '+ Add a medicine' }).click(); await wait(600);
const med = ana.getByRole('dialog');
await med.getByLabel('Name *').fill('Zorbex');
await med.getByLabel('Dose', { exact: true }).fill('5 mg, one tablet');
await med.getByLabel("When it's taken").fill('With breakfast');
await med.getByLabel('How many are left').fill('30');
await med.getByRole('button', { name: 'Save' }).click(); await wait(1800);
const meds = (await api(ana, 'GET', '/api/medicines')).json;
check('it is the same Medicines list, kept for them', meds.mine.length === 1 && meds.mine[0].for_name === 'Loretta' && meds.mine[0].name === 'Zorbex');
await ana.goto(`${base}/care/${careId}`); await wait(1500);
check('their page shows the medicine with its dose and how many are left', /Zorbex, 5 mg, one tablet/.test(await ana.locator('[data-medicine]').innerText()) && /30 left/.test(await ana.locator('[data-medicine]').innerText()));

// ---- the page at 375px ----
check('no horizontal scroll on their page', (await sideways(ana)) <= 0);
const pageShort = await short(ana);
check('the controls on their page are 44px tall or more', pageShort.length === 0, pageShort.join(', '));
await ana.screenshot({ path: `${shots}/caring-page-375.png`, fullPage: true });
await ana.goto(base + '/care'); await wait(1200);
check('the list shows them with the next visit', /Loretta/.test(await ana.locator('main').innerText()) && /Next: Ride to the pharmacy/.test(await ana.locator('main').innerText()));
check('no horizontal scroll on the list, and its controls are 44px tall or more', (await sideways(ana)) <= 0 && (await short(ana)).length === 0, (await short(ana)).join(', '));
await ana.screenshot({ path: `${shots}/caring-list-375.png`, fullPage: true });

// ---- on the calendar under their name, with who is driving ----
await ana.goto(`${base}/calendar?day=${inDays(1)}`); await wait(1800);
const rideWeek = await ana.locator('main').innerText();
await ana.goto(`${base}/calendar?day=${inDays(2)}`); await wait(1800);
main = await ana.locator('main').innerText();
check('the visits are on the calendar under their name, with who is driving', /Loretta: Heart clinic/.test(main) && /Hank is driving/.test(main) && /Loretta: Ride to the pharmacy/.test(rideWeek) && /Charlie is driving/.test(rideWeek), main.slice(0, 400));
check('no horizontal scroll on the calendar with them', (await sideways(ana)) <= 0);
await ana.screenshot({ path: `${shots}/caring-calendar-375.png`, fullPage: true });
const digest = (await api(ana, 'GET', '/api/reminders/digest')).text;
check('no reminder carries their name or their visits', !/Loretta|Heart clinic/.test(digest));

// ---- private: nobody else sees any of it ----
const bobContext = await phone();
const bob = await bobContext.newPage();
watch(bob, 'bob');
await signIn(bob, 'bob', false);
async function sees(page, who, expected) {
  const everything = [(await api(page, 'GET', '/api/care')).text, (await api(page, 'GET', `/api/care/${careId}`)).text, (await api(page, 'GET', '/api/medicines')).text, (await api(page, 'GET', '/api/search?q=Zorbex')).text,
    (await api(page, 'GET', '/api/search?q=Heart')).text, (await api(page, 'GET', `/api/calendar?start=${inDays(0)}&days=7`)).text].join(' ');
  check(`${who}: ${expected ? 'sees' : 'does not see'} the person, their visits or their medicine anywhere`, (everything.includes('Heart clinic') || everything.includes('Zorbex')) === expected, expected ? 'not found' : 'it was found');
}
await sees(chief, 'the person in charge', false);
await sees(bob, 'bob', false);
check('bob cannot open their page or add to it', (await api(bob, 'GET', `/api/care/${careId}`)).status === 404 && (await api(bob, 'POST', `/api/care/${careId}/notes`, { words: 'x' })).status === 404 && (await api(bob, 'PUT', `/api/care/${careId}/sharing`, { people: [] })).status === 404);

// ---- shared with bob: he can look and add to the log, and nothing else ----
await ana.goto(`${base}/care/${careId}`); await wait(1500);
await ana.locator('[data-care-share]').getByLabel('bob').check(); await wait(1200);
check('sharing is kept: only bob', JSON.stringify((await api(ana, 'GET', `/api/care/${careId}`)).json.people) === JSON.stringify([(await api(ana, 'GET', `/api/care/${careId}`)).json.people_list.find((p) => p.name === 'bob').id]));
await sees(bob, 'bob, once shared,', true);
await sees(chief, 'the person in charge, still,', false);
await bob.goto(base + '/care'); await wait(1500);
main = await bob.locator('main').innerText();
check('bob reads it under Shared with you, with who keeps it', /Shared with you/.test(main) && /Kept by ana/.test(main) && !/Add the person you look after/.test(main), main.slice(0, 300));
await bob.locator('[data-care="Loretta"]').click(); await wait(1500);
main = await bob.locator('main').innerText();
check('bob sees the visits, the medicine, the contact and the paper', /Heart clinic/.test(main) && /Zorbex/.test(main) && /Dr\. Ames/.test(main) && /Power of attorney/.test(main));
check('bob has no Change, Add or share controls, only the log', (await bob.getByRole('button', { name: /^\+ Add an appointment|^\+ Add a contact|^\+ Add a paper|Change details/ }).count()) === 0 && (await bob.locator('[data-care-share]').count()) === 0 && /Kept by ana/.test(main));
await bob.getByLabel('A short note for today').fill('Called at noon. She was tired.');
await bob.getByRole('button', { name: 'Add to the log' }).click(); await wait(1200);
const notes = await bob.locator('[data-note]').allInnerTexts();
check('bob adds a note, and ana\'s is there too', notes.length === 2 && notes.some((n) => /tired/.test(n) && /you/.test(n)) && notes.some((n) => /cheerful/.test(n) && /ana/.test(n)));
check('bob can take away only his own note', (await bob.getByRole('button', { name: /Delete the note/ }).count()) === 1);
check('bob cannot change anything else', (await api(bob, 'POST', `/api/care/${careId}/visits`, { kind: 'ride', title: 'x', day: inDays(3) })).status === 404 && (await api(bob, 'PUT', `/api/care/${careId}`, { name: 'x' })).status === 404 && (await api(bob, 'DELETE', `/api/care/${careId}`)).status === 404);
check('bob sees the medicine in his own Medicines list as shared, and cannot change it', /Shared with you/.test((await (async () => { await bob.goto(base + '/medicines'); await wait(1500); return bob.locator('main').innerText(); })())) && (await api(bob, 'PUT', `/api/medicines/${meds.mine[0].id}`, { name: 'x' })).status === 404);
check('their visits are on bob\'s calendar too', /Loretta: Heart clinic/.test(await (async () => { await bob.goto(`${base}/calendar?day=${inDays(2)}`); await wait(1800); return bob.locator('main').innerText(); })()));
await bob.goto(`${base}/care/${careId}`); await wait(1500);
check('no horizontal scroll for bob, and his controls are 44px tall or more', (await sideways(bob)) <= 0 && (await short(bob)).length === 0, (await short(bob)).join(', '));
await bob.screenshot({ path: `${shots}/caring-shared-375.png`, fullPage: true });

// ---- the care sheet: chosen each time, one page, made on the device ----
await ana.goto(`${base}/care/${careId}/sheet`); await wait(1500);
main = await ana.locator('main').innerText();
check('the sheet page says it is made here and only leaves if you print or save it', /Made on this device\. It only leaves if you print or save it\./.test(main));
const boxes = ana.locator('[data-sheet-choices] input[type=checkbox]');
check('the four parts are offered, all on', (await boxes.count()) === 4 && (await boxes.evaluateAll((els) => els.every((e) => e.checked))));
check('the sheet holds the emergency words, the medicine, the contact and the routine part', await (async () => { const t = await ana.locator('[data-care-sheet]').innerText(); return /Call 911/.test(t) && /Zorbex/.test(t) && /Dr\. Ames/.test(t) && /555-0100/.test(t) && /Routines/.test(t); })());
check('no horizontal scroll on the sheet page, and its controls are 44px tall or more', (await sideways(ana)) <= 0 && (await short(ana)).length === 0, (await short(ana)).join(', '));
await ana.screenshot({ path: `${shots}/caring-sheet-375.png`, fullPage: true });
await ana.getByLabel('Contacts').uncheck(); await wait(300);
check('turning a part off takes it off the sheet', (await ana.locator('[data-sheet-part="contacts"]').count()) === 0 && (await ana.locator('[data-sheet-part="medicines"]').count()) === 1);
// What was chosen is not remembered: the next time, everything is on again.
await ana.goto(`${base}/care/${careId}/sheet`); await wait(1200);
check('the choice is made again each time: all on again', await boxes.evaluateAll((els) => els.every((e) => e.checked)));
// On paper: one letter page.
await ana.setViewportSize({ width: 816, height: 1056 });
await ana.emulateMedia({ media: 'print' }); await wait(600);
const sheet = await ana.locator('[data-care-sheet]').evaluate((el) => ({ h: el.getBoundingClientRect().height, w: el.getBoundingClientRect().width }));
check('printed, the sheet fits one letter page (10 inches of height or less)', sheet.h <= 960 && sheet.h > 100, JSON.stringify(sheet));
check('printed, only the sheet is on paper, with no buttons', (await ana.locator('main button:visible').count()) === 0);
await ana.emulateMedia({ media: 'screen' });
check('it is made on the device: the page asked the server for nothing new to print', (await ana.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\/api\/care\/\d+\/(print|share|link)/.test(r.name)).length)) === 0);

// ---- in the download ----
await ana.setViewportSize({ width: 375, height: 812 });
const zip = await api(ana, 'GET', '/api/export/everything.zip');
check('the download can be made with them in it', zip.status === 200);

// ---- taking them out takes it all ----
await ana.goto(`${base}/care/${careId}`); await wait(1500);
await ana.getByRole('button', { name: 'Change details' }).click(); await wait(600);
await ana.getByRole('dialog').getByRole('button', { name: 'Delete their page' }).click();
await ana.getByRole('dialog').getByRole('button', { name: 'Yes, delete it all' }).click(); await wait(1800);
check('they are taken out, with their medicines', /\/care$/.test(ana.url()) && (await api(ana, 'GET', '/api/care')).json.mine.length === 0 && (await api(ana, 'GET', '/api/medicines')).json.mine.length === 0);
check('bob no longer sees them', (await api(bob, 'GET', '/api/care')).json.shared.length === 0);
await browser.close();

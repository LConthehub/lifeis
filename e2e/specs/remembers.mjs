import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
// A home that remembers, at 375px: a jotting that ties itself to a project on a Yes, the project's story, search that
// finds the jotting under its own heading, Look back at a day a year ago and on Home, the year in review, a date that
// repeats every week, and the book of stories.
// Pictures: e2e/shots/remembers-*.png.
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
// Voice typing is not part of this walk-through (friendly-search covers the mic), so the browser's own is taken away.
await context.addInitScript(() => { try { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; } catch { /* left as it is */ } });
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5 && (await el.getAttribute('type')) !== 'checkbox') small.push((await el.innerText().catch(() => '')) || (await el.getAttribute('aria-label')) || el.toString()); } }
  return small;
};
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); return { status: r.status, json: t ? JSON.parse(t) : null }; }, [method, address, body]);
const shot = async (name) => { await page.screenshot({ path: `${shots}/remembers-${name}-375.png`, fullPage: true }); };
const day = (d) => d.toLocaleDateString('en-CA');
const today = new Date();
const lastYear = new Date(today); lastYear.setFullYear(today.getFullYear() - 1);
const yearAgo = day(lastYear);
const thatYear = lastYear.getFullYear();

await page.goto(base + '/'); await wait(1000);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// What the home already holds: a project, and a plan and a date from this day a year ago.
const car = (await send('POST', '/api/projects', { name: 'Crosstrek brakes' })).json;
say('a project, a plan and a date are there to remember', car?.id > 0
  && (await send('POST', '/api/plans', { name: 'Lake weekend', start_day: yearAgo, end_day: yearAgo })).status === 201
  && (await send('POST', '/api/calendar/events', { title: 'Dentist', day: yearAgo, time: '09:30' })).status === 201);

// ---------- a jotting ties itself, on a Yes ----------
await page.goto(base + '/'); await wait(1200);
const line = page.locator('[data-card="jot"]');
await page.locator('#jot-line').fill('Crosstrek brakes squeal when cold');
await page.locator('#jot-line').press('Enter'); await wait(1000);
const ask = line.locator('[data-tie-ask="project"]');
say('Home asks "Tie this to Crosstrek brakes?" under the new jotting', await ask.isVisible() && /Tie this to Crosstrek brakes\?/.test(await ask.innerText()));
const askSmall = await tooSmall([ask.locator('button')]);
say('Yes and No are 44px tall, and nothing scrolls sideways' + (askSmall.length ? ` (too small: ${askSmall})` : ''), askSmall.length === 0 && await noSideways());
await line.scrollIntoViewIfNeeded();
await shot('home-ask');
await ask.getByRole('button', { name: 'Yes' }).click(); await wait(900);
say('after Yes the question is gone', await line.locator('[data-tie-ask]').count() === 0);

await page.goto(base + '/jottings'); await wait(1200);
const row = page.locator('li[data-jotting]:visible').first();
say('the jotting says what it is tied to, with a way to untie it', /Tied to/.test(await row.innerText()) && await row.getByRole('link', { name: 'Crosstrek brakes' }).isVisible() && await row.getByRole('button', { name: /Untie/ }).isVisible());
say('no double brackets anywhere', !/\[\[|\]\]/.test(await page.locator('main').innerText()));
await row.locator('[data-tie-to]').click(); await wait(500);
const picker = page.locator('[data-tie-picker]');
await picker.getByLabel('What is it about?').fill('lake'); await wait(1200);
say('Tie to… looks up a plan by name', /Lake weekend/.test(await picker.innerText()));
const pickSmall = await tooSmall([picker.locator('input'), picker.locator('button')]);
say('the picker has 44px controls' + (pickSmall.length ? ` (too small: ${pickSmall})` : ''), pickSmall.length === 0 && await noSideways());
await picker.getByRole('button', { name: /Lake weekend/ }).click(); await wait(900);
say('a second tie shows beside the first', (await row.locator('[data-tied]').count()) === 2);
const rowSmall = await tooSmall([row.locator('button'), row.locator('a')]);
say('the jotting row has 44px controls' + (rowSmall.length ? ` (too small: ${rowSmall})` : ''), rowSmall.length === 0 && await noSideways());
await shot('jottings');
await row.getByRole('button', { name: 'Untie from Lake weekend' }).click(); await wait(900);
say('Untie takes one tie off and keeps the other', (await row.locator('[data-tied]').count()) === 1);

// ---------- its story ----------
await page.goto(`${base}/projects/${car.id}`); await wait(1500);
const story = page.locator('[data-story-card="project"]');
say('the project has a story with the jotting in it', await story.isVisible() && /Its story/.test(await story.innerText()) && /Crosstrek brakes squeal when cold/.test(await story.innerText()));
say('the story says the jotting is only visible to you', /Only visible to you\./.test(await story.locator('[data-story-own]').innerText()));
say('the story is under its year', (await story.locator('[data-story-year]').first().innerText()).trim() === String(today.getFullYear()));
const storySmall = await tooSmall([story.locator('button'), story.locator('a')]);
say('the story has 44px controls' + (storySmall.length ? ` (too small: ${storySmall})` : ''), storySmall.length === 0 && await noSideways());
await story.scrollIntoViewIfNeeded();
await shot('story');

// ---------- ask your house ----------
await page.goto(base + '/'); await wait(1200);
await page.getByRole('button', { name: 'Search everything in Life Is' }).click(); await wait(400);
await page.getByLabel('Search everything', { exact: true }).fill('crosstrek'); await wait(1400);
const kinds = await page.locator('[data-found-kind]').allInnerTexts();
say('search finds the project and the jotting, each under its own heading', kinds.length >= 2 && kinds.some((k) => /Jottings/i.test(k)) && kinds.some((k) => /Projects/i.test(k)));
await shot('search');
await page.keyboard.press('Escape'); await wait(300);

// ---------- look back ----------
await page.goto(base + '/look-back'); await wait(1500);
const back = page.locator('[data-look-back]');
say('Look back opens on this day a year ago', (await page.locator('[data-back-day]').inputValue()) === yearAgo);
say('the day holds the plan and the date from then', /Lake weekend/.test(await back.innerText()) && /Dentist/.test(await back.innerText()) && /9:30/.test(await back.innerText()));
say('this day in earlier years lists that year', await page.locator('[data-same-day]').isVisible() && new RegExp(String(thatYear)).test(await page.locator('[data-same-day]').innerText()));
const backSmall = await tooSmall([back.locator('button'), back.locator('a'), back.locator('input')]);
say('Look back has 44px controls and nothing scrolls sideways' + (backSmall.length ? ` (too small: ${backSmall})` : ''), backSmall.length === 0 && await noSideways());
await shot('look-back');
await back.getByRole('button', { name: 'The day before' }).click(); await wait(900);
say('a day with nothing says so', await page.locator('[data-back-empty]').isVisible());
say('the Calendar tab stays lit on Look back', await page.getByRole('link', { name: 'Calendar', exact: true }).first().isVisible());

await page.goto(base + '/'); await wait(1500);
const card = page.locator('[data-card="lookback"]');
say('Home has "This time last year" with the plan in it', await card.isVisible() && /This time last year/.test(await card.innerText()) && /Lake weekend/.test(await card.innerText()));
const cardSmall = await tooSmall([card.locator('a')]);
say('the Home card has 44px links' + (cardSmall.length ? ` (too small: ${cardSmall})` : ''), cardSmall.length === 0 && await noSideways());
await card.scrollIntoViewIfNeeded();
await shot('home-look-back');

// ---------- the year in review ----------
await page.goto(`${base}/look-back/year/${thatYear}`); await wait(1500);
const recap = page.locator(`[data-recap="${thatYear}"]`);
say(`the year in review is named "Life in ${thatYear}"`, (await page.locator('[data-recap-name]').innerText()).trim() === `Life in ${thatYear}`);
say('it counts the plan and the date', /1\s*plan held/.test((await recap.innerText()).replace(/\n/g, ' ')) && /Lake weekend/.test(await recap.innerText()));
const recapSmall = await tooSmall([recap.locator('button'), recap.locator('a')]);
say('the year in review has 44px controls and nothing scrolls sideways' + (recapSmall.length ? ` (too small: ${recapSmall})` : ''), recapSmall.length === 0 && await noSideways());
await shot('year');
await page.locator('[data-recap-newer]').click(); await wait(1200);
say('this year says it is so far, and counts the jotting', /so far/.test(await page.locator('main').innerText()) && /You wrote 1 jotting\./.test(await page.locator('[data-recap-jottings]').innerText()));

// ---------- a date that repeats ----------
await page.goto(base + '/calendar'); await wait(1200);
await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(500);
const form = page.locator('form').filter({ has: page.locator('[data-repeats]') });
await form.getByPlaceholder('e.g. Dentist').fill('Piano lesson');
await form.locator('[data-repeats]').selectOption('weekly'); await wait(300);
say('choosing Every week offers a last day', await form.locator('[data-repeat-until]').isVisible());
const formSmall = await tooSmall([form.locator('select'), form.locator('[data-repeat-until]')]);
say('Repeats and Last day are 44px tall' + (formSmall.length ? ` (too small: ${formSmall})` : ''), formSmall.length === 0 && await noSideways());
await form.locator('[data-repeats]').scrollIntoViewIfNeeded();
await shot('repeats-form');
await form.getByRole('button', { name: 'Save' }).click(); await wait(1200);
const twoWeeks = (await send('GET', `/api/calendar?start=${day(today)}&days=14`)).json.filter((e) => e.title === 'Piano lesson');
say('it is on the calendar this week and next, as one date', twoWeeks.length === 2 && twoWeeks.every((e) => e.repeats === 'weekly') && twoWeeks[0].id === twoWeeks[1].id);
say('the calendar says Every week under it', (await page.locator('[data-repeats-words]').first().innerText()).trim() === 'Every week');

// ---------- pass it on ----------
await page.goto(`${base}/projects/${car.id}`); await wait(1500);
await page.locator('[data-story-pass]').click(); await wait(1500);
const book = page.locator('[data-book]');
say('Pass it on opens a book with the project in it', new URL(page.url()).pathname === '/pass-it-on' && /Crosstrek brakes/.test(await book.innerText()) && /Our stories/.test(await book.innerText()));
say('your jotting stays out of the book until you check the box', !/squeal/.test(await book.innerText()));
await page.locator('[data-book-jottings]').check(); await wait(400);
say('checked, the jotting is in the book', /squeal/.test(await book.innerText()));
await page.locator('[data-book-find]').fill('lake'); await wait(1300);
await page.locator('[data-book-found]').getByRole('button', { name: /Lake weekend/ }).click(); await wait(1200);
say('a second story is added by looking it up', (await book.locator('[data-book-story]').count()) === 2 && /2 stories/.test(await book.innerText()));
await page.locator('[data-book-title]').fill('For the kids'); await wait(300);
say('the book takes the title you give it', /For the kids/.test(await book.innerText()));
const passSmall = await tooSmall([page.locator('[data-pass-it-on] button'), page.locator('[data-pass-it-on] input:not([type=checkbox])'), page.locator('[data-pass-it-on] select')]);
say('the book page has 44px controls and nothing scrolls sideways' + (passSmall.length ? ` (too small: ${passSmall})` : ''), passSmall.length === 0 && await noSideways());
await shot('book');
await page.reload(); await wait(1500);
say('the picks are still there after a reload', (await page.locator('[data-book] [data-book-story]').count()) === 2);

say('no failed requests or page errors' + (bad.length ? `: ${bad.join('; ')}` : ''), bad.length === 0);
await browser.close();

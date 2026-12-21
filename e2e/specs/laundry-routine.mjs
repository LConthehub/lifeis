// Laundry as a ready-made routine (owner, Dec 19, 2026): added in one tap, changed like any routine, one per person.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = async () => page.locator('main').innerText();
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tall = async (loc) => { for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) return false; } } return true; };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
const sam = (await send('POST', '/api/things/upkeep/members', { name: 'Sam' }).catch(() => null))?.find?.((m) => m.name === 'Sam') ?? null;

// ---------- the starter ----------
await page.goto(base + '/routines'); await wait(1200);
const row = page.locator('[data-starter="laundry"]');
say('Laundry is offered as a ready-made routine, with its steps counted', await row.isVisible() && /Wash, dry, fold and put away/.test(await row.innerText()) && /Laundry \(5\)/.test(await row.innerText()));
await row.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/laundry-1-starter-375.png', fullPage: true });
await page.getByRole('button', { name: 'Add Laundry' }).click(); await wait(900);
let t = await text();
say('one tap adds it, for you, with 5 steps', /Laundry/.test(t) && /Laundry: 5 steps/.test(t) && await page.locator('[data-routine="Laundry"]').getByText('For you').isVisible());
say('it stays on offer, so another person or load can have one', await page.locator('[data-starter="laundry"]').isVisible());

// ---------- changing it ----------
await page.getByRole('button', { name: 'Change Laundry' }).first().click(); await wait(700);
const steps = dialog.locator('[data-routine-step]');
say('the form shows the five steps', (await steps.count()) === 5);
const washer = steps.nth(1);
say('the washer step waits 45 minutes, and the wait list offers up to 1 hour', (await washer.getByLabel('Wait after this step').inputValue()) === '2700'
  && (await washer.getByLabel('Wait after this step').locator('option').allInnerTexts()).some((o) => o.includes('1 hour')));
say('it falls on Wednesday and Saturday', (await washer.getByRole('button', { name: 'Wednesday' }).getAttribute('aria-pressed')) === 'true' && (await washer.getByRole('button', { name: 'Saturday' }).getAttribute('aria-pressed')) === 'true');
say('the form fits 375px with 44px controls', await noSideways() && await tall(dialog.locator('select')));
await washer.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/laundry-2-change-375.png' });
// Every day, so today's front page has it whatever day the walk-through runs.
for (let i = 0; i < 5; i++) await steps.nth(i).getByLabel('Days', { exact: true }).selectOption('daily');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1000);
say('saved: it now says every day', (await send('GET', '/api/routines')).find((r) => r.name === 'Laundry')?.times[0].steps.every((s) => s.days === 'every day'));

// ---------- doing it ----------
await page.goto(base + '/'); await wait(1500);
const line = page.locator('[data-routine-row="Laundry"]');
say('the front page has Laundry, 0 of 5', await line.isVisible() && (await line.innerText()).includes('0 of 5 done'));
await line.getByRole('button', { name: 'Step by step' }).click(); await wait(600);
const go = page.locator('[data-go-through]');
await go.getByRole('button', { name: 'Done', exact: true }).click(); await wait(500);
say('after sorting, the washer step says to wait 45 min', (await go.locator('[data-step]').innerText()).includes('Start the washer') && (await go.locator('[data-wait]').innerText()).includes('Wait 45 min'));
await go.getByRole('button', { name: 'Start the timer' }).click(); await wait(1500);
say('the timer counts down from 45:00', /^(45:00|44:5\d)/.test((await go.locator('[data-timer]').innerText()).trim()));
say('Step by step fits 375px with 44px buttons', await noSideways() && await tall(go.locator('button')));
await page.screenshot({ path: shots + '/laundry-3-timer-375.png' });
await go.getByRole('button', { name: 'Done', exact: true }).click(); await wait(500);
say('then move it to the dryer, waiting 1 hour', (await go.locator('[data-step]').innerText()).includes('Move it to the dryer') && (await go.locator('[data-wait]').innerText()).includes('Wait 60 min'));
await go.getByRole('button', { name: 'Close' }).last().click(); await wait(500);

// ---------- one for a household member ----------
if (sam) {
  const made = await send('POST', '/api/routines/starters', { slug: 'laundry', for_member: sam.id });
  say('a second Laundry can be for a household member, on the chore chart', made?.who_kind === 'member');
} else say('a household member to give laundry to', false);

// ---------- in Spanish ----------
await page.evaluate(() => window.localStorage.setItem('lifeis.language', 'es'));
await page.goto(base + '/routines'); await wait(1200);
await page.locator('details[aria-label] summary').last().click(); await wait(400);
const es = await page.locator('[data-starter="laundry"]').innerText();
say('in Spanish the starter reads Lavar la ropa', es.includes('Lavar la ropa') && es.includes('Lavar, secar, doblar y guardar'));
await page.locator('[data-starter="laundry"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/laundry-4-spanish-375.png' });
await page.evaluate(() => window.localStorage.removeItem('lifeis.language'));

say('no failed requests or page errors' + (bad.length ? `: ${bad.join('; ')}` : ''), bad.length === 0);
await browser.close();

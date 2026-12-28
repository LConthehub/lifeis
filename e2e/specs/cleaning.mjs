// Cleaning, clicked through as a person would: the Cleaning set by room, a chore that takes turns, and Home.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
page.on('dialog', (d) => d.accept());
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }
const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

// The Cleaning set: two bathrooms, no entry, and only some jobs.
await page.goto(`${base}/things/upkeep`); await page.waitForTimeout(1200);
const sets = page.getByRole('region', { name: 'Ready-made sets' });
if (!(await sets.evaluate((e) => e.open))) await sets.locator('summary').first().click();
await sets.locator('[data-set="cleaning"] > button').click(); await page.waitForTimeout(400);
const picker = sets.locator('[data-cleaning]');
check('the Cleaning set asks for rooms first', await picker.getByText('Your rooms').isVisible() && await picker.getByText('Bathrooms').isVisible());
await picker.getByRole('button', { name: 'One more' }).first().click();
await picker.getByRole('checkbox', { name: 'Entry' }).uncheck();
check('two bathrooms show as Bathroom × 2', await picker.getByRole('heading', { name: 'Bathroom × 2' }).isVisible());
await picker.getByRole('list', { name: 'Jobs in Kitchen' }).getByRole('checkbox', { name: /Clean the oven/ }).uncheck();
check('the room picker fits a phone with no sideways scroll', await wide());
await page.screenshot({ path: `${shots}/cleaning-rooms-phone.png`, fullPage: true });
const button = picker.getByRole('button', { name: /^Add these \d+ jobs$/ });
const count = Number((await button.innerText()).match(/\d+/)[0]);
await button.click(); await page.waitForTimeout(2000);
const said = await picker.getByRole('status').innerText().catch(() => '');
check('adding says how many, and that Daily tidy is in Routines', said.includes(`Added ${count} jobs.`) && said.includes('Daily tidy is in Routines'), said);
const all = await page.evaluate(() => fetch('/api/things/upkeep').then((r) => r.json()));
check('jobs are named for their room, with no oven and no entry', all.some((j) => j.name === 'Bathroom 2: clean the toilet') && !all.some((j) => /oven|^Entry/.test(j.name)), String(all.length));
const routinesList = await page.evaluate(() => fetch('/api/routines').then((r) => r.json()));
const tidy = (Array.isArray(routinesList) ? routinesList : routinesList.routines ?? []).filter((r) => r.name === 'Daily tidy');
check('Daily tidy was added once, for everyone', tidy.length === 1 && tidy[0].for_user == null && tidy[0].for_member == null, JSON.stringify(tidy.map((r) => [r.for_user, r.for_member])));

// A chore that takes turns.
const ids = await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await post('/api/things/upkeep/members', { name: 'Sam' });
  const members = await post('/api/things/upkeep/members', { name: 'Ava' });
  const job = (await fetch('/api/things/upkeep').then((r) => r.json())).find((j) => j.name === 'Kitchen: mop the floor');
  return { job: job.id, sam: members.find((m) => m.name === 'Sam').id, ava: members.find((m) => m.name === 'Ava').id };
});
await page.goto(`${base}/things/upkeep/${ids.job}`); await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Change' }).first().click(); await page.waitForTimeout(600);
const turns = page.locator('[data-turns]');
check('a chore offers Take turns', await turns.isVisible());
await turns.getByRole('checkbox', { name: 'Sam' }).check();
await turns.getByRole('checkbox', { name: 'Ava' }).check();
check('the order is said back', (await turns.getByRole('status').innerText()).includes('Sam, Ava'));
await page.screenshot({ path: `${shots}/cleaning-turns-phone.png`, fullPage: true });
await page.getByRole('button', { name: /^Save/ }).click(); await page.waitForTimeout(1500);
const header = await page.locator('main').innerText();
check("the job says whose turn and who's next", header.includes("Sam's turn, then Ava"), header.slice(0, 300).replace(/\s+/g, ' '));
await page.evaluate((id) => fetch(`/api/things/upkeep/${id}/done`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), ids.job);
await page.reload(); await page.waitForTimeout(1200);
check('done passes the turn to the next person', (await page.locator('main').innerText()).includes("Ava's turn, then Sam"));

// Home: only today's cleaning. None of the new jobs is due today, so none shows.
await page.goto(`${base}/`); await page.waitForTimeout(2000);
const homeText = await page.locator('main').innerText();
check('Home shows no cleaning that is not due today', !/Kitchen: |Bathroom \d: |Bedroom: /.test(homeText));
check('Home fits a phone', await wide());
await page.screenshot({ path: `${shots}/cleaning-home-phone.png`, fullPage: true });
await browser.close();

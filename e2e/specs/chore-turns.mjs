// A chore that takes turns, on a 375px phone, over missed days: it stays with the same person, shown late, until it is done; a day
// logged afterwards does not move it; Undo gives it back; and whose turn it is can be put right without changing the order.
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
const main = () => page.locator('main').innerText();
const api = (method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.json();
}, [method, url, body]);
const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Three children, a daily chore, and Sam did it 9 days ago. Nobody has since.
for (const name of ['Sam', 'Ava', 'Cam']) await api('POST', '/api/things/upkeep/members', { name });
const members = await api('GET', '/api/things/upkeep/members');
const key = (name) => `m${members.find((m) => m.name === name).id}`;
const { id } = await api('POST', '/api/things/upkeep', { name: 'Wash the dishes', kind: 'chore', every_n: 1, every_unit: 'day', points: 2 });
await api('POST', `/api/things/upkeep/${id}/done`, { day: ago(9), by_member: Number(key('Sam').slice(1)) });

await page.goto(`${base}/things/upkeep/${id}`); await page.waitForTimeout(1200);
check('a chore with no turns has no Whose turn', (await page.locator('[data-turn-now]').count()) === 0);
await page.getByRole('button', { name: 'Change' }).first().click(); await page.waitForTimeout(600);
const turns = page.locator('[data-turns]');
check('Usually done by is there until people take turns', await page.getByLabel('Usually done by').isVisible());
for (const name of ['Sam', 'Ava', 'Cam']) await turns.getByRole('checkbox', { name }).check();
check('while they take turns, the turn says who does it', (await page.getByLabel('Usually done by').count()) === 0);
await page.getByRole('button', { name: /^Save/ }).click(); await page.waitForTimeout(1500);

// The turn is put right by hand: it is Ava's.
const pick = page.locator('[data-turn-now] select');
check('Whose turn starts with the first in the order', (await pick.locator('option:checked').innerText()) === 'Sam');
await pick.selectOption({ label: 'Ava' }); await page.waitForTimeout(1200);
check('picking Ava gives Ava the turn, with Cam still next', (await main()).includes("Ava's turn, then Cam"));
check('after 8 missed days it is late and still one turn', /Was due/.test(await main()), (await main()).slice(0, 200).replace(/\s+/g, ' '));
const box = await pick.boundingBox();
check('Whose turn is 44px tall or more and the page fits a phone', box.height >= 44 && await wide(), String(box.height));
await page.screenshot({ path: `${shots}/chore-turns-phone.png` });
await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/chore-turns-phone-dark.png` });
await page.emulateMedia({ colorScheme: 'light' });

// A missed day, logged now: the turn stays.
await api('POST', `/api/things/upkeep/${id}/done`, { day: ago(3), by_member: Number(key('Sam').slice(1)) });
await page.reload(); await page.waitForTimeout(1200);
check('a missed day logged afterwards leaves the turn', (await main()).includes("Ava's turn, then Cam"));

// Done once from the list: it goes on once. Undo gives it back.
await page.goto(`${base}/things/upkeep`); await page.waitForTimeout(1500);
check('the list says whose turn it is', (await main()).includes("Ava's turn"));
await page.screenshot({ path: `${shots}/chore-turns-list-phone.png` });
await Promise.all([1, 2].map(() => api('POST', `/api/things/upkeep/${id}/done`, {})));
await page.goto(`${base}/things/upkeep/${id}`); await page.waitForTimeout(1200);
check('two taps at once pass it on once', (await main()).includes("Cam's turn, then Sam"));
const done = (await api('GET', `/api/things/upkeep/${id}`)).done;
check('and are one line in the history, by Ava', done.length === 3 && done[0].by === 'Ava', JSON.stringify(done.map((d) => [d.day, d.by])));
await page.getByRole('button', { name: /Undo/ }).first().click(); await page.waitForTimeout(1200);
check('Undo gives it back to Ava', (await main()).includes("Ava's turn, then Cam"));

// The chore chart goes round from whose turn it is.
const chart = await api('GET', '/api/things/upkeep/chart?week=next');
const days = chart.groups.flatMap((p) => p.chores.filter((c) => c.name === 'Wash the dishes').flatMap((c) => c.days.map((on) => [on, p.who]))).sort().map(([, name]) => name);
check('the chart for next week has one person a day, in the order', days.length === 7 && days.every((name, i) => i === 0 || name === { Sam: 'Ava', Ava: 'Cam', Cam: 'Sam' }[days[i - 1]]), days.join(', '));

// Another adult, who is not in the turns: the chore is on their Upkeep page as its turn alone, and they can move it.
await api('POST', '/api/users', { username: 'ben', password: PASS });
const other = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage();
other.on('pageerror', (e) => check('no page errors for the other adult', false, e.message));
await other.goto(base + '/'); await other.waitForTimeout(1000);
await other.getByRole('textbox').first().fill('ben');
await other.locator('input[type=password]').fill(PASS);
await other.getByRole('button', { name: /Sign in/ }).first().click(); await other.waitForTimeout(2000);
const skip = other.getByText('Skip, show me everything');
if (await skip.isVisible().catch(() => false)) { await skip.click(); await other.waitForTimeout(1200); }
await other.goto(`${base}/things/upkeep`); await other.waitForTimeout(1500);
const theirs = other.locator('[data-other-turns]');
check("another adult's Upkeep lists the chore, with whose turn it is", /Wash the dishes/.test(await theirs.innerText()) && /Ava's turn · ana's job/.test(await theirs.innerText()), (await theirs.innerText()).replace(/\s+/g, ' '));
await theirs.scrollIntoViewIfNeeded();
await other.screenshot({ path: `${shots}/chore-turns-other-list-phone.png` });
await theirs.getByRole('link', { name: /Wash the dishes/ }).click(); await other.waitForTimeout(1200);
const seen = await other.locator('main').innerText();
check('its page shows the turn and nothing else', /Ava's turn, then Cam/.test(seen) && !/points|every day|Each time|Was due|Done|Change/.test(seen), seen.replace(/\s+/g, ' '));
await other.locator('[data-turn-now] select').selectOption({ label: 'Cam' }); await other.waitForTimeout(1200);
check('they move the turn and still see the chore, with no error', /Cam's turn, then Sam/.test(await other.locator('main').innerText()));
const small = await other.evaluate(() => ({ wide: document.documentElement.scrollWidth <= window.innerWidth + 1, short: [...document.querySelectorAll('[data-turn-only] select')].filter((e) => e.getBoundingClientRect().height < 44).length }));
check('their page fits a phone, with controls 44px tall or more', small.wide && small.short === 0);
await other.screenshot({ path: `${shots}/chore-turns-other-phone.png` });
await other.emulateMedia({ colorScheme: 'dark' }); await other.waitForTimeout(300);
await other.screenshot({ path: `${shots}/chore-turns-other-phone-dark.png` });
await page.reload(); await page.waitForTimeout(1200);
check('the person whose chore it is sees it too, with the history as it was', (await main()).includes("Cam's turn, then Sam") && (await api('GET', `/api/things/upkeep/${id}`)).done.length === 2);
await browser.close();

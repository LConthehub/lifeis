// Household people, on a 375px phone, with two adults signed in: a child and a pet added by one adult are seen by the other, any adult adds or renames,
// only a person in charge removes, the last person in charge cannot step down (said in words), and two copies of the same child or pet are offered to
// join (Join and Keep apart). The copies are made straight in the database, the way an older Life Is with two separate sign-ins would have left them.
// Pictures at 375px of the people list, the join card and the step-down refusal.
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import { openDatabase } from '../../server/src/database.ts';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8061';
// run.mjs starts this Life Is with this data folder, so the walk-through can add the copies an older Life Is would have left.
const DATA = path.join(tmpdir(), 'lifeis-e2e-household-people');
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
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
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} input`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.textContent || e.getAttribute('aria-label') || e.type).trim().slice(0, 30)));
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const household = (page) => page.locator('[data-household]');
const open = async (page) => { await page.goto(`${base}/settings/account`); await wait(1500); await household(page).scrollIntoViewIfNeeded(); };
const peopleText = async (page) => (await household(page).getByRole('list', { name: 'Children and pets' }).innerText().catch(() => '')).replace(/\s+/g, ' ');

// ---- the first sign-in, and two more adults ----
const bossContext = await phone();
const boss = await bossContext.newPage();
watch(boss, 'boss');
await signIn(boss, 'boss', true);
for (const name of ['ana', 'bob']) await api(boss, 'POST', '/api/users', { username: name, password: PASS });

// ---- the first sign-in adds a child and a pet ----
await open(boss);
let card = household(boss);
check('the first sign-in starts as a person in charge', /boss \(you\)\s*Person in charge/.test((await card.innerText()).replace(/\n/g, ' ')) && (await card.getByRole('button', { name: 'Step down' }).count()) === 1);
await card.getByLabel("A child's name").fill('Hank'); await card.getByRole('button', { name: 'Add a child' }).click(); await wait(900);
await card.getByLabel("A pet's name").fill('George'); await card.getByRole('button', { name: 'Add a pet' }).click(); await wait(900);
check('the child and the pet are listed', /Hank Child/.test(await peopleText(boss)) && /George Pet/.test(await peopleText(boss)), await peopleText(boss));

// ---- a second adult sees them, adds and renames, and cannot remove ----
const anaContext = await phone();
const ana = await anaContext.newPage();
watch(ana, 'ana');
await signIn(ana, 'ana', false);
await open(ana);
card = household(ana);
const seen = await peopleText(ana);
check('a second adult sees the same child and pet', /Hank/.test(seen) && /George/.test(seen) && /added by boss/.test(seen), seen);
check('the second adult is told only a person in charge removes someone, and has no Remove button', (await card.innerText()).includes('Only a person in charge can remove someone') && (await card.getByRole('button', { name: /^Remove/ }).count()) === 0);
await ana.screenshot({ path: `${shots}/household-people-list-375.png`, fullPage: false });
check('the list fits 375px and its controls are 44px tall or more', (await sideways(ana)) <= 0 && (await short(ana, '[data-household]')).length === 0, (await short(ana, '[data-household]')).join(', '));
await card.getByLabel("A child's name").fill('Charlie'); await card.getByRole('button', { name: 'Add a child' }).click(); await wait(900);
await card.getByRole('button', { name: 'Rename Charlie' }).click(); await wait(300);
await card.getByLabel('New name for Charlie').fill('Charles'); await card.getByRole('button', { name: 'Save' }).click(); await wait(900);
check('the second adult adds a child and renames it', /Charles/.test(await peopleText(ana)) && !/Charlie/.test(await peopleText(ana)), await peopleText(ana));
await card.getByRole('button', { name: 'Rename George' }).click(); await wait(300);
await card.getByLabel('New name for George').fill('George the dog'); await card.getByRole('button', { name: 'Save' }).click(); await wait(900);
check('and renames the pet', /George the dog/.test(await peopleText(ana)));
check('the first sign-in sees the new child and the new name', /Charles/.test(await (async () => { await open(boss); return peopleText(boss); })()) && /George the dog/.test(await peopleText(boss)));
const refusedDelete = await api(ana, 'DELETE', `/api/things/upkeep/members/${(await api(ana, 'GET', '/api/things/upkeep/members')).json[0].id}`);
check('asking the server to remove one is refused, in words', refusedDelete.status === 403 && /person in charge/.test(refusedDelete.text), refusedDelete.text);

// ---- the last person in charge cannot step down ----
await open(boss);
card = household(boss);
await card.getByRole('button', { name: 'Step down' }).click(); await wait(900);
const refusal = (await card.getByRole('alert').innerText().catch(() => '')).trim();
check('the only person in charge cannot step down, and is told so', /only person in charge/.test(refusal), refusal);
check('and is still in charge', (await card.getByRole('button', { name: 'Step down' }).count()) === 1);
await card.scrollIntoViewIfNeeded();
await boss.screenshot({ path: `${shots}/household-people-stepdown-375.png`, fullPage: false });

// ---- more than one person in charge; then either may step down ----
await card.getByRole('button', { name: 'Make ana a person in charge' }).click(); await wait(900);
check('a person in charge makes another', (await card.innerText()).replace(/\n/g, ' ').includes('ana'), '');
await open(ana);
card = household(ana);
check('now the second adult can remove', (await card.getByRole('button', { name: 'Remove Charles' }).count()) === 1 && (await card.getByRole('button', { name: 'Step down' }).count()) === 1);
await open(boss);
await household(boss).getByRole('button', { name: 'Step down' }).click(); await wait(900);
check('with two in charge, one steps down', (await household(boss).getByRole('button', { name: 'Step down' }).count()) === 0 && /Only a person in charge can remove someone/.test(await household(boss).innerText()));

// ---- two copies of the same child and pet: offered to join, never joined by themselves ----
// Written as an older Life Is with separate sign-ins would have left them: ana's own Hank and her own George, beside the household's.
const ids = (await api(ana, 'GET', '/api/household')).json.adults;
const anaId = ids.find((a) => a.name === 'ana').id;
const mine = await openDatabase(DATA, path.join(DATA, 'keys'));
await mine.db.run("INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, 'hank', 'now', 1)", [anaId]);
await mine.db.run("INSERT INTO pets (owner_id, name, species, created_at, updated_at, shared) VALUES (?, 'George the dog', 'dog', 'now', 'now', 1)", [anaId]);
mine.close();
await open(ana);
card = household(ana);
const offers = card.locator('[data-join-offer]');
check('each copy is offered, in a plain sentence', (await offers.count()) === 2 && (await card.innerText()).includes('You and boss both have Hank. Join them into one?') && (await card.innerText()).includes('both have George the dog. Join them into one?'), (await card.innerText()).slice(0, 500));
check('nothing was joined by itself', /Hank/.test(await peopleText(ana)) && (await peopleText(ana)).match(/Hank/gi).length === 2);
await offers.first().scrollIntoViewIfNeeded();
await ana.screenshot({ path: `${shots}/household-people-join-375.png`, fullPage: false });
check('the join card fits 375px and its buttons are 44px tall or more', (await sideways(ana)) <= 0 && (await short(ana, '[data-join-offer]')).length === 0, (await short(ana, '[data-join-offer]')).join(', '));
// Keep apart for the child: the card goes and stays gone. Join for the pet: they become one.
await offers.filter({ hasText: 'Hank' }).getByRole('button', { name: 'Keep apart' }).click(); await wait(900);
check('Keep apart ends the offer and keeps both', (await offers.count()) === 1 && (await peopleText(ana)).match(/Hank/gi).length === 2);
await offers.first().getByRole('button', { name: 'Join', exact: true }).click(); await wait(1200);
check('Join makes the pet one', (await offers.count()) === 0 && (await peopleText(ana)).match(/George the dog/g).length === 1, await peopleText(ana));
await open(ana);
check('and it stays that way', (await offers.count()) === 0 && (await peopleText(ana)).match(/Hank/gi).length === 2);
check('nothing slid sideways, and there were no errors on the way', (await sideways(ana)) <= 0 && !results.some((r) => r.startsWith('FAIL')));

await browser.close();

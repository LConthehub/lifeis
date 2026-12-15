// Pictures of the family screen, on a throwaway Life Is filled with a made-up week. Run it on a computer that has
// Chrome or Chromium (the cloud computers that build Life Is can't download one):
//
//   cd frontend && npx vite build && cd ..
//   node e2e/family-screen-shots.mjs              pictures go in e2e/shots/family-*.png
//   node e2e/family-screen-shots.mjs --fill-only  start it, fill it, print the address and the sign-ins, and wait (Ctrl+C ends it)
//
// Pictures taken: a landscape photo frame (1280 x 800), a portrait one (800 x 1280), a phone (375 x 812), the screen
// resting, its menu and the phone one in Spanish, and the Family screen block in Settings on a phone. It also says whether any page scrolls sideways.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fillOnly = process.argv.includes('--fill-only');
const PASS = 'a-long-made-up-password';
const port = await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const data = mkdtempSync(path.join(tmpdir(), 'lifeis-family-shot-'));
const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: root, stdio: 'ignore',
  env: { ...process.env, DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: 'frontend/dist' } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 300; i += 1) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }

/** Asks Life Is as a signed-in person would, keeping the cookie. */
function person() {
  let cookie = '';
  return async (method, address, body) => {
    const answer = await fetch(base + address, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = answer.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await answer.text();
    if (answer.status >= 400) throw new Error(`${method} ${address}: ${answer.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
}
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function fill() {
  const owner = person();
  await owner('POST', '/api/auth/setup', { username: 'owner', password: PASS });
  for (const [title, on, time] of [['Soccer practice', 0, '17:30'], ['Movie night', 0, '19:00'], ['Pumpkin patch', 2, '10:00'], ['Dentist for the kids', 3, '15:15'], ['Grandparents visit', 5, null]]) {
    await owner('POST', '/api/calendar/events', { title, day: day(on), time });
  }
  await owner('POST', '/api/calendar/events', { title: 'Gift shopping', day: day(1), just_me: true }); // never on the screen
  for (const [title, on] of [['Chili and cornbread', 0], ['Tacos', 1], ['Pot roast', 3]]) await owner('POST', '/api/kitchen/plan', { day: day(on), meal: 'dinner', title });
  await owner('POST', '/api/things/upkeep', { name: 'Take out the trash', kind: 'chore', every_n: 1, every_unit: 'week', first_due: day(0) });
  await owner('POST', '/api/things/upkeep', { name: 'Water the plants', kind: 'chore', every_n: 3, every_unit: 'day', first_due: day(1) });
  await owner('POST', '/api/things/upkeep', { name: 'Change the furnace filter', every_n: 3, every_unit: 'month', first_due: day(4) });
  await owner('POST', '/api/things/upkeep', { name: 'Electric bill', kind: 'bill', amount_cents: 12000, every_n: 1, every_unit: 'month', first_due: day(2) }); // never on the screen
  for (const label of ['Milk', 'Eggs', 'Apples', 'Coffee', 'Paper towels', 'Cinnamon']) await owner('POST', '/api/kitchen/grocery', { label });
  const kind = (await owner('POST', '/api/things/kinds', { name: 'Household' }))[0];
  const hall = (await owner('POST', '/api/things/places', { name: 'Hall closet' }))[0];
  const kitchen = (await owner('POST', '/api/things/places', { name: 'Kitchen' })).find((p) => p.name === 'Kitchen');
  const drawer = (await owner('POST', '/api/things/places', { name: 'Junk drawer', parent_id: kitchen.id })).find((p) => p.name === 'Junk drawer');
  for (const [name, place] of [['Scissors', drawer.id], ['Tape measure', drawer.id], ['Extension cord', hall.id], ['Board games', hall.id], ['Percolator', kitchen.id]]) {
    await owner('POST', '/api/things/items', { kind_id: kind.id, name, place_id: place });
  }
  await owner('POST', '/api/media', { type: 'film', title: 'The Great Pumpkin' });
  const made = await owner('POST', '/api/household/signins', { kind: 'family', name: 'Family room', username: 'familyroom', password: PASS });
  return made.id;
}

let browser;
try {
  await fill();
  if (fillOnly) {
    console.log(`Life Is is at ${base}\nFamily screen: familyroom / ${PASS}\nOwner: owner / ${PASS}\nCtrl+C to stop.`);
    await new Promise(() => {});
  }
  const { chromium } = await import('playwright-core');
  const { browserChoice } = await import('./browser.mjs');
  browser = await chromium.launch({ ...browserChoice, headless: true });
  const out = path.join(root, 'e2e', 'shots');
  mkdirSync(out, { recursive: true });
  const signIn = async (page, username) => {
    await page.goto(base + '/');
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill(PASS);
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

  for (const [name, width, height] of [['frame-landscape', 1280, 800], ['frame-portrait', 800, 1280], ['phone', 375, 812]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: 'light' });
    const page = await ctx.newPage();
    await signIn(page, 'familyroom');
    await page.waitForSelector('[data-family-screen] main section');
    await page.getByLabel('Where is it?').fill('scissors');
    await page.waitForTimeout(1200);
    console.log(`${name}: sideways scroll ${await sideways(page)}`);
    await page.screenshot({ path: path.join(out, `family-${name}.png`), fullPage: name === 'phone' });
    if (name === 'frame-landscape') {
      await page.getByRole('button', { name: 'Family room' }).click();
      await page.getByRole('button', { name: 'Rest the screen now' }).click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, 'family-resting.png') });
    }
    if (name === 'phone') {
      // The same screen in Spanish, chosen from its own menu (a family screen can't open Settings).
      await page.getByRole('button', { name: 'Family room' }).click();
      await page.screenshot({ path: path.join(out, 'family-menu.png') });
      await page.locator('[data-family-language] [lang=es]').click();
      await page.waitForTimeout(2500);
      console.log(`phone in Spanish: sideways scroll ${await sideways(page)}`);
      await page.screenshot({ path: path.join(out, 'family-phone-es.png'), fullPage: true });
    }
    await ctx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('settings: page error', e.message));
  await signIn(page, 'owner');
  await page.getByLabel('Password').waitFor({ state: 'detached' }); // signed in, before moving on
  await page.waitForSelector('main');
  await page.getByRole('dialog').getByRole('button', { name: 'Set up Life Is' }).click(); // the first-time window
  await page.waitForTimeout(1500);
  await page.goto(base + '/settings/people');
  const block = page.locator('[data-family-screen-settings]');
  await block.scrollIntoViewIfNeeded({ timeout: 15000 }).catch(async (e) => { await page.screenshot({ path: path.join(out, 'family-settings-missing.png') }); throw e; });
  await page.waitForTimeout(800);
  console.log(`settings: sideways scroll ${await sideways(page)}`);
  await block.screenshot({ path: path.join(out, 'family-settings.png') });
  await ctx.close();
  console.log(`Pictures are in ${out}`);
} finally {
  await browser?.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

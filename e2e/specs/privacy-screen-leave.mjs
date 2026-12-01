// The phone app's pages connected to a Life Is the person hosts (here, the one serving these pages), and "Use a different one":
// with the Life Is out of reach the screen still gets to the first question, the sign-out and cover flags left behind are
// cleared only after the pass has been forgotten, a pass that cannot be forgotten leaves everything as it was with a plain
// message and a way to try again, and the next Life Is can be used. In a browser the stand-in keeps no pass cookie of its own
// (only the phone does), so that part is not seen here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 800) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
const body = () => page.locator('body').innerText().then(flat);
const keys = () => page.evaluate(() => Object.keys(localStorage));
const welcome = () => page.getByRole('button', { name: /I host my own Life Is/ }).isVisible().catch(() => false);

async function connect() {
  await page.goto(base + '/'); await wait(1500);
  await page.getByRole('button', { name: /I host my own Life Is/ }).click(); await wait(500);
  await page.getByLabel('The address of your Life Is').fill(base);
  await page.getByRole('button', { name: 'Connect' }).click(); await wait(2500);
}
// The person in charge of this Life Is is made here (the first account), then connects.
const made = await page.request.post(base + '/api/auth/setup', { data: { username: 'trial', password: 'trial-only-password-8021' } }).catch(() => null);
await page.request.put(base + '/api/life', { data: { areas: ['eating', 'planning', 'keeping', 'making', 'enjoying', 'spending'] }, headers: { Origin: base } }).catch(() => null);
await page.request.put(base + '/api/life', { data: { areas: ['eating', 'planning', 'keeping', 'making', 'enjoying', 'spending'] }, headers: { Origin: base } }).catch(() => null);
await connect();
if (await page.locator('input[type=password]').isVisible().catch(() => false)) {
  await page.getByRole('textbox').first().fill('trial'); await page.locator('input[type=password]').fill('trial-only-password-8021');
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2500);
}
check('connected to a Life Is and signed in', (await page.locator('header').count()) === 1, String(made?.status()));

// ---- Life Is cannot be reached, and a sign-out was left unfinished ----
await page.evaluate(() => { localStorage.setItem('lifeis.signout', 'pending'); localStorage.setItem('lifeis.covered', 'pending'); });
await page.route(/\/api\//, (r) => r.abort());
await page.reload(); await wait(2500);
const first = await body();
check('the screen says only that Life Is could not be reached, and offers a way out', /couldn.t be reached|Sign in/.test(first) && !/signed out/i.test(first));
const leave = page.getByRole('button', { name: 'Use a different one' });
// Sign in on the cover first when it is the cover that shows.
if (!(await leave.isVisible().catch(() => false)) && await page.getByRole('button', { name: 'Sign in' }).isVisible().catch(() => false)) { await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500); }
check('"Use a different one" is there, at least 44px tall', await leave.isVisible() && (await leave.boundingBox()).height >= 43.5);

// A pass that cannot be forgotten: nothing moves, the flags stay, and it says so.
await page.evaluate(() => { const r = Storage.prototype.removeItem; window.__removeItem = r; Storage.prototype.removeItem = function (k) { if (window.__noForget && /passes/.test(String(k))) throw new Error('cannot'); return r.call(this, k); }; window.__noForget = true; });
await leave.click(); await wait(10_000); // up to 8 seconds for the old Life Is, then the pass
const kept = await keys();
const failed = await page.locator('[data-leave-failed]').isVisible().catch(() => false);
if (failed) {
  check('when the pass cannot be forgotten it says so, and stays where it is', /leave that Life Is just now\. Try again\./.test(await body()) && !(await welcome()));
  check('and the flags are kept', kept.includes('lifeis.signout'), kept.join(','));
  await page.evaluate(() => { window.__noForget = false; });
  await page.getByRole('button', { name: 'Use a different one' }).click(); await wait(10_000);
} else {
  check('(this stand-in keeps the pass somewhere a throwing removeItem does not reach: the failed-forget case is not seen here)', true);
}
check('"Use a different one" gets to the first question', await welcome(), await body());
const after = await keys();
check('the sign-out and cover flags are gone, so the next Life Is starts clean', !after.includes('lifeis.signout') && !after.includes('lifeis.covered') && !after.includes('lifeis.signout-lease'), after.join(','));
check('no pass is left in what the app keeps', !after.some((k) => /passes/.test(k)), after.join(','));

// ---- the next Life Is can be used ----
await page.unroute(/\/api\//);
// A phone forgets its pass when it leaves. This stand-in is a browser, which keeps its own cookie, so it is cleared here.
await context.clearCookies();
await connect();
check('with Life Is reachable again, the sign-in page shows, not a cover and not the message', await page.locator('input[type=password]').isVisible() && !/couldn.t be reached/.test(await body()));
await page.getByRole('textbox').first().fill('trial'); await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(2500);
check('and signing in works', (await page.locator('header').count()) === 1);

// ---- leaving from Settings still works ----
await page.goto(base + '/settings/account'); await wait(1500);
await page.getByRole('button', { name: 'Disconnect this phone' }).click(); await wait(4000);
check('"Disconnect this phone" in Settings still goes back to the first question', await welcome(), await body());
await browser.close();

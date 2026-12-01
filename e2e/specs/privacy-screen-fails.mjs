// Clearing the screen when things go wrong, on a Life Is with a sign-in. Sample people only.
// A sign-out Life Is can't confirm (no answer, or a 500) is never reported as done, for Sign out, for the idle time and for
// Hide; a reload does not open the account; it is finished once Life Is is back. A slow logout answer can't end a new sign-in,
// in this tab or a second one. A touch after a long sleep with Life Is out of reach clears the page. A page that scrolls itself
// is not use. A failed load of the person's idle time is tried again. A new sign-in is not cut short by an old time kept in
// storage. Reminders opens on a Life Is that does not send "say what each thing is". A 404 from /api/auth/active stops the
// pings. Focus goes back to where it was after "Stay signed in".
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
const browser = await chromium.launch({ ...browserChoice, headless: true });
const open = async (clock = false) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true });
  if (clock) await context.clock.install({ time: new Date() });
  return context;
};
const watch = (page, who) => { page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message)); page.on('dialog', (d) => d.accept()); };
async function signIn(page) {
  await page.goto(base + '/'); await wait(900);
  await page.getByRole('textbox').first().fill('trial');
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);
}
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const whoIs = async (page) => (await api(page, 'GET', '/api/auth/status')).json?.user?.username ?? null;
const body = (page) => page.locator('body').innerText().then(flat);
const hasHeader = (page) => page.locator('header').count().then((n) => n > 0);
const onSignIn = (page) => page.locator('input[type=password]').isVisible().catch(() => false);
const pending = (page) => page.locator('[data-signout-pending]').isVisible().catch(() => false);
const flag = (page) => page.evaluate(() => localStorage.getItem('lifeis.signout'));
const LOGOUT = /\/api\/auth\/logout$/;
const SAYS_SIGNED_OUT = /signed out|You were signed/i;

// ---- Sign out, Life Is out of reach: no answer, then a 500 ----
for (const [how, handler] of [['no answer', (r) => r.abort()], ['a 500', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"broken"}' })]]) {
  const ctx = await open(); const p = await ctx.newPage(); watch(p, `sign out, ${how}`);
  await signIn(p);
  await p.goto(base + '/settings/account'); await wait(1000);
  await p.route(LOGOUT, handler);
  await p.getByRole('button', { name: 'Sign out', exact: true }).click(); await wait(1500);
  check(`sign out with ${how}: only a plain message and Try again, nothing says signed out`, await pending(p) && !SAYS_SIGNED_OUT.test(await body(p)) && /may still be signed in here/.test(await body(p)) && await p.getByRole('button', { name: 'Try again' }).isVisible(), await body(p));
  check(`${how}: the account is not on the screen, and the sign-in page is not either`, !(await hasHeader(p)) && !(await onSignIn(p)));
  check(`${how}: the flag says it is not finished`, (await flag(p)) === 'pending');
  const asked = [];
  p.on('request', (r) => { if (r.url().includes('/api/auth/status')) asked.push(r.url()); });
  await p.reload(); await wait(1500);
  check(`${how}: a reload does not open the account, and asks nobody who is signed in`, await pending(p) && !(await hasHeader(p)) && asked.length === 0, `${asked.length}`);
  const tab = await ctx.newPage(); await tab.route(LOGOUT, handler); await tab.goto(base + '/'); await wait(1500);
  check(`${how}: a new tab does not open it either`, await pending(tab) && !(await hasHeader(tab)));
  await tab.close();
  await p.unroute(LOGOUT);
  await p.getByRole('button', { name: 'Try again' }).click(); await wait(1500);
  check(`${how}: once Life Is is back it is finished, and then the sign-in page shows`, await onSignIn(p) && (await flag(p)) === null && (await whoIs(p)) === null);
  await ctx.close();
}

// ---- idle, Life Is out of reach ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'idle');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 }); await p.reload(); await wait(1500);
  await p.route(LOGOUT, (r) => r.abort());
  await ctx.clock.fastForward('05:10'); await wait(1500);
  check('idle with no way to reach Life Is: no "You were signed out", the account is gone from the screen', await pending(p) && !SAYS_SIGNED_OUT.test(await body(p)) && !(await hasHeader(p)), await body(p));
  await p.unroute(LOGOUT);
  await p.getByRole('button', { name: 'Try again' }).click(); await wait(1500);
  check('then the sign-in page says why, now that Life Is has confirmed it', await onSignIn(p) && /You were signed out because nobody was using Life Is\./.test(await body(p)) && (await whoIs(p)) === null);
  await ctx.close();
}

// ---- Hide, with a 500 ----
{
  const ctx = await open(); const p = await ctx.newPage(); watch(p, 'hide 500');
  await p.addInitScript(() => { try { localStorage.setItem('lifeis.hide-now', '1'); } catch { /* blocked */ } });
  await signIn(p);
  await p.route(LOGOUT, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"broken"}' }));
  await p.getByRole('button', { name: 'Hide now' }).click(); await wait(1500);
  check('Hide with a 500: covered, not confirmed', await p.locator('[data-cover]').isVisible() && (await flag(p)) === 'pending' && (await body(p)) === 'Sign in');
  await p.reload(); await wait(1200);
  check('and a reload stays covered', await p.locator('[data-cover]').isVisible());
  await p.unroute(LOGOUT);
  await p.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);
  check('with Life Is back, Sign in finishes the sign-out first and shows the sign-in page', await onSignIn(p) && (await flag(p)) === null && (await whoIs(p)) === null);
  await ctx.close();
}

// ---- a slow logout answer can't end a new sign-in, here or in a second tab ----
{
  const ctx = await open(); const a = await ctx.newPage(); watch(a, 'slow logout');
  await signIn(a);
  const b = await ctx.newPage(); await b.goto(base + '/calendar'); await wait(1200);
  await a.goto(base + '/settings/account'); await wait(900);
  let release = null; let logouts = 0;
  await ctx.route(LOGOUT, async (route) => { logouts += 1; await new Promise((r) => { release = r; setTimeout(r, 3000); }); await route.continue(); });
  await a.getByRole('button', { name: 'Sign out', exact: true }).click(); await wait(800);
  check('while the logout is slow, the sign-in page waits, with its buttons off', await onSignIn(a) && await a.getByRole('button', { name: 'Sign in' }).isDisabled() && !SAYS_SIGNED_OUT.test(await body(a)), await body(a));
  await wait(300);
  check('the second tab is cleared too, and also waits', await onSignIn(b) && await b.getByRole('button', { name: 'Sign in' }).isDisabled());
  await b.getByRole('textbox').first().fill('trial').catch(() => {}); await b.locator('input[type=password]').fill(PASS).catch(() => {});
  await b.locator('form').evaluate((f) => f.requestSubmit()).catch(() => {});
  await wait(500);
  check('a sign-in tried meanwhile does not go through: the second tab is still waiting and shows no account', await b.getByRole('button', { name: 'Sign in' }).isDisabled() && !(await hasHeader(b)));
  await wait(3500);
  check('one logout request was sent for both tabs', logouts === 1, String(logouts));
  check('when it is confirmed, the sign-in page is open again with its note', !(await a.getByRole('button', { name: 'Sign in' }).isDisabled()));
  await a.getByRole('textbox').first().fill('trial'); await a.locator('input[type=password]').fill(PASS);
  await a.getByRole('button', { name: 'Sign in' }).click(); await wait(2200);
  check('the new sign-in works and the late answer did not end it', await hasHeader(a) && (await whoIs(a)) === 'trial');
  await wait(1500);
  check('and it is still there a moment later', await hasHeader(a) && (await whoIs(a)) === 'trial');
  await ctx.close();
}

// ---- a touch after a long sleep, Life Is out of reach ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'sleep');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 }); await p.reload(); await wait(1500);
  await ctx.clock.pauseAt(new Date(Date.now() + 5000)); // timers stop, as when a laptop sleeps
  await ctx.clock.setSystemTime(new Date(Date.now() + 60 * 60_000));
  await p.route('**/api/**', (r) => r.abort());
  await p.mouse.click(120, 400); await wait(1200);
  check('a touch after the sleep does not count as use: the page clears even with Life Is out of reach', !(await hasHeader(p)) && !SAYS_SIGNED_OUT.test(await body(p)), await body(p));
  await ctx.close();
}

// ---- a page that scrolls itself is not use ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'scroll');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 }); await p.goto(base + '/settings/account'); await wait(1500);
  await ctx.clock.fastForward('03:30'); await wait(300);
  for (let i = 0; i < 3; i += 1) { await p.evaluate(() => { window.scrollTo(0, 400); window.dispatchEvent(new Event('scroll')); document.dispatchEvent(new MouseEvent('mousemove')); window.dispatchEvent(new PointerEvent('pointerdown')); }); }
  await ctx.clock.fastForward('01:50'); await wait(1500);
  check('scrolling by itself, and events a script made up, do not keep the page from clearing', await onSignIn(p) && !(await hasHeader(p)));
  await ctx.close();
}

// ---- /api/account fails once ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'account fails');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  let failed = 0;
  await p.route(/\/api\/account$/, (r) => { if (r.request().method() === 'GET' && failed === 0) { failed += 1; return r.abort(); } return r.continue(); });
  await p.reload(); await wait(1500);
  check('the first ask for the idle time failed', failed === 1);
  await ctx.clock.fastForward('00:10'); await wait(800); // the retry
  await ctx.clock.fastForward('05:10'); await wait(1500);
  check('after the retry, the idle sign-out still works', await onSignIn(p) && !(await hasHeader(p)));
  await ctx.close();
}

// ---- an old time in storage does not cut a new sign-in short ----
{
  const ctx = await open(); const p = await ctx.newPage(); watch(p, 'old time');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  await p.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }));
  await p.evaluate(() => localStorage.setItem('lifeis.active', String(Date.now() - 3_600_000)));
  await p.goto(base + '/'); await wait(1200);
  await p.getByRole('textbox').first().fill('trial'); await p.locator('input[type=password]').fill(PASS);
  await p.getByRole('button', { name: 'Sign in' }).click(); await wait(3500);
  check('a new sign-in with an hour-old time in storage stays signed in', await hasHeader(p) && !(await p.locator('[data-idle-notice]').count()) && (await whoIs(p)) === 'trial');
  await ctx.close();
}

// ---- a Life Is that does not send "say what each thing is" ----
{
  const ctx = await open(); const p = await ctx.newPage(); watch(p, 'older server');
  await signIn(p);
  await p.route(/\/api\/reminders$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const got = await route.fetch(); const json = await got.json(); delete json.settings.say;
    return route.fulfill({ response: got, json });
  });
  await p.goto(base + '/settings/reminders'); await wait(1800);
  check('Reminders opens without "say", with no box that could not save', await p.locator('[data-reminders]').isVisible() && !(await p.locator('[data-say]').count()));
  await p.goto(base + '/privacy-check'); await wait(1800);
  check('the Privacy check-up opens too, and says what its reminders show', await p.locator('[data-part=reminders]').isVisible());
  await ctx.close();
}

// ---- a 404 from /api/auth/active stops the pings ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'older server pings');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  let pings = 0;
  await p.route(/\/api\/auth\/active$/, (r) => { pings += 1; return r.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Not found"}' }); });
  await p.reload(); await wait(1500);
  for (let round = 0; round < 3; round += 1) { await p.mouse.move(40 + round * 30, 200); await ctx.clock.fastForward('01:05'); await wait(500); }
  check('after a 404 the page stops asking', pings === 1, String(pings));
  check('and the page is still there (its own time has not run out)', await hasHeader(p));
  await ctx.close();
}

// ---- focus goes back after Stay signed in ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'focus');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 }); await p.goto(base + '/calendar'); await wait(1500);
  await p.evaluate(() => { const b = [...document.querySelectorAll('main button')].find((x) => /\+ Add/.test(x.textContent)); b.setAttribute('data-was-here', '1'); b.focus(); });
  await ctx.clock.fastForward('04:20'); await wait(600);
  check('the notice has focus on Stay signed in', await p.evaluate(() => document.activeElement?.textContent?.trim() === 'Stay signed in'));
  await p.keyboard.press('Enter'); await wait(600);
  check('after Stay signed in, focus is back where it was', await p.evaluate(() => document.activeElement?.hasAttribute('data-was-here') ?? false));
  await ctx.close();
}
// ---- the first time, and a time that is weeks old: stay signed in ----
for (const [what, set] of [['no time kept (a first visit)', () => localStorage.removeItem('lifeis.active')], ['a time weeks old', () => localStorage.setItem('lifeis.active', String(Date.now() - 21 * 86_400_000))]]) {
  const ctx = await open(); const p = await ctx.newPage(); watch(p, what);
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  await p.evaluate(set); await p.reload(); await wait(3500);
  check(`${what}: the person stays signed in after opening the page`, await hasHeader(p) && !(await p.locator('[data-idle-notice]').count()) && (await whoIs(p)) === 'trial');
  await ctx.close();
}

// ---- storage blocked (every read and write throws) ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'blocked storage');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  await p.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  await p.reload(); await wait(3000);
  check('storage blocked: signed in after a reload, and not signed out at once', await hasHeader(p) && (await whoIs(p)) === 'trial');
  await ctx.clock.fastForward('05:10'); await wait(1500);
  check('storage blocked: the idle sign-out still works', await onSignIn(p) && !(await hasHeader(p)));
  await ctx.close();
}

// ---- from "Stay signed in" to a limit, with an old time kept ----
{
  const ctx = await open(true); const p = await ctx.newPage(); watch(p, 'new limit');
  await signIn(p); await api(p, 'PUT', '/api/account', { idle_minutes: 0 });
  await p.evaluate(() => localStorage.setItem('lifeis.active', String(Date.now() - 21 * 86_400_000)));
  await p.goto(base + '/settings/account'); await wait(1500);
  await p.mouse.move(60, 300); await p.mouse.move(90, 340); await wait(300); // real use, while there is no limit
  await p.getByLabel('Sign out after this long without use').selectOption({ label: '5 minutes' }); await wait(2500);
  check('choosing a limit with an old time kept does not sign the person out at once', await hasHeader(p) && !(await p.locator('[data-idle-notice]').count()) && (await whoIs(p)) === 'trial');
  await ctx.clock.fastForward('05:10'); await wait(1500);
  check('and they are signed out when that new limit runs out', await onSignIn(p));
  await ctx.close();
}

// ---- a sign-out pending at the start, confirmed only on a later try: the sign-in page, not a blank page ----
for (const how of ['the automatic retry', 'Try again']) {
  const ctx = await open(); const p = await ctx.newPage(); watch(p, how);
  await signIn(p);
  await p.evaluate(() => localStorage.setItem('lifeis.signout', 'pending'));
  await p.route(LOGOUT, (r) => r.abort());
  await p.reload(); await wait(1500);
  check(`${how}: first the message, no account`, await pending(p) && !(await hasHeader(p)));
  await p.unroute(LOGOUT);
  if (how === 'Try again') await p.getByRole('button', { name: 'Try again' }).click(); else await wait(16_000); // retries every 15 seconds
  await wait(2000);
  check(`${how}: once it is confirmed the sign-in page shows, not a blank page`, await onSignIn(p) && (await body(p)).length > 20 && (await flag(p)) === null);
  await ctx.close();
}

// ---- a tab that never heard (both kinds of message blocked) is cleared when it is looked at again ----
{
  const ctx = await open(); const a = await ctx.newPage(); watch(a, 'missed message A'); const b = await ctx.newPage(); watch(b, 'missed message B');
  await b.addInitScript(() => { window.BroadcastChannel = undefined; const add = window.addEventListener.bind(window); window.addEventListener = (type, ...rest) => (type === 'storage' ? undefined : add(type, ...rest)); });
  await signIn(a); await b.goto(base + '/calendar'); await wait(1500);
  await a.goto(base + '/settings/account'); await wait(900);
  await a.route(LOGOUT, (r) => r.abort());
  await a.getByRole('button', { name: 'Sign out', exact: true }).click(); await wait(1500);
  check('the tab that signed out shows only the message', await pending(a));
  await wait(800);
  check('the other tab heard nothing, so it still shows the account', await hasHeader(b));
  await b.evaluate(() => window.dispatchEvent(new Event('focus'))); await wait(500);
  check('looked at again, it is cleared at once, not left showing the account', !(await hasHeader(b)) && (await pending(b) || (await onSignIn(b))));
  await a.unroute(LOGOUT);
  await a.getByRole('button', { name: 'Try again' }).click(); await wait(2000);
  check('and the sign-out finishes for both', (await whoIs(a)) === null && !(await hasHeader(b)));
  await ctx.close();
}

await browser.close();

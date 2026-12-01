// Clearing the screen, on a Life Is that has a sign-in. Sample people only (Charlie, Hank, Loretta).
//
// Part 1, nobody is using Life Is: the "Still there?" notice a minute before (focus, keyboard, any use dismisses it, both
// themes), Stay signed in, signing out at the time with the sign-in page and its line, the page cleared, back, forward and
// a page the browser kept in memory showing nothing, a late answer to an old request, a second tab, a sleep, another
// person not affected, nothing happening with the time off, and the page saying it is there without a message for each move.
// The clock is moved with Playwright's page.clock; the server's own counting is checked in server/tests/screenIdle.test.ts.
//
// Part 2, Hide now: off by default, turned on in Settings, the button on several pages for adults, kids and helpers (44 x 44,
// "Hide now"), the header fitting at 375, 360 with large text and on an iPad in dark, the blank page and its title, sign-out
// on the server and in every tab, back, forward and a reload staying covered, Esc three times (a box still closes on the
// first), and a server that can't be reached: still covered after a reload, never claiming it signed out, trying again.
//
// Pictures in e2e/shots: hide-header-375, hide-header-360-large-text, hide-header-ipad-1194, hide-settings-375,
// hide-covered-375, idle-notice-375, idle-signed-out-375.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const OTHER = 'charlie-only-password-4417';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();

const browser = await chromium.launch({ ...browserChoice, headless: true });
const open = (options = {}) => browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true, deviceScaleFactor: 2, ...options });
const watch = (page, who) => { page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message)); page.on('dialog', (d) => d.accept()); };
async function signIn(page, name = 'trial', pass = PASS) {
  await page.goto(base + '/'); await wait(900);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(pass);
  await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);
}
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const whoIs = async (page) => (await api(page, 'GET', '/api/auth/status')).json?.user?.username ?? null;
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const body = (page) => page.locator('body').innerText().then(flat);
const hasHeader = (page) => page.locator('header').count().then((n) => n > 0);
const onSignIn = (page) => page.locator('input[type=password]').isVisible().catch(() => false);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Words against what is behind them, at 4.5 to 1: the same rule accessibility.mjs holds pages to. */
const contrast = (page, selector) => page.evaluate((s) => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (x, y) => { const p = lum(x); const q = lum(y); return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); };
  // Every color that can be behind the words: one, or each end of a shaded button (like home-order.mjs does).
  const back = (el) => {
    const chain = []; for (let e = el; e; e = e.parentElement) chain.unshift(e);
    let colors = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (const e of chain) {
      const cs = getComputedStyle(e);
      const bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0) colors = colors.map((c) => over(bg, c));
      const stops = cs.backgroundImage.includes('gradient(') ? (cs.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []).map(parse) : [];
      if (stops.length) colors = stops.flatMap((stop) => colors.map((c) => over(stop, c)));
    }
    return colors;
  };
  const worst = [];
  for (const el of document.querySelectorAll(s)) {
    const fg = parse(getComputedStyle(el).color);
    worst.push(Math.min(...back(el).map((bg) => ratio(over(fg, bg), bg))));
  }
  return worst.length ? Math.min(...worst) : 0;
}, selector);

// ---- the people ----
const boss = await (await open()).newPage();
watch(boss, 'trial');
await signIn(boss);
check('Charlie, a second adult, is made', (await api(boss, 'POST', '/api/users', { username: 'charlie', password: OTHER })).status === 201);
await api(boss, 'POST', '/api/things/upkeep/members', { name: 'Hank' });
const hank = ((await api(boss, 'GET', '/api/household')).json?.people ?? []).find((p) => p.name === 'Hank');
check('a kid sign-in is made', hank && (await api(boss, 'POST', '/api/household/signins', { kind: 'kid', username: 'hank', password: PASS, child: hank.id })).status === 201);
check('a helper sign-in is made', (await api(boss, 'POST', '/api/household/signins', { kind: 'helper', username: 'loretta', password: PASS, name: 'Loretta' })).status === 201);
await api(boss, 'POST', '/api/calendar/events', { title: 'Sample dentist', day: today() });

// =============== Part 1: nobody is using Life Is ===============
{
  // Every context has the clock moved by hand. Five minutes is the shortest time Life Is offers.
  const context = await open();
  await context.clock.install({ time: new Date() });
  const a = await context.newPage(); watch(a, 'idle');
  await signIn(a);
  await api(a, 'PUT', '/api/account', { idle_minutes: 5 });
  const b = await context.newPage(); watch(b, 'second tab');
  await a.goto(base + '/calendar'); await a.reload(); await wait(1500);
  await b.goto(base + '/week'); await wait(1500);
  const pings = [];
  a.on('request', (r) => { if (r.url().endsWith('/api/auth/active')) pings.push({ header: r.headers()['x-background'], body: r.postData() }); });
  check('signed in, with its header and no notice', await hasHeader(a) && !(await a.locator('[data-idle-notice]').count()));

  // Used all the time: a hundred moves say "I am here" a few times, not a hundred.
  for (let i = 0; i < 100; i += 1) await a.mouse.move(20 + (i % 50), 100 + (i % 40));
  await context.clock.fastForward('01:05'); await wait(300);
  check('the page says it is there without a message for each move', pings.length >= 1 && pings.length <= 3, `pings: ${pings.length}`);
  check('that message is a background one, with a number of seconds', pings.every((p) => p.header === '1' && /"idle_seconds":\d+/.test(p.body ?? '')), JSON.stringify(pings[0]));

  // Nothing used for 4 minutes: the notice.
  await context.clock.fastForward('03:20'); await wait(500);
  const notice = a.locator('[data-idle-notice]');
  check('a minute before, a notice asks "Still there?" and says what is lost', await notice.isVisible() && /Still there\? Life Is signs out in 1 minute\./.test(flat(await notice.innerText())) && /Anything you haven.t saved will be lost\./.test(flat(await notice.innerText())), flat(await notice.innerText().catch(() => '')));
  check('Stay signed in has focus', await a.evaluate(() => document.activeElement?.textContent?.trim() === 'Stay signed in'));
  check('the notice is a dialog with a name, for a screen reader', await a.locator('[role=alertdialog][aria-modal=true][aria-labelledby][aria-describedby]').count() === 1);
  check('the notice fits 375px', (await sideways(a)) <= 0);
  await a.screenshot({ path: `${shots}/idle-notice-375.png` });
  check('its words and button read at 4.5 to 1 (light)', (await contrast(a, '[data-idle-notice] h2, [data-idle-notice] p, [data-idle-notice] button')) >= 4.5);
  // The same in dark.
  await a.emulateMedia({ colorScheme: 'dark' }); await a.evaluate(() => window.lifeisApplyTheme?.()); await wait(300);
  check('and read at 4.5 to 1 (dark)', (await contrast(a, '[data-idle-notice] h2, [data-idle-notice] p, [data-idle-notice] button')) >= 4.5);
  await a.screenshot({ path: `${shots}/idle-notice-dark-375.png` });
  await a.emulateMedia({ colorScheme: 'light' }); await a.evaluate(() => window.lifeisApplyTheme?.());

  // The keyboard: Enter on the focused button counts as use and stays.
  await a.keyboard.press('Enter'); await wait(500);
  check('Stay signed in, by keyboard, takes the notice away and keeps the person signed in', !(await notice.count()) && await hasHeader(a) && await whoIs(a) === 'trial');
  // The time starts again: not yet at 3 minutes, the notice again at 4.
  await context.clock.fastForward('03:00'); await wait(400);
  check('the time started again from that use', !(await notice.count()));
  await context.clock.fastForward('01:10'); await wait(500);
  check('and the notice comes again a minute before the end', await notice.isVisible());
  // Any use at all dismisses it (a mouse move).
  await a.mouse.move(180, 400); await wait(400);
  check('any use at all dismisses the notice', !(await notice.count()));
  // And a key press, in another round.
  await context.clock.fastForward('04:20'); await wait(500);
  check('the notice shows again', await notice.isVisible());
  await a.keyboard.press('Tab'); await wait(400);
  check('a key dismisses it too', !(await notice.count()));

  // A late answer to an old request: the calendar's answer is held until after the sign-out.
  let held = null;
  await a.route(/\/api\/calendar\?/, (route) => { held = route; });
  await a.goto(base + '/calendar'); await wait(900);
  check('the calendar is waiting for its answer', held !== null);
  // The second tab is on another page, signed in as the same person.
  check('the second tab is signed in too', await hasHeader(b));

  // Time is up.
  await context.clock.fastForward('05:10'); await wait(1500);
  check('at the time, the page signs out and shows the sign-in page', await onSignIn(a));
  check('with the line that says why', /You were signed out because nobody was using Life Is\./.test(await body(a)), (await body(a)).slice(0, 200));
  check('the page is cleared: no header, no menu, no section, no page', !(await hasHeader(a)) && !(await a.locator('nav').count()) && !(await a.locator('main h1', { hasText: /Calendar|Week/ }).count()));
  check('the server really ended the session', (await whoIs(a)) === null);
  await a.screenshot({ path: `${shots}/idle-signed-out-375.png` });
  // The held answer arrives now, with the person's data: it must not bring the page back.
  if (held) await held.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ kind: 'event', id: 1, day: today(), title: 'Sample dentist', time: null, detail: null, link: null, tag_list: [] }]) });
  await wait(1000);
  check('a late answer to an old request shows nothing', await onSignIn(a) && !/Sample dentist/.test(await body(a)) && !(await hasHeader(a)));
  await a.unroute(/\/api\/calendar\?/);

  // The other tab of the same person is signed out too, without waiting for its own clock.
  check('another tab of the same browser is signed out as well', await onSignIn(b) && /signed out because nobody/.test(await body(b)) && !(await hasHeader(b)), (await body(b)).slice(0, 160));

  // Back, forward and the browser's memory show nothing.
  await a.goBack().catch(() => {}); await wait(700);
  check('back shows no page from before', !(await hasHeader(a)) && !/Sample dentist/.test(await body(a)));
  await a.goForward().catch(() => {}); await wait(700);
  check('forward shows no page from before', !(await hasHeader(a)) && !/Sample dentist/.test(await body(a)));
  await a.goto('about:blank'); await wait(300); await a.goBack().catch(() => {}); await wait(1200);
  check('coming back to the address after leaving it shows only the sign-in page', await onSignIn(a) && !(await hasHeader(a)));

  // A page the browser kept in its memory: signed in, the server ends the session meanwhile, the page is shown again.
  await signIn(a); await wait(800);
  check('signed in again', await hasHeader(a));
  const other = await context.newPage();
  await other.goto(base + '/'); await wait(600);
  await api(other, 'POST', '/api/auth/logout'); // a sign-out the page was not told about
  await other.close();
  const covered = await a.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); return Boolean(document.getElementById('lifeis-shield')); });
  check('a page restored from the browser\'s memory is covered at once, before anything is drawn', covered);
  await wait(1200);
  check('and then shows the sign-in page, not what was left on the screen', await onSignIn(a) && !(await hasHeader(a)) && !(await a.locator('#lifeis-shield').count()));
  await context.close();
}

// ---- a sleep: the clock jumps and no timer ran ----
{
  const context = await open();
  await context.clock.install({ time: new Date() });
  const p = await context.newPage(); watch(p, 'sleep');
  await signIn(p);
  await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  await p.reload(); await wait(1500);
  check('before the sleep, the page is there', await hasHeader(p));
  // The laptop sleeps for an hour: the clock moves, no timer fires. On waking, the page looks at the clock at once.
  await context.clock.setSystemTime(new Date(Date.now() + 60 * 60_000));
  const state = await p.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    return { signIn: Boolean(document.querySelector('input[type=password]')), header: Boolean(document.querySelector('header')) };
  });
  check('on waking, the sign-in page is up before the old page can be seen', state.signIn && !state.header, JSON.stringify(state));
  await wait(800);
  check('the server ended the session too', (await whoIs(p)) === null);
  await context.close();
}

// ---- another person is not affected; and with the time off nothing happens ----
{
  const mine = await open(); await mine.clock.install({ time: new Date() });
  const charlie = await open(); await charlie.clock.install({ time: new Date() });
  const p = await mine.newPage(); watch(p, 'mine');
  const c = await charlie.newPage(); watch(c, 'charlie');
  await signIn(p); await signIn(c, 'charlie', OTHER);
  await api(p, 'PUT', '/api/account', { idle_minutes: 5 });
  await api(c, 'PUT', '/api/account', { idle_minutes: 0 });
  await p.reload(); await c.reload(); await wait(1500);
  await mine.clock.fastForward('05:30'); await charlie.clock.fastForward('59:00'); await wait(1200);
  check('one person is signed out at their time', await onSignIn(p));
  check('another person\'s session is not touched', await hasHeader(c) && (await whoIs(c)) === 'charlie');
  check('with the time off ("Stay signed in"), no notice and no sign-out however long it sits', !(await c.locator('[data-idle-notice]').count()));
  await mine.close(); await charlie.close();
}

// =============== Part 2: Hide now ===============
{
  const context = await open();
  const p = await context.newPage(); watch(p, 'hide');
  await signIn(p);
  check('Hide now is off to begin with: no button on the page', !(await p.locator('[data-hide-now]').count()));
  await p.goto(base + '/settings/account'); await wait(1200);
  const box = p.locator('[data-hide-now-setting]');
  check('Settings has the choice, off, in the sign-in part', await box.isVisible() && !(await box.isChecked()));
  const says = flat(await p.locator('[data-hide-now-says]').innerText());
  check('it says it signs you out here and in every other tab', /covers the screen and signs you out, here and in every other tab/.test(says), says);
  check('and that it is kept on this device', /Kept on this device only/.test(await body(p)));
  const section = p.locator('section', { has: p.locator('[data-hide-now-setting]') });
  await section.getByText('How this works').click(); await wait(300);
  const how = flat(await section.innerText());
  check('what it does not cover is said', /does not clear the tab.s picture, the web address, your browser.s history, downloads or notifications/.test(how), how.slice(-500));
  check('and Esc three times is said, with a box still closing on the first', /Esc three times/.test(how) && /still closes on the first Esc/.test(how));
  check('it does not say anything alarming or promise to hide history', !/emergency|danger|panic|safe from|nobody will know|hides your history/i.test(how));
  await p.screenshot({ path: `${shots}/hide-settings-375.png`, fullPage: true });
  await box.check(); await wait(400);

  const pages = ['/', '/calendar', '/week', '/groceries', '/things', '/money', '/media', '/manual', '/routines', '/settings'];
  for (const to of pages) {
    await p.goto(base + to); await wait(900);
    const button = p.getByRole('button', { name: 'Hide now' });
    const at = await button.boundingBox().catch(() => null);
    check(`${to}: the Hide button is there, at least 44 x 44, and inside the header`, Boolean(at) && at.width >= 44 && at.height >= 44 && at.x >= 0 && at.x + at.width <= 376, JSON.stringify(at));
    check(`${to}: nothing scrolls sideways with it`, (await sideways(p)) <= 0);
    if (to === '/') await p.screenshot({ path: `${shots}/hide-header-375.png`, clip: { x: 0, y: 0, width: 375, height: 200 } });
  }
  // Every section's tabs in the header.
  for (const to of ['/media/lists', '/money/year', '/things/upkeep', '/plans', '/groceries', '/media/connections']) {
    await p.goto(base + to); await wait(800);
    const row = await p.evaluate(() => { const h = document.querySelector('header'); const hide = document.querySelector('[data-hide-now]'); const r = hide?.getBoundingClientRect(); return { fits: h.scrollWidth <= h.clientWidth, hide: r ? r.right <= window.innerWidth : false }; });
    check(`${to}: the header and the Hide button fit at 375`, row.fits && row.hide, JSON.stringify(row));
  }
  check('the Hide button stays after a reload (kept on this device)', await (async () => { await p.reload(); await wait(1200); return p.getByRole('button', { name: 'Hide now' }).isVisible(); })());

  // 360 wide, with large text.
  const narrow = await open({ viewport: { width: 360, height: 780 } });
  const n = await narrow.newPage(); watch(n, 'narrow');
  await n.addInitScript(() => { try { localStorage.setItem('lifeis.hide-now', '1'); } catch { /* blocked */ } });
  await signIn(n);
  await n.addStyleTag({ content: 'html { font-size: 125% !important; }' });
  for (const to of ['/', '/media', '/money']) {
    await n.goto(base + to); await n.addStyleTag({ content: 'html { font-size: 125% !important; }' }); await wait(800);
    const ok = await n.evaluate(() => { const r = document.querySelector('[data-hide-now]')?.getBoundingClientRect(); return { sideways: document.documentElement.scrollWidth - window.innerWidth, inside: Boolean(r) && r.right <= window.innerWidth && r.left >= 0, tall: Boolean(r) && r.height >= 44 && r.width >= 44 }; });
    check(`${to}: at 360 wide with large text the Hide button fits and nothing scrolls sideways`, ok.sideways <= 0 && ok.inside && ok.tall, JSON.stringify(ok));
    if (to === '/') await n.screenshot({ path: `${shots}/hide-header-360-large-text.png`, clip: { x: 0, y: 0, width: 360, height: 220 } });
  }
  await narrow.close();
  // An iPad, in dark.
  const pad = await open({ viewport: { width: 1194, height: 834 }, colorScheme: 'dark', deviceScaleFactor: 2 });
  const ip = await pad.newPage(); watch(ip, 'ipad');
  await ip.addInitScript(() => { try { localStorage.setItem('lifeis.hide-now', '1'); localStorage.setItem('lifeis.theme', 'dark'); } catch { /* blocked */ } });
  await signIn(ip); await ip.goto(base + '/calendar'); await wait(1000);
  check('on an iPad in dark the Hide button shows', await ip.getByRole('button', { name: 'Hide now' }).isVisible());
  await ip.screenshot({ path: `${shots}/hide-header-ipad-1194.png`, clip: { x: 0, y: 0, width: 1194, height: 260 } });
  await pad.close();

  // ---- pressing it ----
  await p.goto(base + '/calendar'); await wait(900);
  await p.goto(base + '/week'); await wait(900);
  const second = await context.newPage(); watch(second, 'second tab');
  await second.goto(base + '/groceries'); await wait(1200);
  const requestsAfter = [];
  p.on('request', (r) => { if (r.url().includes('/api/')) requestsAfter.push(r.url().replace(base, '')); });
  await p.getByRole('button', { name: 'Hide now' }).click(); await wait(250);
  const cover = p.locator('[data-cover]');
  check('Hide covers the screen at once', await cover.isVisible());
  const covered = await body(p);
  check('with nothing on it but a "Sign in" button: no name, no logo, no words', covered === 'Sign in', covered);
  check('no picture and no heading', !(await p.locator('img, h1, h2, header, nav').count()));
  check('the tab title is plain', (await p.title()) === 'Page', await p.title());
  await p.screenshot({ path: `${shots}/hide-covered-375.png` });
  await wait(900);
  check('the server ended the session (the server was told)', (await api(second, 'GET', '/api/auth/status')).json?.user === null);
  check('another tab of the same browser is covered too', await second.locator('[data-cover]').isVisible() && (await second.title()) === 'Page' && (await body(second)) === 'Sign in');
  check('the cover is the page\'s own background, not white or black', await p.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-cover]')).backgroundColor; return c !== 'rgb(255, 255, 255)' && c !== 'rgb(0, 0, 0)' && c !== 'rgba(0, 0, 0, 0)'; }));
  await p.goBack().catch(() => {}); await wait(500);
  check('back shows no page from before', (await body(p)) === 'Sign in' && !(await hasHeader(p)));
  await p.goForward().catch(() => {}); await wait(500);
  check('forward shows none either', (await body(p)) === 'Sign in' && !(await hasHeader(p)));
  const before = requestsAfter.length;
  await p.reload(); await wait(1200);
  check('a reload stays covered, still titled "Page"', (await body(p)) === 'Sign in' && (await p.title()) === 'Page');
  check('and asks Life Is for nothing while covered', requestsAfter.slice(before).filter((u) => !u.includes('logout')).length === 0, requestsAfter.slice(before).join(', '));
  await p.getByRole('button', { name: 'Sign in' }).click(); await wait(1200);
  check('"Sign in" goes to the normal sign-in page', await onSignIn(p) && (await p.title()) !== 'Page', await p.title());
  check('and the cover is gone from another tab\'s next open', !(await p.evaluate(() => localStorage.getItem('lifeis.covered'))));
  await context.close();

  // ---- Esc three times ----
  const keys = await open();
  const k = await keys.newPage(); watch(k, 'keys');
  await signIn(k);
  for (let i = 0; i < 3; i += 1) await k.keyboard.press('Escape');
  await wait(400);
  check('Esc three times does nothing while the button is off', await hasHeader(k) && !(await k.locator('[data-cover]').count()));
  await k.goto(base + '/settings/account'); await wait(900);
  await k.locator('[data-hide-now-setting]').check(); await wait(300);
  await k.goto(base + '/calendar'); await wait(1000);
  await k.evaluate(() => { window.__escSeen = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__escSeen += 1; }); });
  // A box that is open closes on the first Esc, as before.
  await k.getByRole('button', { name: '+ Add' }).first().click(); await wait(600);
  check('a box is open', await k.getByRole('dialog').isVisible());
  await k.keyboard.press('Escape'); await wait(500);
  check('the first Esc closes the box and nothing is hidden', !(await k.getByRole('dialog').count()) && await hasHeader(k) && !(await k.locator('[data-cover]').count()));
  await wait(1700);
  await k.evaluate(() => { window.__escSeen = 0; });
  for (let i = 0; i < 2; i += 1) { await k.keyboard.press('Escape'); await wait(100); }
  check('two more, a moment later, are only two: nothing is hidden', await hasHeader(k));
  await wait(1700);
  for (let i = 0; i < 3; i += 1) { await k.keyboard.press('Escape'); await wait(150); }
  await wait(500);
  check('three Esc within a second and a half hide Life Is', await k.locator('[data-cover]').isVisible() && (await body(k)) === 'Sign in');
  check('every Esc still reached the page (none was stopped, none had its action cancelled)', (await k.evaluate(() => window.__escSeen)) >= 5);
  await keys.close();

  // ---- the server cannot be reached ----
  const lost = await open();
  const l = await lost.newPage(); watch(l, 'unreachable');
  await l.addInitScript(() => { try { localStorage.setItem('lifeis.hide-now', '1'); } catch { /* blocked */ } });
  await signIn(l); await l.goto(base + '/calendar'); await wait(900);
  await l.route('**/api/**', (route) => route.abort());
  await l.getByRole('button', { name: 'Hide now' }).click(); await wait(1200);
  check('with no way to reach Life Is, the screen is covered anyway', await l.locator('[data-cover]').isVisible() && (await body(l)) === 'Sign in');
  check('and says nothing about having signed out', !/signed out/i.test(await body(l)));
  check('what was kept says the server was not told', (await l.evaluate(() => localStorage.getItem('lifeis.covered'))) === 'pending');
  await l.reload(); await wait(1500);
  check('a reload stays covered', await l.locator('[data-cover]').isVisible() && (await l.title()) === 'Page');
  await l.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
  check('"Sign in" with no way through says so and stays covered', /Couldn.t reach Life Is\. Try again\./.test(await body(l)) && await l.locator('[data-cover]').isVisible() && !(await onSignIn(l)));
  await l.unroute('**/api/**');
  await l.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);
  check('when it can be reached, it signs out on the server first and then shows the sign-in page', await onSignIn(l) && (await whoIs(l)) === null);
  await lost.close();

  // ---- a kid and a helper ----
  for (const [name, pass] of [['hank', PASS], ['loretta', PASS]]) {
    const ctx = await open();
    const q = await ctx.newPage(); watch(q, name);
    await q.addInitScript(() => { try { localStorage.setItem('lifeis.hide-now', '1'); } catch { /* blocked */ } });
    await signIn(q, name, pass); await wait(500);
    const at = await q.getByRole('button', { name: 'Hide now' }).boundingBox().catch(() => null);
    check(`${name}: the Hide button is there, 44 x 44`, Boolean(at) && at.width >= 44 && at.height >= 44, JSON.stringify(at));
    await q.getByRole('button', { name: 'Hide now' }).click(); await wait(900);
    check(`${name}: it covers and signs out`, (await body(q)) === 'Sign in' && (await api(q, 'GET', '/api/auth/status')).json?.user === null);
    await ctx.close();
  }
}

await browser.close();

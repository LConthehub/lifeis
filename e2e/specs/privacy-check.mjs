// The privacy check-up, on a 375px phone: reached from Settings, five short parts (what a guest sees, what the other
// people who sign in see, what shows when the app is left open, what reminders show on a locked phone, which outside
// connections are on with what they send). It only reads. Each line has a link to the switch that changes it.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8261';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => s.replace(/\s+/g, ' ');

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
page.on('dialog', (d) => d.accept());
const api = (method, address, body) => page.evaluate(async ([m, a, b]) => {
  const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}, [method, address, body]);
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const part = (id) => page.locator(`[data-part="${id}"]`);

await page.goto(base + '/'); await wait(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await wait(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }

// ---- reached from Settings ----
await page.goto(base + '/settings'); await wait(1200);
const link = page.locator('[data-privacy-link]');
check('Settings has a link to the privacy check-up', await link.isVisible());
check('the link is at least 44px tall', (await link.boundingBox()).height >= 43.5);
await link.click(); await wait(2000);
check('it opens the check-up', /\/privacy-check$/.test(page.url()) && await page.locator('[data-privacy-check]').isVisible());
const titles = await page.locator('[data-part] h2').allInnerTexts();
check('five short parts: ' + titles.join(' | '), titles.length === 5 && /guest/.test(titles[0]) && /other people who sign in/.test(titles[1]) && /left open/.test(titles[2]) && /locked phone/.test(titles[3]) && /outside connections/.test(titles[4]));

// ---- as it starts: closed ----
let t = flat(await page.locator('[data-privacy-check]').innerText());
check('no guest link is on, so a guest sees nothing', /No link is on, so a guest sees nothing/.test(t));
check('nobody else signs in yet', /Only you have an account/.test(t));
check('the sign-out time is said', /After 15 minutes without use/.test(t));
check('nothing is on, so nothing is sent', /Nothing is on, so Life Is sends nothing outside/.test(t));
check('the connections that are off are named', /Off: \d+/.test(t) && /Weather/.test(t));
await page.screenshot({ path: shots + '/privacy-check-start-375.png', fullPage: true });

// ---- change things, and see the page follow ----
await api('PUT', '/api/manual/share', { days: 7, pets: false });
await api('PUT', '/api/lookups', { groceries: true });
await api('PUT', '/api/account', { idle_minutes: 0 });
await api('POST', '/api/users', { username: 'ben', password: 'ben-only-password-8261' });
await api('POST', '/api/media/lists', { name: 'Movie night' }).catch(() => {});
await page.goto(base + '/privacy-check'); await wait(2000);
t = flat(await page.locator('[data-privacy-check]').innerText());
check('the guest link shows, with its end day and no pets', /Anyone who has the link can read the manual without signing in, until/.test(t) && /leaves your pets out/.test(t));
check('the sign-out time shows "Never", with what that means', /Never\. Whatever page is on the screen stays there/.test(t));
check('another person is counted', /1 other person signs in here/.test(t));
check('grocery lookups are on, with what they send', (await part('connections').getByText('What it sends:').count()) === 1 && /Grocery lookups/.test(await part('connections').innerText()) && /Open Food Facts|barcode/i.test(await part('connections').innerText()));
await api('PUT', '/api/account', { idle_minutes: 15 });

// ---- every line has a link to its switch ----
const links = await page.locator('[data-line] a').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
check('guest line links to the manual', links.includes('/manual'));
check('connection lines link to Connections', links.some((h) => h.startsWith('/settings/connections')));
const groceries = part('connections').locator('[data-line]').filter({ hasText: 'Grocery lookups' }).getByRole('link');
await groceries.click(); await wait(1800);
check('a connection link opens Settings at its switch', /\/settings\/connections#lookups$/.test(page.url()) && await page.getByLabel('Turn on grocery lookups').isChecked());

// ---- it changes nothing by itself ----
const before = JSON.stringify([(await api('GET', '/api/lookups')).json.groceries, (await api('GET', '/api/manual')).json.share.on, (await api('GET', '/api/account')).json.idle_minutes]);
await page.goto(base + '/privacy-check'); await wait(1800);
await page.goto(base + '/privacy-check'); await wait(1500);
const after = JSON.stringify([(await api('GET', '/api/lookups')).json.groceries, (await api('GET', '/api/manual')).json.share.on, (await api('GET', '/api/account')).json.idle_minutes]);
check('opening it changes nothing', before === after, before);

// ---- a phone: nothing runs off the side, and the links are big enough ----
check('no sideways scroll at 375px', (await sideways()) <= 0, String(await sideways()));
const short = await page.locator('[data-privacy-check] a, [data-privacy-check] button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 43.5; }).map((e) => (e.textContent || '').trim().slice(0, 30)));
check('every link is at least 44px tall', short.length === 0, short.join('; '));
check('plain words: no "tick"', !/\btick/i.test(await page.locator('[data-privacy-check]').innerText()));
await page.screenshot({ path: shots + '/privacy-check-changed-375.png', fullPage: true });

// ---- "What this app sends": every connection, on or off, with its sentence, its switch, and how to check ----
await page.goto(base + '/privacy-check'); await wait(1800);
const sendsLink = page.locator('[data-what-sends-link]');
check('the check-up links to "What this app sends"', await sendsLink.isVisible() && (await sendsLink.boundingBox()).height >= 43.5);
await sendsLink.click(); await wait(2200);
check('it opens the page', /\/what-this-app-sends$/.test(page.url()) && await page.locator('[data-what-sends]').isVisible());
const rows = page.locator('[data-connection]');
const names = await rows.locator('h3').evaluateAll((all) => all.map((h) => h.textContent));
const need = ['Weather', 'Email', 'Grocery lookups', 'Book lookups', 'Film, music and game lookups', 'Photos from Immich', 'Jellyfin or Emby', 'Book servers', 'Bank accounts (SimpleFIN)', 'Recall alerts', 'Other calendars', 'Recipes from a website', 'AI assistant', 'Use Life Is from your AI app'];
check('every outside connection is listed, on or off: ' + names.length, need.every((n) => names.includes(n)), need.filter((n) => !names.includes(n)).join(', '));
const states = await rows.evaluateAll((all) => all.map((r) => [r.querySelector('h3').textContent, r.getAttribute('data-state'), Boolean(r.querySelector('[data-sends]')), Boolean(r.querySelector('[data-says]')), r.querySelector('a')?.getAttribute('href') ?? null]));
const onPart = flat(await page.locator('[data-part="on"]').innerText());
check('grocery lookups, the one that is on, are under On with what they send', /On \(1\)/.test(onPart) && /Grocery lookups/.test(onPart) && /What it sends:/.test(onPart) && /barcode/i.test(onPart), onPart.slice(0, 200));
check('the ones that are off say so, and still carry their sentence', ['Weather', 'Email', 'Book lookups', 'Bank accounts (SimpleFIN)', 'Recall alerts', 'Other calendars'].every((n) => { const s = states.find((r) => r[0] === n); return s && s[1] === 'off' && s[2]; }), JSON.stringify(states.filter((s) => s[1] === 'off' && !s[2])));
check('every connection that is offered has a sentence or says plainly it has none of its own', states.filter((s) => s[1] !== 'missing' && s[1] !== 'admin').every((s) => s[2] || s[3]), JSON.stringify(states.filter((s) => s[1] !== 'missing' && !s[2] && !s[3])));
check('the connections with only their own screen\'s words are marked as that', (await page.locator('[data-says]').allInnerTexts()).every((x) => /What its own screen says:/.test(x)), String(await page.locator('[data-says]').count()));
check('every connection links to its switch', states.filter((s) => s[1] !== 'missing' && s[0] !== 'A second backup copy').every((s) => s[4]), JSON.stringify(states.filter((s) => !s[4])));
check('the AI connections are out of sight behind More while they are off', (await page.locator('[data-more] [data-connection]').count()) === 2 && !(await page.locator('[data-more]').evaluate((d) => d.open)));
const mine = flat(await page.locator('[data-check="server"]').innerText());
check('"Check for yourself" gives steps that are true of a Life Is you host', /developer tools/.test(mine) && /Network/.test(mine) && /router/.test(mine) && /firewall/.test(mine) && /does not keep a list/.test(mine), mine.slice(0, 200));
check('there is no em dash and no "tick"', !/—|\btick/i.test(await page.locator('[data-what-sends]').innerText()));
check('no sideways scroll at 375px', (await sideways()) <= 0, String(await sideways()));
const small = await page.locator('[data-what-sends] a, [data-what-sends] summary, [data-what-sends] button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 43.5; }).map((e) => (e.textContent || '').trim().slice(0, 30) + ' ' + Math.round(e.getBoundingClientRect().height)));
check('every link is at least 44px tall', small.length === 0, small.join('; '));
await page.screenshot({ path: shots + '/what-sends-list-375.png', fullPage: true });
await page.locator('[data-more] summary').click(); await wait(300);
check('More shows the two AI connections, off, with their sentences', (await page.locator('[data-more] [data-sends]').count()) === 2);
await page.locator('[data-part="check"]').scrollIntoViewIfNeeded();
await page.locator('[data-part="check"]').screenshot({ path: shots + '/what-sends-check-375.png' });
const before2 = JSON.stringify([(await api('GET', '/api/lookups')).json.groceries, (await api('GET', '/api/account')).json.idle_minutes]);
await page.goto(base + '/what-this-app-sends'); await wait(1500);
check('opening it changes nothing', before2 === JSON.stringify([(await api('GET', '/api/lookups')).json.groceries, (await api('GET', '/api/account')).json.idle_minutes]));
// a link opens the switch
await page.locator('[data-connection="weather"] a').click(); await wait(1800);
check('a weather link opens Settings at its switch', /\/settings\/connections#weather$/.test(page.url()));
// turn the groceries off: nothing is on
await api('PUT', '/api/lookups', { groceries: false });
await page.goto(base + '/what-this-app-sends'); await wait(1800);
check('with grocery lookups off too, nothing is on and the page says so', /Nothing is on, so Life Is sends nothing outside/.test(flat(await page.locator('[data-part="on"]').innerText())));
// found by Settings search
await page.goto(base + '/settings'); await wait(1500);
await page.getByLabel('Find a setting').first().fill('what this app sends'); await wait(400);
const hit = page.locator('[data-settings-groups]').getByRole('button', { name: /What this app sends/ });
check('Settings search finds "What this app sends"', await hit.isVisible());
await hit.click(); await wait(1500);
const open = page.locator('#what-sends a[data-what-sends]');
check('it opens the Connections group with a link to the page', /\/settings\/connections#what-sends$/.test(page.url()) && await open.isVisible());
await open.click(); await wait(1800);
check('and the link opens the page', /\/what-this-app-sends$/.test(page.url()));

// ---- what reminders show on a locked phone, in each case ----
await page.goto(base + '/privacy-check'); await wait(1800);
let r = flat(await part('reminders').innerText());
check('with every way off, each says nothing is shown', /This browser, and others you allow.*Off\. Nothing is shown\./.test(r) && /ntfy.*Off\. Nothing is shown\./.test(r), r);
await api('PUT', '/api/reminders', { push: true });
await page.goto(base + '/privacy-check'); await wait(1800);
r = flat(await part('reminders').innerText());
check('browser notifications on and not saying what each thing is: only how many, a timer only that it is done', /Says only how many things are due\. A cooking timer says only that a timer is done\. Your browser maker sees that a message went, not what it says\./.test(r), r);
await api('PUT', '/api/reminders', { say: { push: true } });
await page.goto(base + '/privacy-check'); await wait(1800);
r = flat(await part('reminders').innerText());
check('chosen to say what each thing is: it says anyone who sees a locked screen can read it', /Says what each thing is, so anyone who sees a locked screen can read it\./.test(r) && !/Says only how many things are due\. A cooking timer says only that a timer is done\. Your browser/.test(r), r);
await api('PUT', '/api/reminders', { say: { push: false }, ntfy: { server: 'https://ntfy.sh', topic: '', detail: 'count' } });
await page.goto(base + '/privacy-check'); await wait(1800);
r = flat(await part('reminders').innerText());
check('ntfy sending only counts says so, and that a timer says only that it is done', /ntfy.*Says only how many things are due\. A cooking timer says only that a timer is done\./.test(r), r);
await part('reminders').screenshot({ path: shots + '/privacy-checkup-reminders-375.png' });
// Hide now, on this device: off, then on.
check('Hide now is listed, off to begin with', /Hide now.*Off/.test(flat(await part('screen').innerText())));
await page.evaluate(() => localStorage.setItem('lifeis.hide-now', '1'));
await page.goto(base + '/privacy-check'); await wait(1800);
const screen = flat(await part('screen').innerText());
check('turned on, Hide now says it covers the screen and signs you out', /Hide now.*On.*A Hide button in the top bar covers the screen and signs you out, here and in every other tab of this browser\./.test(screen), screen);
check('the signing-out line says a notice comes first', /A notice comes a minute before, then the screen clears and you are signed out\./.test(screen), screen);
await api('PUT', '/api/reminders', { push: false, ntfy: null });
await page.evaluate(() => localStorage.removeItem('lifeis.hide-now'));

// ---- the phone app keeping everything on the phone: its own way to check ----
const phone = await context.newPage();
await phone.addInitScript(() => { window.lifeisApp = { place: { kind: 'device' }, chooseAgain() {} }; });
await phone.goto(base + '/what-this-app-sends'); await wait(2000);
const dev = flat(await phone.locator('[data-check="device"]').innerText().catch(() => ''));
check('on the phone app, "Check for yourself" is about the phone\'s own settings', /Settings, then Apps, then Life Is/.test(dev) && /airplane mode/.test(dev) && (await phone.locator('[data-check="server"]').count()) === 0, dev.slice(0, 200));
check('on the phone, no sideways scroll', (await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
await phone.locator('[data-part="check"]').scrollIntoViewIfNeeded();
await phone.screenshot({ path: shots + '/what-sends-phone-375.png' });
await browser.close();

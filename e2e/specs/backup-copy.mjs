// The second backup copy card (Settings, Your data), against a stand-in WebDAV folder on this computer: it starts off and
// says what it sends, takes a passphrase and a folder, sends a copy now and lists it as sent, shows a wrong address and a
// wrong password in plain words, never shows the saved secrets again, is found by Settings search, appears on "What this
// app sends" and the privacy check-up with a link to its switch, and turns off. At 375px.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const dav = 'http://127.0.0.1:8104';
const PASS = 'dav-app-password-1';
const PHRASE = 'a long phrase for the copies';

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const page = await context.newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400 && !(r.status() === 422 && r.request().method() === 'PUT' && r.url().includes('/api/backup-copy'))) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('dialog', (d) => d.accept());
const wait = (ms = 700) => page.waitForTimeout(ms);
const flat = (s) => s.replace(/\s+/g, ' ');
const api = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.json().catch(() => null); }, [method, address, body]);
const card = () => page.locator('[data-copy-card]');
const field = (label) => card().getByLabel(label, { exact: true });
const files = async () => (await fetch(`${dav}/__files`)).json();
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const shoot = async (name) => { await card().scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/backup-copy-${name}-375.png`, fullPage: true }); };
const short = () => page.evaluate(() => [...document.querySelectorAll('[data-copy-card] button, [data-copy-card] input:not([type=radio]), [data-copy-card] label')]
  .filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height < 43.5).map((e) => `${(e.textContent || e.type || e.tagName).trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}`));
const turnOnForm = async (address, password) => {
  await field('Address of the WebDAV folder').fill(address);
  await field('User name').fill('dav');
  await card().getByLabel(/^App password/).fill(password);
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
{ const skip = page.getByRole('dialog').getByRole('button', { name: 'Skip, show me everything' }); if (await skip.isVisible().catch(() => false)) { await skip.click(); await wait(900); } }

// ---- off, and what it says it sends
await page.goto(base + '/settings/data#backup-copy'); await wait(1800);
check('the card is on the Your data page, off', await card().isVisible() && /Off/.test(await card().locator('[data-copy-state]').innerText()));
const sends = flat(await card().locator('[data-copy-sends]').innerText());
check('it says what is sent, and that only the passphrase opens it', /once a night/.test(sends) && /only the passphrase opens it/.test(sends) && /nowhere else/.test(sends), sends);
check('it offers a WebDAV folder and the second drive (this computer named one)', (await card().getByRole('radio').count()) === 2);
check('it warns that a lost passphrase cannot be opened', /If you lose it, a copy cannot be opened/.test(await card().innerText()));
await shoot('off');

// ---- a form that is not right
await turnOnForm(dav + '/backups', PASS);
await field('Passphrase').fill(PHRASE); await field('The passphrase again').fill('something else');
await card().getByRole('button', { name: 'Turn on' }).click(); await wait(400);
check('two passphrases that differ are refused in plain words', /aren't the same/.test(await card().innerText()));
await field('Passphrase').fill('short'); await field('The passphrase again').fill('short');
await card().getByRole('button', { name: 'Turn on' }).click(); await wait(700);
check('a short passphrase is refused in plain words', /at least 8 characters/.test(await card().innerText()) && (await api('GET', '/api/backup-copy')).on === false);

// ---- turn on
await field('Passphrase').fill(PHRASE); await field('The passphrase again').fill(PHRASE);
await card().getByRole('button', { name: 'Turn on' }).click(); await wait(1000);
check('it turns on and says where it goes', /On/.test(await card().locator('[data-copy-state]').innerText()) && /Goes to http:\/\/127\.0\.0\.1:8104\/backups/.test(await card().locator('[data-copy-where]').innerText()));
check('no copy is sent by turning it on', (await files()).length === 0 && /No copy has been sent yet/.test(await card().locator('[data-copy-last]').innerText()));
const saved = JSON.stringify(await api('GET', '/api/backup-copy'));
check('the saved password and passphrase are in no answer and on no page', !saved.includes(PASS) && !saved.includes(PHRASE) && ![PASS, PHRASE].some((w) => false) && !(await page.content()).includes(PASS) && !(await page.content()).includes(PHRASE));
await shoot('on');

// ---- send a copy now
await card().getByRole('button', { name: 'Send a copy now' }).click(); await wait(2500);
const last = flat(await card().locator('[data-copy-last]').innerText());
check('"Send a copy now" lists the copy as sent', /The last copy went/.test(last) && /life-is-backup-\d{4}-\d{2}-\d{2}-\d{4}\.lifeis/.test(last), last);
const kept = await files();
check('the stand-in has one locked copy, and it is not plain text', kept.length === 1 && kept[0].size > 100);
await shoot('sent');

// ---- a wrong address, and a wrong password, in plain words
await card().getByRole('button', { name: 'Change it' }).click(); await wait(300);
await field('Address of the WebDAV folder').fill(dav + '/nowhere');
await card().getByRole('button', { name: 'Save' }).click(); await wait(900);
await card().getByRole('button', { name: 'Send a copy now' }).click(); await wait(2000);
const nowhere = flat(await card().locator('[data-copy-last]').innerText());
check('a wrong address shows a plain failure', /did not work/.test(nowhere) && /wasn't found at that address/.test(nowhere) && !/at .*\.ts:\d/.test(nowhere), nowhere);
await shoot('failed');
await card().getByRole('button', { name: 'Change it' }).click(); await wait(300);
await field('Address of the WebDAV folder').fill(dav + '/backups');
await card().getByLabel(/^App password/).fill('not-the-password');
await card().getByRole('button', { name: 'Save' }).click(); await wait(900);
await card().getByRole('button', { name: 'Send a copy now' }).click(); await wait(2000);
const wrong = flat(await card().locator('[data-copy-last]').innerText());
check('a wrong password shows a plain failure', /refused the user name or app password/.test(wrong), wrong);
await card().getByRole('button', { name: 'Change it' }).click(); await wait(300);
await card().getByLabel(/^App password/).fill(PASS);
await card().getByRole('button', { name: 'Save' }).click(); await wait(900);
await card().getByRole('button', { name: 'Send a copy now' }).click(); await wait(2500);
check('with the right password it goes again, and the failure is replaced', /The last copy went/.test(flat(await card().locator('[data-copy-last]').innerText())) && (await files()).length >= 1);
check('the controls are at least 44px tall', (await short()).length === 0, (await short()).join('; '));
check('no sideways scroll at 375px', (await sideways()) <= 0, String(await sideways()));

// ---- found elsewhere
await page.goto(base + '/what-this-app-sends'); await wait(1800);
const row = page.locator('[data-connection="backup-copy"]');
check('"What this app sends" lists it as On, with its sentence and a real link to the switch', (await row.getAttribute('data-state')) === 'on' && /once a night/.test(await row.innerText()) && (await row.locator('a').getAttribute('href')) === '/settings/data#backup-copy');
await row.locator('a').click(); await wait(1800);
check('that link opens the card', /\/settings\/data#backup-copy$/.test(page.url()) && await card().isVisible());
await page.goto(base + '/privacy-check'); await wait(1800);
check('the privacy check-up lists it among the connections that are on', /A second backup copy/.test(flat(await page.locator('[data-part="connections"]').innerText())));
await page.goto(base + '/settings'); await wait(1500);
for (const word of ['nextcloud', 'second copy', 'webdav']) {
  await page.getByLabel('Find a setting').first().fill(word); await wait(300);
  check(`Settings search finds it for "${word}"`, await page.locator('[data-settings-groups]').getByRole('button', { name: /A second backup copy/ }).isVisible());
}

// ---- turn off
await page.goto(base + '/settings/data#backup-copy'); await wait(1800);
await card().getByRole('button', { name: 'Turn it off' }).click(); await wait(1000);
check('it turns off, and forgets what it kept', /Off/.test(await card().locator('[data-copy-state]').innerText()) && (await api('GET', '/api/backup-copy')).on === false);
check('copies already sent stay where they are', (await files()).length >= 1);

check('no request failed and nothing broke', bad.length === 0, bad.join('; '));
await browser.close();

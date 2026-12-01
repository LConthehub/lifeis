// Reminders that reach you: off until turned on, what each way sends said plainly, a preview of this
// morning's digest, and ntfy turned on and tried against a stand-in ntfy server.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const NTFY = 'http://127.0.0.1:8098';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

// Something due, so the digest has a line.
await page.evaluate(() => fetch('/api/things/upkeep', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Test the smoke alarms', every_n: 1, every_unit: 'month' }) }));
// An event today with a time and the minutes it takes to get there: the morning round says when to leave.
await page.evaluate(() => { const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return fetch('/api/calendar/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Dentist', day, time: '15:00', travel_minutes: 25 }) }); });

await page.goto(`${base}/settings/reminders`); await page.waitForTimeout(1500);
const all = page.locator('[data-reminders]');
const text = async () => (await all.innerText()).replace(/\s+/g, ' ');
check('Reminders has its own group, everything off', /Nothing is turned on, so nothing is sent/.test(await text()));
check('each way says what it sends', /What it sends: Each morning's reminder, sent from the email account/.test(await text())
  && /aren't locked/.test(await text()) && /locked so only your browser can read it/.test(await text()));
check('email asks for an account first', await page.getByRole('link', { name: 'Connect your email first' }).isVisible());
await page.locator('[data-preview] summary').click();
check('the preview shows this morning’s digest', (await page.locator('[data-preview]').innerText()).includes('Test the smoke alarms'), (await page.locator('[data-preview]').innerText()).replace(/\s+/g, ' ').slice(0, 120));

check('the preview says when to leave for an event with minutes to get there', (await page.locator('[data-preview]').innerText()).includes('Dentist at 3:00 pm. Leave by 2:35 pm.'), (await page.locator('[data-preview]').innerText()).replace(/\s+/g, ' ').slice(0, 200));

await page.getByLabel('When').fill('06:15'); await page.waitForTimeout(800);
const saved = await page.evaluate(() => fetch('/api/reminders').then((r) => r.json()));
check('the time is kept, with this browser’s time zone', saved.settings.time === '06:15' && Boolean(saved.settings.zone), `${saved.settings.time} ${saved.settings.zone}`);
await page.locator('label').filter({ hasText: 'Running low, or food to use soon' }).locator('input').uncheck(); await page.waitForTimeout(800);
check('a kind of reminder can be left out', (await page.evaluate(() => fetch('/api/reminders').then((r) => r.json()))).settings.covers.low === false);

const ntfy = page.getByRole('region', { name: 'ntfy' });
await ntfy.getByLabel('ntfy server').fill(NTFY);
await ntfy.getByRole('button', { name: 'Turn on' }).click(); await page.waitForTimeout(1000);
const topic = (await page.evaluate(() => fetch('/api/reminders').then((r) => r.json()))).settings.ntfy?.topic ?? '';
check('ntfy is turned on with a long random topic to subscribe to', /^lifeis-[a-z2-9]{15}$/.test(topic) && (await ntfy.innerText()).includes(topic), topic);
await ntfy.getByRole('button', { name: 'Send one now' }).click(); await page.waitForTimeout(1500);
check('trying it says it went', (await ntfy.innerText()).includes('Sent.'));
const got = await (await fetch(`${NTFY}/_seen`)).json();
// On a Monday there is one more line: what do you want to get done this week.
const lines = new Date().getDay() === 1 ? 3 : 2;
check('the ntfy server got only how many, not what', got.length === 1 && got[0].topic === topic && got[0].body === lines + ' things need you today. Open Life Is to see what.' && got[0].priority === 'high', JSON.stringify(got[0] ?? {}));
await ntfy.getByLabel(/Say what each thing is/).check(); await page.waitForTimeout(800);
await ntfy.getByRole('button', { name: 'Send one now' }).click(); await page.waitForTimeout(1500);
const again = await (await fetch(`${NTFY}/_seen`)).json();
check('asked to, it says what each thing is', again[1]?.body?.startsWith('! Test the smoke alarms: due today'), again[1]?.body?.split('\n')[0]);

// "Say what each thing is" for browser notifications: off to begin with, and the page says what really happens in each case.
const browserWay = page.getByRole('region', { name: 'This browser, and others you allow' });
const sayBox = browserWay.locator('[data-say=push]');
check('browser notifications have "Say what each thing is", off to begin with', await sayBox.isVisible() && !(await sayBox.getByRole('checkbox').isChecked()));
check('and the page says the notice shows only how many things are due', /The notice shows only how many things are due\./.test((await sayBox.innerText()).replace(/\s+/g, ' ')));
check('the sentence under "What it sends" says the same', /Your screen shows only how many things are due, unless you choose to say what each one is\./.test((await browserWay.innerText()).replace(/\s+/g, ' ')));
check('nobody has said yes in the saved settings', (await page.evaluate(() => fetch('/api/reminders').then((r) => r.json()))).settings.say.push === false);
await page.screenshot({ path: shots + '/reminders-private-375.png', fullPage: true });
await sayBox.getByRole('checkbox').check(); await page.waitForTimeout(800);
check('checking it is kept, and the page says what is shown now', (await page.evaluate(() => fetch('/api/reminders').then((r) => r.json()))).settings.say.push === true && /The notice shows what each thing is\. Anyone who can see your screen can read it\./.test((await sayBox.innerText()).replace(/\s+/g, ' ')));
await sayBox.getByRole('checkbox').uncheck(); await page.waitForTimeout(800);
check('and unchecking puts it back to private', (await page.evaluate(() => fetch('/api/reminders').then((r) => r.json()))).settings.say.push === false);
check('the way for this phone is not shown in a browser', (await page.getByRole('region', { name: 'On this phone' }).count()) === 0);

const worker = await page.evaluate(() => fetch('/sw.js').then(async (r) => [r.status, r.headers.get('content-type'), (await r.text()).includes("addEventListener('push'")]));
check('the browser’s reminder helper is served', worker[0] === 200 && /javascript/.test(worker[1] ?? '') && worker[2], JSON.stringify(worker));
await browser.close();

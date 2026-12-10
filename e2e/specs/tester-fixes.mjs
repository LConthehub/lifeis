// What the first closed testers found: a blank screen while Life Is opens, Spanish weekdays among English
// words on a phone set to Spanish, and the bottom bar riding up on top of the keyboard.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
process.on('uncaughtException', (e) => { check(`stopped: ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`, false); process.exit(1); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, locale: 'es-ES' })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));

// Life Is is slow to answer the first time: something is on the screen meanwhile.
let release;
const held = new Promise((done) => { release = done; });
await page.route('**/api/auth/status', async (route) => { await held; await route.continue(); });
await page.goto(base + '/'); await page.waitForTimeout(800);
check('while Life Is opens, the screen says so', await page.getByText('Opening…').isVisible());
await page.screenshot({ path: `${shots}/tester-opening.png` });
release();

await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);

await page.goto(`${base}/week`); await page.waitForTimeout(1500);
const week = await page.locator('main').innerText();
check('a phone set to Spanish still gets English weekdays', /Monday|Tuesday|Wednesday/.test(week) && !/lunes|martes|miércoles/i.test(week), week.slice(0, 200));
await page.screenshot({ path: `${shots}/tester-week.png` });

await page.goto(`${base}/groceries`); await page.waitForTimeout(1500);
const bar = page.getByRole('navigation', { name: 'Home and sections' });
check('the bar is along the bottom', await bar.isVisible());
await page.locator('main input:not([type]), main input[type=text], main textarea').first().click();
check('a box with the focus and no keyboard keeps the bar', await bar.isVisible());
await page.setViewportSize({ width: 393, height: 480 }); await page.waitForTimeout(300);
check('with the keyboard up, the bar is out of the way', await bar.isHidden());
await page.screenshot({ path: `${shots}/tester-keyboard.png` });
await page.setViewportSize({ width: 393, height: 852 }); await page.waitForTimeout(300);
check('keyboard closed, the box still focused: the bar is back', await bar.isVisible());

await browser.close();

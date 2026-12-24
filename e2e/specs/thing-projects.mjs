// A thing's own page lists the unfinished projects it is on, and each opens its project. At phone width.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8041';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const ids = await page.evaluate(async () => {
  const send = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const devices = (await send('POST', '/api/things/kinds', { name: 'Devices' }))[0];
  const thing = (await send('POST', '/api/things/items', { kind_id: devices.id, name: 'Ice maker' })).id;
  const project = (await send('POST', '/api/projects', { name: 'Fix the ice maker', status: 'planned' })).id;
  return { thing, project };
});
const section = page.locator('[data-section=on-projects]');
await page.goto(`${base}/things/${ids.thing}`); await page.waitForTimeout(1200);
check('a thing on no project shows no Projects box', await section.count() === 0);

const added = await page.evaluate(async ({ thing, project }) => (await fetch(`/api/projects/${project}/lines`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item_id: thing }) })).status, ids);
check('the thing goes on the project', added < 300, String(added));
await page.reload(); await page.waitForTimeout(1200);
const row = section.getByRole('link');
check('its page lists the project and where it is at', (await section.innerText()).includes('Fix the ice maker') && (await section.innerText()).includes('Planned'));
check('the row is at least 44px tall', (await row.boundingBox()).height >= 44);
check('the page fits 375px wide with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
if (shots) { await section.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/thing-projects.png` }); }
await row.click(); await page.waitForTimeout(1200);
check('tapping it opens the project', page.url().endsWith(`/projects/${ids.project}`));
await browser.close();

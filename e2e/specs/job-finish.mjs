// Finishing a job, on a 375px phone: a project done for an oil change. A reading that isn't a number is refused, and "45,210" is kept as 45210.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8071';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' - ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => { page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message)); page.on('dialog', (d) => d.accept()); };
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}, [method, url, body]);

const boss = await (await phone()).newPage(); watch(boss, 'boss');
await signIn(boss, 'boss', true);
const job = (await api(boss, 'POST', '/api/things/upkeep', { name: 'Change the oil', every_n: 6, every_unit: 'month', every_reading: 6000, reading_unit: 'miles' })).json;
const project = (await api(boss, 'POST', '/api/projects', { name: 'Oil change', status: 'active' })).json;
const tied = await api(boss, 'PUT', `/api/projects/${project.id}/job`, { job_id: job.id });
check('the project is for the upkeep job', tied.status === 200, String(tied.status));
await boss.goto(`${base}/projects/${project.id}`); await wait(1500);
await boss.locator('[data-finish-job]').click(); await wait();
const reading = boss.locator('[data-job-reading]');
const log = boss.getByRole('button', { name: 'Log it and finish' });
await reading.fill('about 45'); await log.click(); await wait();
check('words are not taken as a reading', /Type the reading as a number/.test(await boss.getByRole('dialog').innerText()));
await boss.screenshot({ path: `${shots}/job-finish.png` });
await reading.fill('45,210'); await log.click(); await wait(1500);
check('it says it is logged', /Logged on Change the oil/.test(await boss.locator('main').innerText()));
const after = (await api(boss, 'GET', `/api/things/upkeep/${job.id}`)).json;
check('miles typed with a comma are kept whole', after.last_done?.reading === 45210, JSON.stringify(after.last_done));
check('the page fits a phone', (await boss.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
await browser.close();

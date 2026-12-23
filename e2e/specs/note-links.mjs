// A web address in a note is a link: on a project, a thing, a recipe, a plan and a jotting. It opens in the browser, a long
// one wraps on a narrow phone, and nothing else in a note turns into a link. Pictures in e2e/shots: note-links-*.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 1200) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.json(); }, [method, address, body]);
const links = () => page.locator('main [data-note-link]').evaluateAll((els) => els.map((a) => ({ href: a.getAttribute('href'), says: a.textContent, target: a.target, rel: a.rel })));

await page.goto(base + '/'); await wait(700);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const LONG = 'https://example.com/plans/a-very-long-address-with-no-break-in-it-anywhere-SjWDgrktzT3XUBshBTN5MD-and-more';
const NOTE = `Full plan:\n${LONG}.\nAsk at lifeis.living <b>first</b>, javascript:alert(1)`;
const project = await send('POST', '/api/projects', { name: 'Promotion', status: 'active', notes: NOTE });
await page.goto(`${base}/projects/${project.id}`); await wait();
const [found, ...others] = await links();
say('a project: the address in its notes is a link, without the full stop after it', found?.href === LONG && found.says === LONG);
say('a project: it opens in the browser, apart from Life Is', found?.target === '_blank' && /noopener/.test(found.rel) && /noreferrer/.test(found.rel));
say('a project: nothing else in the note is a link, and its marks show as they were typed', others.length === 0 && (await page.locator('main').innerText()).includes('Ask at lifeis.living <b>first</b>, javascript:alert(1)'));
await page.locator('main [data-note-link]').scrollIntoViewIfNeeded(); await wait(300);
await page.screenshot({ path: `${shots}/note-links-phone-light.png` });
await page.evaluate(() => document.documentElement.classList.add('dark')); await wait(300);
await page.screenshot({ path: `${shots}/note-links-phone-dark.png` });
await page.evaluate(() => document.documentElement.classList.remove('dark'));
for (const width of [320, 375]) {
  await page.setViewportSize({ width, height: 700 }); await wait(300);
  say(`a long address wraps at ${width}px, with nothing past the edge`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelector('main [data-note-link]').getClientRects()].every((r) => r.right <= window.innerWidth)));
}

const kind = (await send('POST', '/api/things/kinds', { name: 'Tools', icon: '🔧' })).find((k) => k.name === 'Tools').id;
const thing = await send('POST', '/api/things/items', { kind_id: kind, name: 'Torque wrench', note: 'Manual: https://example.com/wrench' });
const recipe = await send('POST', '/api/kitchen/recipes', { title: 'Biscuits', servings: 4, ingredients_text: '2 cups flour', steps_text: 'Bake.', notes: 'From (https://example.com/biscuits)' });
await send('POST', '/api/jottings', { text: 'Read https://example.com/later, maybe' });
for (const [what, address, wanted] of [
  ['a thing', `/things/${thing.id}`, 'https://example.com/wrench'],
  ['a recipe', `/recipes/${recipe.id}`, 'https://example.com/biscuits'],
  ['a jotting', '/jottings', 'https://example.com/later'],
]) {
  await page.goto(base + address); await wait(1500);
  say(`${what}: its address is a link`, (await links()).some((l) => l.href === wanted));
}
say('no errors on the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();

// The sticker maker: pick things, a look, a size, the way up and what shows; the preview follows; the PDF saves.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import path from 'node:path';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const post = (url, body) => page.evaluate(([u, b]) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()), [url, body]);
const kinds = await post('/api/things/kinds', { name: 'Devices', icon: '🖨️' });
const kind = kinds.find((k) => k.name === 'Devices');
await post('/api/things/items', { kind_id: kind.id, name: 'Sublimation' });
await post('/api/things/items', { kind_id: kind.id, name: 'Regular' });
for (const n of ['Blue toolbox', 'Winter coats', 'Camping stove']) await post('/api/things/items', { kind_id: kind.id, name: n });

await page.goto(`${base}/things/stickers/maker`); await page.waitForTimeout(1500);
await page.addStyleTag({ content: 'header, nav { position: static !important; }' });
check('the maker opens', await page.getByRole('heading', { name: 'Sticker maker' }).isVisible());
const preview = page.locator('[data-sticker-preview]');
check('a preview shows before anything is picked', await preview.isVisible());
check('Save as PDF waits for a thing', await page.getByRole('button', { name: 'Save as PDF' }).isDisabled());
await page.getByLabel('Sublimation').check(); await page.getByLabel('Regular').check();
check('two things picked', (await page.locator('[data-picked-count]').innerText()).includes('2 picked'));
check('the preview uses the first thing picked', (await preview.innerText()).includes('Sublimation'));
check('the code in the preview is drawn', await preview.locator('img').evaluate((i) => i.complete && i.naturalWidth > 100));
const bg = () => preview.evaluate((e) => getComputedStyle(e).backgroundColor);
const before = await bg();
await page.getByText('Cyberpunk', { exact: true }).click(); await page.waitForTimeout(600);
await page.locator('[data-preview-box]').screenshot({ path: path.join(shots, 'maker-preview-cyber-large-wide.png') });
check('a theme changes the preview colors', (await bg()) !== before, `${before} -> ${await bg()}`);
const wide = await preview.boundingBox();
await page.getByText('Tall', { exact: true }).click(); await page.waitForTimeout(400);
const tall = await preview.boundingBox();
await page.locator('[data-preview-box]').screenshot({ path: path.join(shots, 'maker-preview-cyber-large-tall.png') });
check('tall turns the sticker', tall.height > tall.width && wide.width > wide.height);
await page.getByText('1 x 1 in').click(); await page.waitForTimeout(500);
const tiny = await preview.boundingBox();
await page.locator('[data-preview-box]').screenshot({ path: path.join(shots, 'maker-preview-cyber-tiny.png') });
check('the 1 x 1 in sticker is square', Math.abs(tiny.width - tiny.height) < 2);
check('way up is off for the square one', await page.locator('input[name=orientation]').first().isDisabled());
await page.screenshot({ path: path.join(shots, 'sticker-maker-tiny.png'), fullPage: true });
await page.getByText('3.5 x 2 in').click(); await page.getByText('Wide', { exact: true }).click(); await page.waitForTimeout(400);
await page.getByLabel('Where it is kept').uncheck(); await page.waitForTimeout(300);
check('the small words can be turned off', !(await preview.innerText()).includes('Kept in a place'));
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as PDF' }).click()]);
const file = path.join(shots, 'maker-download.pdf');
await download.saveAs(file);
const fs = await import('node:fs');
check('Save as PDF gives a PDF', fs.readFileSync(file).subarray(0, 5).toString() === '%PDF-', download.suggestedFilename());
await page.screenshot({ path: path.join(shots, 'sticker-maker-full.png'), fullPage: true });
// Pictures of the whole page, Schoolroom picked, on a phone and on a computer screen.
for (const [label, vp] of [['phone', { width: 393, height: 852 }], ['computer', { width: 1280, height: 900 }]]) {
  await page.setViewportSize(vp);
  await page.goto(`${base}/things/stickers/maker`); await page.waitForTimeout(1500);
  await page.addStyleTag({ content: 'header, nav { position: static !important; }' });
  for (const n of ['Sublimation', 'Blue toolbox', 'Winter coats']) await page.getByLabel(n).check();
  await page.getByText('Schoolroom', { exact: true }).click(); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shots, `sticker-maker-page-${label}.png`), fullPage: true });
}
await browser.close();

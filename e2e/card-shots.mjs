// Pictures of the message card Android sends (frontend/src/cardPicture.js): every kind of card in every theme, light and
// dark, on one sheet each, and one card at full size. Needs no Life Is running: the pages' own files are served by Vite.
//   node e2e/card-shots.mjs [folder]     (default e2e/shots/cards)
// It fails if a card can't be drawn, is not 1080 wide, or a theme's font did not load.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { browserChoice } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'e2e/shots/cards'));
mkdirSync(out, { recursive: true });
const front = path.join(root, 'frontend');
const vite = await import(pathToFileURL(createRequire(path.join(front, 'package.json')).resolve('vite')).href);
process.chdir(front);   // where the styles' settings are looked for
const server = await (vite.default?.createServer ?? vite.createServer)({ root: front, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, headers: {} } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ ...browserChoice, headless: true });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ` :: ${extra}` : ''}`); };
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  // A blank page on the same address, with only the styles that name the fonts.
  await page.route('**/blank-for-cards', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
  await page.goto(`${base}blank-for-cards`);
  const made = await page.evaluate(async () => {
    await import('/src/index.css'); await import('/src/themeTouches.css');
    const { drawCard, cardWords } = await import('/src/cardPicture.js');
    const { CARD_LOOKS } = await import('/src/cardLooks.js');
    const lines = ['Eggs (24)', 'Whole milk', 'Chicken thighs (3 lb)', 'Collards', 'Butter', 'Rice'];
    const cards = [
      { kind: 'list', title: 'Groceries', lines },
      { kind: 'event', title: "New Year's supper", day: 'Friday, Jan 1', time: '5:00 PM' },
      { kind: 'recipe', title: 'Skillet cornbread', lines: ['2 cups cornmeal', '2 cups buttermilk', '2 eggs', '1 tsp salt'], steps: ['a', 'b', 'c', 'd', 'e'] },
      { kind: 'vote', title: "What's for dinner?", options: ['Tacos', 'Chicken and rice', 'Soup'] },
      { kind: 'grab', title: 'Buttermilk' },
      { kind: 'event', title: 'Cena de Año Nuevo en casa de la abuela, con toda la familia', day: 'viernes, 1 de ene', time: '5:00 p. m.' },
      { kind: 'list', title: 'Averyveryverylongwordthatneverstopsgoing and more', lines: ['A line that is long enough to need a second line and then some more words after that, which are cut', ...Array(34).fill('Line')] },
    ];
    const sheets = {}; const sizes = []; const missing = [];
    for (const dark of [false, true]) {
      const rows = [];
      for (const id of Object.keys(CARD_LOOKS)) {
        const f = CARD_LOOKS[id].fonts;
        const row = [];
        for (const card of cards) { const c = await drawCard(card, { id, dark }); sizes.push(c.width); row.push(c); }
        for (const font of [`${f.displayWeight} 20px ${f.display}`, `${f.weight} 20px ${f.sans}`]) if (!document.fonts.check(font)) missing.push(`${id} ${font}`);
        rows.push(row);
      }
      const w = 420; const h = (c) => (c.height / c.width) * w;
      const sheet = document.createElement('canvas');
      sheet.width = cards.length * (w + 20) + 20;
      sheet.height = rows.reduce((sum, r) => sum + Math.max(...r.map(h)) + 20, 20);
      const ctx = sheet.getContext('2d');
      ctx.fillStyle = dark ? '#000' : '#fff'; ctx.fillRect(0, 0, sheet.width, sheet.height);
      let y = 20;
      for (const r of rows) { r.forEach((c, i) => ctx.drawImage(c, 20 + i * (w + 20), y, w, h(c))); y += Math.max(...r.map(h)) + 20; }
      sheets[dark ? 'android-dark' : 'android-light'] = sheet.toDataURL('image/png');
      sheets[dark ? 'one-dark' : 'one-light'] = (await drawCard(cards[0], { id: 'classic', dark })).toDataURL('image/png');
    }
    return { themes: Object.keys(CARD_LOOKS).length, sheets, sizes, missing, words: cards.slice(0, 5).map(cardWords) };
  });
  for (const [name, data] of Object.entries(made.sheets)) writeFileSync(path.join(out, `${name}.png`), Buffer.from(data.split(',')[1], 'base64'));
  check('every card is drawn 1080 wide', made.sizes.length === made.themes * 14 && made.sizes.every((s) => s === 1080), made.sizes.join(' '));
  check('every theme font is there', made.missing.length === 0, made.missing.join('; '));
  check('the words carry every line, choice and step', made.words[0].split('\n').length === 7 && /1\. Tacos\n2\. Chicken and rice/.test(made.words[3]) && /Steps\n1\. a/.test(made.words[2]) && made.words[1] === "New Year's supper\nFriday, Jan 1, 5:00 PM" && made.words[4] === 'Can you grab this? Buttermilk', JSON.stringify(made.words));
  console.log(`Pictures: ${out}`);
} finally { await browser.close(); await server.close(); }
process.exit(failed ? 1 : 0);

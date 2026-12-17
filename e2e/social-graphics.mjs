// Makes the pictures for social posts, the store and link previews, into docs/social. Nothing in them is drawn or made up:
// each is the owner's mushroom (frontend/public/art/mushroom.png) or the app icon, the demo pictures from the website,
// the site's own fonts and colors, and words. The list of pictures, and where each one goes, is in docs/social/README.md.
//   node e2e/social-graphics.mjs
// Then `node docs/build-site.mjs` copies the share card onto the website.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { browserChoice } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs', 'social');
mkdirSync(out, { recursive: true });
const file = (...p) => pathToFileURL(path.join(root, ...p)).href;
const MUSHROOM = file('frontend', 'public', 'art', 'mushroom.png'); // 257 x 512, the owner's drawing
const ICON = file('frontend', 'public', 'icon-512.png'); // the app icon: the same mushroom on its heart
const SHOT = (name) => file('docs', 'site', 'img', name); // 1280 x 900 pictures of the demo

// The site's colors (docs/build-site.mjs) and its stripe: plum, green, gold and orange with thin brown lines between.
const C = { brown: '#5f361b', deep: '#422a17', cream: '#f6ead0', paper: '#f1e5c8', ink: '#33291f', soft: '#5a4e40', gold: '#f2ce47', line: '#dfcb9f' };
const stripe = (k) => `linear-gradient(180deg, ${C.brown} 0 ${3 * k}px, #60304f ${3 * k}px ${10 * k}px, ${C.brown} ${10 * k}px ${13 * k}px, #3a742f ${13 * k}px ${20 * k}px, ${C.brown} ${20 * k}px ${23 * k}px, ${C.gold} ${23 * k}px ${30 * k}px, ${C.brown} ${30 * k}px ${33 * k}px, #e7602c ${33 * k}px ${40 * k}px)`;
const band = (k, where) => `<div style="position:absolute;left:0;right:0;${where}:0;height:${40 * k}px;background:${stripe(k)}"></div>`;
const head = `<style>
@font-face { font-family: Fraunces; font-weight: 100 900; src: url(${file('docs', 'site-src', 'fraunces-soft.woff2')}) format("woff2-variations"); }
@font-face { font-family: Nunito; font-weight: 200 1000; src: url(${file('docs', 'site-src', 'nunito.woff2')}) format("woff2-variations"); }
* { box-sizing: border-box; margin: 0; }
html, body { width: 100%; height: 100%; }
body { position: relative; overflow: hidden; font-family: Nunito, sans-serif; font-weight: 600; }
.display { font-family: Fraunces, Georgia, serif; font-variation-settings: "SOFT" 100; font-weight: 700; line-height: 1.08; }
.shot { display: block; border-radius: 18px; border: 2px solid ${C.line}; box-shadow: 0 16px 50px rgba(0,0,0,.3); }
</style>`;

const pictures = [
  // A link to lifeis.living shared in a text, on Reddit or in a chat shows this. The website uses it too.
  ['share-1200x630.png', 1200, 630, `<body style="background:${C.brown};color:#fff">
    <div style="position:absolute;left:70px;top:70px;width:520px">
      <div style="display:flex;align-items:center;gap:22px"><img src="${MUSHROOM}" style="height:150px"><div class="display" style="font-size:96px">Life Is</div></div>
      <p class="display" style="font-size:44px;margin-top:34px;font-weight:600">Your whole home, in one place that is yours.</p>
      <p style="font-size:26px;margin-top:22px;opacity:.92">No ads, ever. No subscription.</p>
    </div>
    <img class="shot" src="${SHOT('demo-home.png')}" style="position:absolute;left:640px;top:96px;width:520px">
    ${band(2, 'bottom')}</body>`],
  // Google Play's feature graphic, the wide picture at the top of the store page (1024 x 500, no see-through parts).
  ['play-feature-1024x500.png', 1024, 500, `<body style="background:${C.brown};color:#fff">
    <div style="position:absolute;inset:0 0 80px 0;display:flex;align-items:center;justify-content:center;gap:56px">
      <img src="${MUSHROOM}" style="height:300px">
      <div><div class="display" style="font-size:104px">Life Is</div>
        <p style="font-size:36px;margin-top:14px">Meals, things, upkeep and pets,<br>kept on your own phone.</p></div>
    </div>
    ${band(2, 'bottom')}</body>`],
  // A square post (Instagram, Facebook, Reddit).
  ['square-1080.png', 1080, 1080, `<body style="background:${C.paper};color:${C.ink}">
    ${band(3, 'top')}
    <div style="position:absolute;inset:120px 90px 90px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
      <img src="${MUSHROOM}" style="height:400px">
      <p class="display" style="font-size:70px;color:${C.deep};margin-top:36px">Your whole home, in one place that is yours.</p>
      <p style="font-size:36px;color:${C.soft};margin-top:26px">No ads, ever. No subscription.</p>
      <p style="font-size:34px;color:${C.deep};margin-top:30px;font-weight:800">lifeis.living</p>
    </div></body>`],
  // A tall picture for a story, or the cover of a short video (YouTube Shorts, Instagram, TikTok).
  ['story-1080x1920.png', 1080, 1920, `<body style="background:${C.brown};color:#fff">
    ${band(3, 'top')}
    <div style="position:absolute;inset:220px 60px 120px;display:flex;flex-direction:column;align-items:center;text-align:center">
      <div class="display" style="font-size:150px">Life Is</div>
      <p class="display" style="font-size:66px;margin-top:30px;font-weight:600">Your whole home, in one place that is yours.</p>
      <img class="shot" src="${SHOT('demo-home.png')}" style="width:960px;margin-top:70px">
      <p style="font-size:42px;margin-top:60px">Meals, things, upkeep and pets.<br>No ads, ever.</p>
      <div style="flex:1"></div>
      <div style="display:flex;align-items:center;gap:26px"><img src="${MUSHROOM}" style="height:190px"><p style="font-size:52px;font-weight:800;color:${C.gold}">lifeis.living</p></div>
    </div></body>`],
  // A pin (Pinterest), tall, 2 by 3.
  ['pin-1000x1500.png', 1000, 1500, `<body style="background:${C.paper};color:${C.ink}">
    ${band(3, 'top')}
    <div style="position:absolute;inset:180px 70px 80px;display:flex;flex-direction:column">
      <p class="display" style="font-size:76px;color:${C.deep}">Meals, groceries and the whole house, in one app</p>
      <img class="shot" src="${SHOT('demo-upkeep.png')}" style="width:860px;margin-top:40px">
      <ul style="font-size:36px;line-height:1.45;margin-top:36px;padding-left:44px;color:${C.soft}">
        <li>Recipes and the week's meals</li><li>A grocery list that knows your pantry</li><li>Everything you own, and where it is</li><li>No ads, ever. No subscription.</li></ul>
      <div style="flex:1"></div>
      <div style="display:flex;align-items:center;gap:22px"><img src="${MUSHROOM}" style="height:130px"><p style="font-size:44px;font-weight:800;color:${C.deep}">lifeis.living</p></div>
    </div></body>`],
  // The banner across the top of r/lifeisliving. Reddit trims the sides on phones, so everything sits in the middle.
  ['reddit-banner-1920x384.png', 1920, 384, `<body style="background:${C.brown};color:#fff">
    <div style="position:absolute;inset:0 0 40px 0;display:flex;align-items:center;justify-content:center;gap:34px">
      <img src="${MUSHROOM}" style="height:210px"><div class="display" style="font-size:96px">Life Is</div>
      <p style="font-size:36px;margin-left:24px;opacity:.95">Meals, things, upkeep and pets.<br>No ads, ever.</p>
    </div>
    ${band(1, 'bottom')}</body>`],
  // For launch day only: post it once the app is live on Google Play for everyone.
  ['launch-day-square-1080.png', 1080, 1080, `<body style="background:${C.paper};color:${C.ink}">
    ${band(3, 'top')}
    <div style="position:absolute;inset:120px 90px 90px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
      <img src="${ICON}" style="width:330px;border-radius:70px">
      <p class="display" style="font-size:82px;color:${C.deep};margin-top:44px">Now on Google Play</p>
      <p style="font-size:44px;color:${C.ink};margin-top:22px">Life Is: Meals &amp; Home</p>
      <p style="font-size:36px;color:${C.soft};margin-top:18px">Free to try. No ads, ever.</p>
      <p style="font-size:36px;color:${C.deep};margin-top:30px;font-weight:800">lifeis.living/get</p>
    </div></body>`],
];

const browser = await chromium.launch({ ...browserChoice, headless: true });
for (const [name, width, height, body] of pictures) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  // Opened as a file, so it may load the pictures and fonts beside it.
  const html = path.join(mkdtempSync(path.join(tmpdir(), 'lifeis-social-')), 'picture.html');
  writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8">${head}</head>${body}</html>`);
  await page.goto(pathToFileURL(html).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const spill = await page.evaluate(() => [...document.querySelectorAll('body *')].some((el) => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1; }));
  if (spill) console.log(`${name}: something runs past the edge`);
  await page.screenshot({ path: path.join(out, name), omitBackground: false });
  await page.close();
  console.log(`docs/social/${name}`);
}
await browser.close();

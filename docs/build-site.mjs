// Makes the public website (docs/site) from the words in this folder: a front page, the privacy policy, and
// the guides in docs/guide (one text file each), with a setup builder on the Get started page. Plain pages with nothing loaded from anywhere else, so they can be put on any web host as they are.
//   node docs/build-site.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { ART } from '../frontend/src/art.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'site');
mkdirSync(out, { recursive: true });

// The look, shared by every page: the colours of a 1970s kitchen (cream, harvest gold, burnt orange, a tomato cap, chocolate
// brown), light or dark following the device, and the display face Fraunces (SIL Open Font License), served from this site.
const LIGHT = '--ink: #33291f; --soft: #5a4e40; --paper: #f1e5c8; --card: #f6ead0; --line: #dfcb9f; --deep: #422a17; --teal: #734825; --btn: #734825; --btn-ink: #ffffff;';
const DARK = '--ink: #fbf4e4; --soft: #d2b184; --paper: #2a190d; --card: #422a17; --line: #5a3a20; --deep: #f2ce47; --teal: #eead3e; --btn: #eead3e; --btn-ink: #2a190d;';
// The words are Nunito (also SIL Open Font License), at semibold like the app; nunito.woff2 sits beside fraunces-soft.woff2.
const fontFace = (url) => `@font-face { font-family: "Fraunces Variable"; font-style: normal; font-display: swap; font-weight: 100 900; src: url(${url}) format("woff2-variations"); }
@font-face { font-family: "Nunito Variable"; font-style: normal; font-display: swap; font-weight: 200 1000; src: url(${url.replace('fraunces-soft.woff2', 'nunito.woff2')}) format("woff2-variations"); }
b, strong { font-weight: 850; }`;
const DISPLAY = 'font-family: "Fraunces Variable", Georgia, Cambria, serif; font-variation-settings: "SOFT" 100;';
// The stripe under the header, the same as the app's (owner, Dec 3, 2026): wide straight bands of plum, green, gold and
// orange, with thin lines of the header's brown between them. The app's own stripe is in frontend/src/look.css.
const STRIPE = 'linear-gradient(180deg, #5f361b 0 3px, #60304f 3px 10px, #5f361b 10px 13px, #3a742f 13px 20px, #5f361b 20px 23px, #f2ce47 23px 30px, #5f361b 30px 33px, #e7602c 33px 40px)';
const bands = (up) => (ART.wave ? `.bands { height: 1rem; background: url(${up}art/${ART.wave}) repeat-x; background-size: auto 100%; }` : `.bands { height: 40px; background: ${STRIPE}; }`);
if (ART.wave) { mkdirSync(path.join(out, 'art'), { recursive: true }); copyFileSync(path.join(here, '..', 'frontend', 'public', 'art', ART.wave), path.join(out, 'art', ART.wave)); }
const HEADER_BROWN = '#5f361b'; // flat, like the app's top bar (owner, Dec 3, 2026)
copyFileSync(path.join(here, 'site-src', 'fraunces-soft.woff2'), path.join(out, 'fraunces-soft.woff2'));
copyFileSync(path.join(here, 'site-src', 'fraunces-OFL.txt'), path.join(out, 'fraunces-OFL.txt'));
copyFileSync(path.join(here, 'site-src', 'nunito.woff2'), path.join(out, 'nunito.woff2'));
copyFileSync(path.join(here, 'site-src', 'nunito-OFL.txt'), path.join(out, 'nunito-OFL.txt'));
// The small icons in the pages are Lucide's (ISC license); its notice is kept with the site like Fraunces'.
copyFileSync(path.join(here, 'site-src', 'lucide-ISC.txt'), path.join(out, 'lucide-ISC.txt'));
// lifeis.living/meal-prompt: the Meal plan prompt builder, a page that writes a meal planning prompt for an AI app
// connected to Life Is. One finished page, copied as it is (owner, Dec 18, 2026).
copyFileSync(path.join(here, 'site-src', 'meal-prompt.html'), path.join(out, 'meal-prompt.html'));
// lifeis.living/things-to-ask: requests to copy into an AI app connected to Life Is, each with the boxes it needs.
copyFileSync(path.join(here, 'site-src', 'things-to-ask.html'), path.join(out, 'things-to-ask.html'));
// lifeis.living/marble-flush: the game's own page and privacy policy (owner, Dec 28, 2026). One finished page, copied as it is.
mkdirSync(path.join(out, 'marble-flush'), { recursive: true });
copyFileSync(path.join(here, 'site-src', 'marble-flush.html'), path.join(out, 'marble-flush', 'index.html'));
// lifeis.living/skills/<name>.zip: each skill in docs/skills, for people who add it to Claude (owner, Dec 23, 2026). Claude wants a
// zip holding one folder, named like the skill, with SKILL.md in it. Written here plainly (nothing squeezed, a fixed date), so the
// same words always make the same file.
const zipOf = (name, data) => {
  const file = Buffer.from(name), crc = crc32(data), DAY = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const about = Buffer.alloc(26); // the part both headers share: version, flags, method, time, day, check sum, sizes, name length, extra
  about.writeUInt16LE(20, 0); about.writeUInt16LE(DAY, 8); about.writeUInt32LE(crc, 10);
  about.writeUInt32LE(data.length, 14); about.writeUInt32LE(data.length, 18); about.writeUInt16LE(file.length, 22);
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), about, file, data]);
  const central = Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), about, Buffer.alloc(14), file]);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, end]);
};
mkdirSync(path.join(out, 'skills'), { recursive: true });
for (const name of readdirSync(path.join(here, 'skills'))) {
  const words = readFileSync(path.join(here, 'skills', name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  writeFileSync(path.join(out, 'skills', `${name}.zip`), zipOf(`${name}/SKILL.md`, Buffer.from(words)));
}

const safe = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// What a link to a page shows when someone shares it (in a text, on Reddit, in a chat): the page's title, one line
// about it, and a picture of the front page. These are words in the page's head. The page itself still loads
// nothing from anywhere else. The picture is the first one named under "## pictures" in docs/home.md.
const SITE = 'https://lifeis.living';
// The Life Is subreddit, for questions, ideas and bug reports (owner, Dec 5, 2026). Linked from every footer.
const REDDIT = 'https://www.reddit.com/r/lifeisliving/';
// The picture a shared link shows: the share card in docs/social (made from the owner's mushroom and the demo by
// e2e/social-graphics.mjs). Without it, the big picture of the demo.
const SHARE_CARD = path.join(here, 'social', 'share-1200x630.png');
const SHARE = existsSync(SHARE_CARD) ? { file: 'img/share.png', width: 1200, height: 630, alt: 'Life Is: your whole home, in one place that is yours' }
  : { file: 'img/demo-home.png', width: 1280, height: 900, alt: 'The Life Is front page: today, tomorrow and what needs you' };
mkdirSync(path.join(out, 'img'), { recursive: true });
if (existsSync(SHARE_CARD)) copyFileSync(SHARE_CARD, path.join(out, 'img', 'share.png'));
const quoted = (text) => safe(text).replace(/"/g, '&quot;');
const share = (title, about, address) => `<meta property="og:type" content="website">
<meta property="og:site_name" content="Life Is">
<meta property="og:title" content="${quoted(title)}">
<meta property="og:description" content="${quoted(about)}">
<meta property="og:url" content="${SITE}/${address}">
<meta property="og:image" content="${SITE}/${SHARE.file}">
<meta property="og:image:width" content="${SHARE.width}">
<meta property="og:image:height" content="${SHARE.height}">
<meta property="og:image:alt" content="${quoted(SHARE.alt)}">
<meta name="twitter:card" content="summary_large_image">`;
// A bit of code in a sentence gets a Copy button only when it is a whole command or address to type or paste on its own.
const SHELL = /^(docker|sudo|cd|curl|npm|git|ssh|brew|winget|apt|apt-get|systemctl|bash|sh|wsl|powershell|python|pip)\s+\S/;
const ADDRESS = /^https?:\/\/[^\s/]+\S*$/;
const codeSpan = (code) => (SHELL.test(code) ? `<code class="cmd" data-what="command">${code}</code>`
  : ADDRESS.test(code) ? `<code class="cmd" data-what="address">${code}</code>` : `<code>${code}</code>`);
// What a fenced block holds, so its button can say what it copies: "Copy this command", "Copy this file", "Copy this code".
const whatIs = (lang) => (/^(bash|sh|shell|console|cmd|powershell|ps1|zsh|terminal)?$/i.test(lang) ? 'command' : /^(ya?ml|env|ini|toml|json|conf)$/i.test(lang) ? 'file' : 'code');
const inline = (text) => safe(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, (m, code) => codeSpan(code))
  .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
  .replace(/([A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[a-z]{2,})/g, '<a href="mailto:$1">$1</a>');

/** The little of Markdown these pages use: headings, paragraphs, bullets and tables. */
function html(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').split('\n');
  const parts = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading) {
      const id = heading[2].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      parts.push(`<h${heading[1].length}${id ? ` id="${id}"` : ''}>${inline(heading[2])}</h${heading[1].length}>`);
      continue;
    }
    // A fenced block of code: shown as written, and given a Copy button by copy.js. A leading "$ " prompt is not part of the command.
    const fence = /^(\s*)```\s*([\w-]*)\s*$/.exec(line);
    if (fence) {
      const block = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { block.push(lines[i].startsWith(fence[1]) ? lines[i].slice(fence[1].length) : lines[i]); i += 1; }
      while (block.length && !block[block.length - 1].trim()) block.pop();
      const lone = block.filter((l) => l.trim());
      const shown = lone.length && lone.every((l) => /^\$ /.test(l)) ? block.map((l) => l.replace(/^\$ /, '')) : block;
      parts.push(`<div class="code" data-what="${whatIs(fence[2])}"><pre tabindex="0"><code>${safe(shown.join('\n'))}</code></pre></div>`);
      continue;
    }
    // A line that is only {{name}} is a place for something made elsewhere (the setup builder).
    if (/^\{\{\w+\}\}$/.test(line.trim())) { parts.push(line.trim()); continue; }
    if (/^\d+\. /.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) { items.push(`<li>${inline(lines[i].replace(/^\d+\. /, ''))}</li>`); i += 1; }
      i -= 1;
      parts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (line.startsWith('- ')) {
      const items = [];
      while (i < lines.length && lines[i].startsWith('- ')) { items.push(`<li>${inline(lines[i].slice(2))}</li>`); i += 1; }
      i -= 1;
      parts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) { rows.push(lines[i].split('|').slice(1, -1).map((cell) => cell.trim())); i += 1; }
      i -= 1;
      const [head, , ...body] = rows;
      parts.push(`<div class="wide"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const words = [line];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|- |\||\d+\. |\{\{|\s*```)/.test(lines[i + 1])) { i += 1; words.push(lines[i]); }
    parts.push(`<p>${inline(words.join(' '))}</p>`);
  }
  return parts.join('\n');
}

const page = (title, about, address, body, css = '') => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="description" content="${quoted(about)}">
${share(title, about, address)}
<title>${safe(title)}</title>
<style>
  ${fontFace('fraunces-soft.woff2')}
  :root { ${LIGHT} --accent: #422a17; }
  @media (prefers-color-scheme: dark) { :root { ${DARK} --accent: #f2ce47; } }
  h1, h2 { ${DISPLAY} }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 600 17px/1.6 "Nunito Variable", system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 42rem; margin: 0 auto; padding: 2rem 1.1rem 4rem; overflow-wrap: anywhere; }
  h1 { font-size: 1.7rem; line-height: 1.25; margin: 0 0 1rem; }
  h2 { font-size: 1.15rem; margin: 2rem 0 .4rem; color: var(--accent); }
  p, ul { margin: .6rem 0; } ul { padding-left: 1.2rem; }
  a { color: var(--accent); }
  ${bands("")}
  .wide { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; font-size: .93rem; }
  th, td { text-align: left; vertical-align: top; padding: .5rem .6rem; border-bottom: 1px solid var(--line); }
  nav { font-size: .9rem; margin-bottom: 1.5rem; } footer { margin-top: 3rem; font-size: .85rem; color: var(--soft); }
${css ? `  ${css}\n` : ''}</style>
</head>
<body>
<div class="bands" aria-hidden="true"></div>
<main>
${body}
</main>
</body>
</html>
`;

const policy = readFileSync(path.join(here, 'privacy.md'), 'utf8');
writeFileSync(path.join(out, 'privacy.html'), page('Life Is privacy policy', 'Life Is does not collect anything about you. What you put into it stays on your own device, or on a server you run yourself.', 'privacy', `<nav><a href="./">Life Is</a></nav>\n${html(policy)}`));
// A plain page that sets Life Is next to other apps, each line checked against that app's own site (docs/compare.md).
const compare = readFileSync(path.join(here, 'compare.md'), 'utf8');
writeFileSync(path.join(out, 'compare.html'), page('Life Is next to other apps', 'Life Is next to HomeBox, Grocy, Mealie, Cozi, Paprika and others: where the data lives, what each one costs, and who should pick which.', 'compare', `<nav><a href="./">Life Is</a></nav>\n${html(compare)}`));
// The front page has a layout of its own: wider, with pictures of the demo and a way into it.
// Its words are in docs/home.md; the layout and styles are here.
const DEMO = 'https://lifeis.living/demo/';

/** Reads docs/home.md: "## name" starts a part; "key: value" lines, "- " cards (split by " | ") with "  - " lines under them. */
function readHome() {
  const text = readFileSync(path.join(here, 'home.md'), 'utf8').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const parts = {};
  let part = null; let last = null;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const head = /^##\s+(.+)$/.exec(line);
    if (head) { part = { keys: {}, cards: [] }; parts[head[1].trim().toLowerCase()] = part; last = null; continue; }
    if (!part || !line.trim()) continue;
    const sub = /^\s+-\s+(.+)$/.exec(line);
    const card = /^-\s+(.+)$/.exec(line);
    const key = /^([a-z][a-z0-9 ]*?):\s*(.*)$/.exec(line);
    if (sub && part.cards.length) part.cards[part.cards.length - 1].lines.push(sub[1].trim());
    else if (card) { part.cards.push({ cells: card[1].split(' | ').map((c) => c.trim()), lines: [] }); last = null; }
    else if (key) { part.keys[key[1].trim()] = key[2].trim(); last = key[1].trim(); }
    else if (last) part.keys[last] += ` ${line.trim()}`;
  }
  return parts;
}
const HOME = readHome();
/** One part of home.md, or a plain stop if it is missing. */
const homePart = (name) => { if (!HOME[name]) { console.error(`docs/home.md is missing the part "## ${name}".`); process.exit(1); } return HOME[name]; };
/** One line of a part, or a plain stop if it is missing or empty. */
const say = (name, key) => { const v = homePart(name).keys[key]; if (!v) { console.error(`docs/home.md: the part "## ${name}" is missing "${key}:".`); process.exit(1); } return v; };
/** The cards of a part, each with the number of cells it needs. */
const cardsOf = (name, cells) => {
  const list = homePart(name).cards;
  if (!list.length) { console.error(`docs/home.md: the part "## ${name}" has no "- " lines.`); process.exit(1); }
  for (const c of list) if (c.cells.length !== cells) { console.error(`docs/home.md: in "## ${name}", this line needs ${cells} parts split by " | ": ${c.cells.join(' | ')}`); process.exit(1); }
  return list;
};
// Words from home.md: escaped, with **bold** and [links](address).
const words = (text) => safe(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
// One card for each section of the app, in the app's order and by the app's names (frontend/src/App.jsx).
// Each name finishes the sentence "Life is…".
const FEATURES = cardsOf('what', 2).map((c) => c.cells);
const SHOTS = cardsOf('pictures', 2).map((c) => c.cells);
mkdirSync(path.join(out, 'img'), { recursive: true });
const shots = SHOTS.filter(([file]) => {
  const from = path.join(here, '..', 'e2e', 'shots', file);
  if (existsSync(from)) copyFileSync(from, path.join(out, 'img', file));
  return existsSync(path.join(out, 'img', file));
});
const YOURS = cardsOf('yours', 2).map((c) => c.cells);
const PRICES = cardsOf('price', 2);
// Where to get the app (## get in home.md): one card each for Android, iPhone and your own server. A store's button shows
// only once its "open:" line says yes and its address is a real one; until then the card says it is coming.
const maybe = (name, key) => homePart(name).keys[key] ?? '';
const STORES = ['android', 'iphone', 'own'].map((k) => {
  const address = maybe('get', `${k} address`);
  const live = k === 'own' || (/^yes$/i.test(maybe('get', `${k} open`)) && /^https:\/\/\S+$/.test(address));
  const token = (maybe('get', `${k} token`).match(/^\d{1,12}$/) || [''])[0];
  return { key: k, token, title: say('get', k), text: live ? say('get', `${k} ready`) : say('get', `${k} soon`), button: live ? say('get', `${k} button`) : '', address: live ? address : '' };
});
// The store buttons at the top of the front page: only the stores that are open.
const HERO_STORES = STORES.filter((st) => st.key !== 'own' && st.address);
// The picture of the app shown on a phone in place of the wide one, which is too small to read there.
const PHONE_SHOT = HOME.pictures?.keys['phone picture'];
// Places to follow Life Is (## follow): only the ones with a real address are shown. The rest wait in home.md.
const FOLLOW = cardsOf('follow', 3).map((c) => c.cells).filter(([, , address]) => /^https:\/\/\S+$/.test(address));
// lifeis.living/get?from=sticker: the QR codes name the place they were put. This tags the store buttons with that
// word so the stores can count installs by place. The site counts nothing and sends nothing: the word travels only
// if the person taps a store button, and only the store sees it. A missing, odd or too long word changes nothing.
// Google Play takes it as a referrer; the App Store takes it as a campaign name, with the provider token from home.md.
const SOURCE_SCRIPT = `<script>
  (() => { const m = /[?&]from=([a-z0-9_-]{1,40})(?:&|$)/i.exec(location.search); if (!m) return; const from = m[1].toLowerCase();
    for (const a of document.querySelectorAll('a[data-store]')) {
      if (a.dataset.store === 'android') a.href += '&referrer=' + encodeURIComponent('utm_source=qr&utm_campaign=' + from);
      else if (a.dataset.store === 'iphone' && a.dataset.token) a.href += '?pt=' + a.dataset.token + '&ct=' + from + '&mt=8'; } })();
</script>`;
/** The cards that say where to get Life Is. `up` leads back to the site's top from a page in a folder. */
const storeCards = (up = '') => `<div class="stores">
${STORES.map((st) => `  <div class="card"><h3>${safe(st.title)}</h3><p>${words(st.text)}</p>${st.address ? `<p class="act"><a class="button"${/^https:/.test(st.address) && st.key !== 'own' ? ` data-store="${st.key}"${st.token ? ` data-token="${st.token}"` : ''}` : ''} href="${/^https:/.test(st.address) ? st.address : up + st.address}">${safe(st.button)}</a></p>` : ''}</div>`).join('\n')}
</div>`;
const followList = () => (FOLLOW.length ? `<div class="card list">
${FOLLOW.map(([name, text, address]) => `  <p><b><a href="${address}">${safe(name)}</a>.</b> ${words(text)}</p>`).join('\n')}
</div>` : '');
/** Links to the places to follow, for a footer. Reddit is already named there. */
const footerFollow = () => FOLLOW.filter(([, , address]) => address !== REDDIT).map(([name, , address]) => ` · <a href="${address}">${safe(name)}</a>`).join('');
const STORE_CSS = `.stores { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); }
  .stores .card p { margin: .2rem 0 0; }
  .stores .act { margin-top: .9rem; } .stores .button { display: inline-flex; align-items: center; min-height: 44px; background: var(--btn); color: var(--btn-ink); }`;

writeFileSync(path.join(out, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="description" content="${safe(say('page', 'description'))}">
${share(say('page', 'title'), say('page', 'description'), '')}
<title>${safe(say('page', 'title'))}</title>
<script>
  // Shows an iPhone or iPad the App Store button and an Android phone the Google Play one. Anything else, or a browser
  // with scripts off, shows both. An iPad calls itself a Mac, so a Mac with a touch screen counts as one. Nothing is sent.
  (() => { const n = navigator; const on = /Android/i.test(n.userAgent) ? 'on-android'
    : /iPhone|iPad|iPod/.test(n.userAgent) || (/Mac/.test(n.platform) && n.maxTouchPoints > 1) ? 'on-iphone' : '';
    if (on) document.documentElement.classList.add(on); })();
</script>
<link rel="icon" href="icon.png" media="(prefers-color-scheme: light)">
<link rel="icon" href="icon-dark.png" media="(prefers-color-scheme: dark)">
<style>
  ${fontFace('fraunces-soft.woff2')}
  :root { ${LIGHT} --sand: #eead3e; --coral: #e7602b; }
  @media (prefers-color-scheme: dark) { :root { ${DARK} } }
  h1, h2, .bar strong { ${DISPLAY} }
  ${bands("")}
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 600 17px/1.6 "Nunito Variable", system-ui, -apple-system, "Segoe UI", sans-serif; }
  a { color: var(--teal); }
  .hero { position: relative; background: ${HEADER_BROWN}; color: #fff; padding: 1rem 1.1rem 2.5rem; }
  .bar, .wrap { max-width: 64rem; margin: 0 auto; }
  .bar { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
  .bar strong { font-size: 1.15rem; margin-right: auto; display: flex; align-items: center; gap: .5rem; }
  .bar img { width: 2rem; height: 2rem; border-radius: .5rem; }
  .bar a { color: #fff; text-decoration: none; font-size: .95rem; opacity: .9; }
  .pill, .button { display: inline-block; border-radius: 999px; text-decoration: none; font-weight: 600; }
  .pill { background: rgba(255,255,255,.2); padding: .3rem .9rem; }
  /* The first screen: the small tagline, then the dinner line as the big one (owner's words, Dec 23, 2026).
     Both break into even lines, and the name "Life Is" in the headline never splits over two lines. */
  .hero .tag { ${DISPLAY} font-size: 1.05rem; font-style: italic; color: #f2ce47; opacity: 1; margin: 2.6rem 0 0; max-width: none; text-wrap: balance; }
  .hero h1 { font-size: clamp(1.9rem, 5vw, 3rem); line-height: 1.15; margin: .5rem 0 1rem; max-width: 24ch; text-wrap: balance; }
  .hero p { font-size: 1.15rem; max-width: 46ch; margin: 0 0 1.6rem; opacity: .95; }
  .button { background: #f6ead0; color: #422a17; padding: .7rem 1.4rem; margin: 0 .5rem .5rem 0; }
  .button.quiet { background: rgba(255,255,255,.18); color: #fff; }
  .hero .act { display: flex; flex-wrap: wrap; gap: .7rem; } .hero .act .button { margin: 0; min-height: 44px; }
  .on-iphone .hero .store-android, .on-android .hero .store-iphone { display: none; }
  .wrap { padding: 0 1.1rem; }
  .shot { margin: 1.5rem auto 0; display: block; width: 100%; height: auto; border-radius: 1rem; box-shadow: 0 12px 40px rgba(0,0,0,.25); border: 1px solid var(--line); }
  .shot.phone { display: none; }
  @media (max-width: 40rem) { .shot.not-phone { display: none; } .shot.phone { display: block; } }
  h2 { font-size: 1.5rem; margin: 3.5rem 0 .4rem; }
  .lede { color: var(--soft); margin: 0 0 1.4rem; max-width: 60ch; }
  .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 1.25rem; padding: 1.1rem 1.2rem; }
  .card h3 { margin: 0 0 .3rem; font-size: 1.05rem; } .card p { margin: 0; color: var(--soft); font-size: .95rem; }
  .card h3 .lifeis { font-weight: 400; color: var(--soft); }
  .card .act { margin: .9rem 0 0; } .card .act .button { background: var(--btn); color: var(--btn-ink); min-height: 44px; margin: 0; }
  .card .soon { margin-top: .6rem; font-style: italic; }
  .list { max-width: 46rem; padding: .4rem 1.2rem; }
  .list p { padding: .7rem 0; border-top: 1px solid var(--line); } .list p:first-child { border-top: 0; }
  .list b { color: var(--ink); }
  .shots { display: grid; gap: 1.2rem; grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr)); }
  figure { margin: 0; } figure img { width: 100%; height: auto; border-radius: .8rem; border: 1px solid var(--line); display: block; } figcaption { font-size: .9rem; color: var(--soft); margin-top: .4rem; }
  .price { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); }
  .price b { font-size: 1.6rem; display: block; margin: .2rem 0; }
  ul.plain { padding-left: 1.1rem; margin: .4rem 0 0; color: var(--soft); font-size: .95rem; }
  ${STORE_CSS}
  .center { text-align: center; margin: 2.5rem 0; }
  .center .button { background: var(--btn); color: var(--btn-ink); }
  footer { border-top: 1px solid var(--line); margin-top: 4rem; padding: 1.5rem 1.1rem 3rem; font-size: .9rem; color: var(--soft); text-align: center; }
  /* On a phone the menu is one row (the rest of it is further down the same page), the buttons are as wide as the
     screen, and the big picture is the phone app's. */
  @media (max-width: 40rem) {
    .hero { padding-bottom: 1.8rem; }
    .bar { flex-wrap: nowrap; gap: 1.1rem; } .bar strong { white-space: nowrap; }
    .bar a { display: inline-flex; align-items: center; min-height: 44px; }
    .bar .wide-only { display: none; }
    .hero .tag { margin: 1.3rem 0 0; font-size: 1rem; }
    .hero h1 { margin: .4rem 0 .8rem; font-size: 1.9rem; } .hero p { font-size: 1.08rem; margin-bottom: 1.3rem; }
    .hero .act { flex-direction: column; } .hero .act .button { text-align: center; }
    .shot.phone { width: min(80%, 20rem); border-radius: 1.6rem; }
  }
  /* On a phone the smaller pictures sit in one row to swipe through, so they do not take three screens of scrolling. */
  @media (max-width: 40rem) {
    h2 { margin-top: 2.6rem; }
    .shots { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; gap: .8rem; padding-bottom: .4rem; }
    .shots figure { flex: 0 0 86%; scroll-snap-align: start; }
  }
</style>
</head>
<body>
<header class="hero">
  <div class="bar">
    <strong><img src="icon.png" alt=""> Life Is</strong>
    <a class="wide-only" href="#what">${words(say('menu', 'what'))}</a>
    <a class="wide-only" href="#yours">${words(say('menu', 'yours'))}</a>
    <a href="#price">${words(say('menu', 'price'))}</a>
    <a href="docs/">${words(say('menu', 'guides'))}</a>
    <a class="wide-only" href="#get">${words(say('menu', 'get'))}</a>
    <a class="pill wide-only" href="${DEMO}">${words(say('menu', 'demo'))}</a>
  </div>
  <div class="wrap" style="padding:0">
    <p class="tag">${words(say('hero', 'tagline'))}</p>
    <h1>${words(say('hero', 'heading')).replace(/Life Is/g, 'Life&nbsp;Is')}</h1>
    <p>${words(say('hero', 'text'))}</p>
    <div class="act">
${HERO_STORES.map((st) => `      <a class="button store-${st.key}" href="${st.address}">${safe(st.button)}</a>`).join('\n')}
      <a class="button${HERO_STORES.length ? ' quiet' : ''}" href="${DEMO}">${words(say('hero', 'button'))}</a>
    </div>
  </div>
</header>
<div class="bands" aria-hidden="true"></div>
<div class="wrap">
${shots[0] ? `<img class="shot${PHONE_SHOT ? ' not-phone' : ''}" src="img/${shots[0][0]}" alt="${safe(shots[0][1])}" width="1280" height="900" loading="lazy">` : ''}
${PHONE_SHOT ? `<img class="shot phone" src="img/${PHONE_SHOT}" alt="${safe(say('pictures', 'phone words'))}" width="720" height="1558" loading="lazy">` : ''}
<h2 id="what">${words(say('what', 'heading'))}</h2>
<p class="lede">${words(say('what', 'intro'))}</p>
<div class="card list">
${FEATURES.map(([title, text]) => `  <p><span class="lifeis">Life is</span> <b>${safe(title)}.</b> ${safe(text)}</p>`).join('\n')}
</div>

<h2>${words(say('search', 'heading'))}</h2>
<p class="lede">${words(say('search', 'intro'))}</p>
${shots.length > 1 ? `<div class="shots">\n${shots.slice(1).map(([file, caption]) => `  <figure><img src="img/${file}" alt="${safe(caption)}" loading="lazy" width="1280" height="900"><figcaption>${safe(caption)}</figcaption></figure>`).join('\n')}\n</div>` : ''}

<h2 id="yours">${words(say('yours', 'heading'))}</h2>
<p class="lede">${words(say('yours', 'intro'))}</p>
<div class="card list">
${YOURS.map(([title, text]) => `  <p><b>${words(title)}.</b> ${words(text)}</p>`).join('\n')}
</div>

<h2 id="price">${words(say('price', 'heading'))}</h2>
<p class="lede">${words(say('price', 'intro'))}</p>
<div class="price">
${PRICES.map((c) => `  <div class="card"><h3>${words(c.cells[0])}</h3><b>${words(c.cells[1])}</b>\n    <ul class="plain">${c.lines.map((l) => `<li>${words(l)}</li>`).join('')}</ul></div>`).join('\n')}
</div>

<h2 id="get">${words(say('get', 'heading'))}</h2>
<p class="lede">${words(say('get', 'intro'))}</p>
${storeCards()}
${FOLLOW.length ? `
<h2 id="follow">${words(say('follow', 'heading'))}</h2>
<p class="lede">${words(say('follow', 'intro'))}</p>
${followList()}` : ''}

<p class="center"><a class="button" href="${DEMO}">${words(say('demo', 'button'))}</a><br><span style="color:var(--soft);font-size:.95rem">${words(say('demo', 'note'))}</span></p>
<p class="lede" style="text-align:center;margin:0 auto">${words(say('closing', 'text'))}</p>
</div>
<footer>
  <a href="docs/">${words(say('footer', 'guides'))}</a> · <a href="compare">Compare</a> · <a href="privacy">${words(say('footer', 'privacy'))}</a> · <a href="${REDDIT}">${safe(say('footer', 'community'))}</a>${footerFollow()} · ${words(say('footer', 'questions'))} <a href="mailto:${safe(say('footer', 'email'))}">${safe(say('footer', 'email'))}</a>
</footer>
</body>
</html>
`);

// lifeis.living/get: the page the flyers' QR codes open. The same store cards as the front page, and where to follow along.
writeFileSync(path.join(out, 'get.html'), page(`${say('get', 'heading')}: Meals & Home`, say('get', 'intro'), 'get', `<nav><a href="./">Life Is</a></nav>
<h1 class="with-mark"><img src="icon.png" alt="" width="56" height="56"> ${words(say('get', 'heading'))}</h1>
<p>${words(say('get', 'intro'))}</p>
${storeCards()}
${SOURCE_SCRIPT}
<p><a href="${DEMO}">${words(say('demo', 'button'))}</a>: ${words(say('demo', 'note'))}</p>
${FOLLOW.length ? `<h2>${words(say('follow', 'heading'))}</h2>\n<p>${words(say('follow', 'intro'))}</p>\n${followList()}` : ''}
<footer><a href="./">Life Is</a> · <a href="docs/">Guides</a> · <a href="privacy">Privacy policy</a> · <a href="mailto:hello@lifeis.living">hello@lifeis.living</a></footer>`,
`* { box-sizing: border-box; }
  .with-mark { display: flex; align-items: center; gap: .7rem; } .with-mark img { border-radius: .8rem; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 1.25rem; padding: 1rem 1.2rem; }
  .card h3 { margin: 0 0 .2rem; font-size: 1.05rem; }
  .button { border-radius: 999px; text-decoration: none; padding: .6rem 1.3rem; font-weight: 700; }
  .list p { padding: .6rem 0; border-top: 1px solid var(--line); margin: 0; } .list p:first-child { border-top: 0; }
  ${STORE_CSS}`));

// ---------- the guides ----------

/** Whether Life Is for your own server can be downloaded yet. Until it can, the Get started page says so. */
const RELEASED = true;
const IMAGE = 'ghcr.io/lconthehub/lifeis:latest';
// The order the guides are listed in.
const GUIDES = ['getting-started', 'home', 'upkeep', 'licenses', 'garden', 'kitchen', 'money', 'routines', 'care', 'plans', 'holidays', 'trips', 'tags', 'collection', 'mail', 'bank-reading', 'phone', 'siri', 'home-assistant', 'ai-app', 'your-data', 'troubleshooting'];
// Guides that have a page but stay out of the list, the side menu and the "Next" links. None now: the AI app guide (the MCP server) is
// listed so people who want it find it (owner, Dec 17, 2026). AI still stays off the app's everyday pages.
const QUIET = [];
// Pages that were folded into another guide. Each old address stays, as a small page that sends the reader on.
const MOVED = { records: ['home', 'receipts-serial-numbers-and-warranties'], 'pets-and-manual': ['home', 'pets'], reminders: ['upkeep', 'what-comes-due'], install: ['getting-started', 'run-it-on-your-own-server'] };

const guideDir = path.join(here, 'guide');
const guides = GUIDES.filter((slug) => existsSync(path.join(guideDir, `${slug}.md`))).map((slug) => {
  const text = readFileSync(path.join(guideDir, `${slug}.md`), 'utf8').replace(/\r\n/g, '\n');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  const meta = Object.fromEntries(front.split('\n').map((l) => /^(\w+):\s*(.+)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  return { slug, title: meta.title ?? slug, blurb: meta.blurb ?? '', body: html(text) };
});
const listed = guides.filter((g) => !QUIET.includes(g.slug));
for (const file of readdirSync(guideDir)) {
  if (file.endsWith('.md') && !GUIDES.includes(file.slice(0, -3))) console.warn(`docs/guide/${file} is not listed in GUIDES, so it has no page`);
}

const BUILDER = `<p id="no-script" class="note">This builder needs JavaScript. Without it, copy the file below as it is: it works without any changes.</p>
<form id="setup" class="builder" data-image="${IMAGE}" onsubmit="return false">
  <fieldset><legend>Where your records are kept</legend>
    <label><input type="radio" name="store" value="docker" checked> Kept by Docker (simplest)</label>
    <label><input type="radio" name="store" value="folders"> In folders I choose</label>
    <div data-when="store=folders" hidden>
      <label class="field">Folder for your records <input name="data_folder" placeholder="D:/lifeis/data or /home/me/lifeis/data" autocomplete="off"></label>
      <label class="field">Folder for the keys <input name="keys_folder" placeholder="D:/lifeis/keys or /home/me/lifeis/keys" autocomplete="off"></label>
    </div>
  </fieldset>
  <fieldset><legend>Who can open it</legend>
    <label><input type="radio" name="reach" value="computer" checked> This server only</label>
    <label><input type="radio" name="reach" value="network"> Other devices on my home network</label>
    <label><input type="radio" name="reach" value="web"> A web address of its own (https)</label>
    <div data-when="reach=web" hidden>
      <label class="field">The address, already pointing at your server <input name="web_address" placeholder="home.example.com" autocomplete="off" inputmode="url"></label>
    </div>
  </fieldset>
  <fieldset><legend>The rest</legend>
    <label class="field">Port on the server <input name="port" type="number" min="1" max="65535" value="8020"></label>
    <label class="field">Sign out after this many minutes unused (0: never) <input name="idle" type="number" min="0" max="1440" value="15"></label>
    <label><input type="checkbox" name="media"> I run Jellyfin, Emby or Immich on this same server</label>
  </fieldset>
</form>
<h3>Your setup file</h3>
<div class="file">
  <textarea id="compose" readonly rows="22" spellcheck="false" aria-label="docker-compose.yml"># Made with the setup builder at lifeis.living/docs/getting-started
name: lifeis

services:
  lifeis:
    image: ${IMAGE}
    ports:
      - "127.0.0.1:8020:8008"     # this server only
    volumes:
      - lifeis_data:/data        # your records, encrypted
      - lifeis_keys:/keys        # the key that opens them, kept apart
    environment:
      - SESSION_IDLE_MINUTES=15
    restart: unless-stopped

volumes:
  lifeis_data:
  lifeis_keys:
</textarea>
  <p><button type="button" class="copy" id="copy-compose" aria-label="Copy the setup file" hidden>Copy</button> <button type="button" id="download-compose">Download docker-compose.yml</button></p>
</div>`;
const STEPS = `<ol id="steps"><li>Save the file above as <code>docker-compose.yml</code> in your Life Is folder.</li><li>Open a terminal in that folder and run <code class="cmd" data-what="command">docker compose up -d</code>.</li><li>On the server, open <a href="http://localhost:8020">http://localhost:8020</a> and make your account.</li></ol>`;
const NOT_YET = RELEASED ? '' : `<p class="note"><strong>Not released yet.</strong> Life Is for your own server comes out with the app. This page already makes the file you will use, so you can see what is involved; it will not start until then. Meanwhile, <a href="${DEMO}">try the demo</a>.</p>`;

const docPage = (guide) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="description" content="${safe(guide.blurb)}">
${share(`${guide.title} · Life Is`, guide.blurb, guide.slug === 'index' ? 'docs/' : `docs/${guide.slug}.html`)}
<title>${safe(guide.title)} · Life Is</title>
<link rel="icon" href="../icon.png" media="(prefers-color-scheme: light)">
<link rel="icon" href="../icon-dark.png" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="docs.css">
</head>
<body>
<header class="top">
  <a class="brand" href="../"><img src="../icon.png" alt=""> Life Is</a>
  <a href="./">Guides</a>
  <a class="pill" href="${DEMO}">Try the demo</a>
</header>
<div class="bands" aria-hidden="true"></div>
<div class="layout">
<nav class="menu" aria-label="Guides">
${listed.map((g) => `  <a href="${g.slug}.html"${g.slug === guide.slug ? ' aria-current="page"' : ''}>${safe(g.title)}</a>`).join('\n')}
</nav>
<main>
${guide.body.replace('{{builder}}', BUILDER).replace('{{steps}}', STEPS).replace('{{released}}', NOT_YET)}
<script src="copy.js"></script>
${guide.slug === 'getting-started' ? '<script src="setup.js"></script>' : ''}
<p class="next">${(() => { const next = listed.includes(guide) ? listed[listed.indexOf(guide) + 1] : undefined; return next && guide.slug !== 'index' ? `Next: <a href="${next.slug}.html">${safe(next.title)}</a>` : ''; })()}</p>
</main>
</div>
<footer><a href="../">Life Is</a> · <a href="../compare">Compare</a> · <a href="../privacy">Privacy policy</a> · <a href="${REDDIT}">r/lifeisliving on Reddit</a>${footerFollow()} · <a href="mailto:hello@lifeis.living">hello@lifeis.living</a></footer>
</body>
</html>
`;

const docsOut = path.join(out, 'docs');
mkdirSync(docsOut, { recursive: true });
for (const guide of guides) writeFileSync(path.join(docsOut, `${guide.slug}.html`), docPage(guide));
writeFileSync(path.join(docsOut, 'index.html'), docPage({ slug: 'index', title: 'Guides', blurb: 'How Life Is works, part by part.',
  body: `<h1>Guides</h1>\n<p>How Life Is works, part by part. New here? Start with the first one, or <a href="${DEMO}">try the demo</a> and come back when you have a question.</p>\n<div class="cards">\n${
    listed.map((g) => `  <a href="${g.slug}.html"><b>${safe(g.title)}</b><span>${safe(g.blurb)}</span></a>`).join('\n')}\n</div>` }));
for (const [old, [slug, section]] of Object.entries(MOVED)) {
  const to = `${slug}.html#${section}`;
  writeFileSync(path.join(docsOut, `${old}.html`), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="refresh" content="0; url=${to}">
<meta name="robots" content="noindex">
<title>This page has moved · Life Is</title>
</head>
<body>
<p>This page has moved. <a href="${to}">Go on to the new page</a>.</p>
</body>
</html>
`);
}
copyFileSync(path.join(here, 'site-src', 'setup.js'),path.join(docsOut, 'setup.js'));
copyFileSync(path.join(here, 'site-src', 'copy.js'), path.join(docsOut, 'copy.js'));
// docs.css sits one folder down from the font, so it names the font from there.
writeFileSync(path.join(docsOut, 'docs.css'), `${fontFace('../fraunces-soft.woff2')}
:root { ${LIGHT} }
@media (prefers-color-scheme: dark) { :root { ${DARK} } }
h1, h2, .brand { ${DISPLAY} }
${bands("../")}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 600 17px/1.6 "Nunito Variable", system-ui, -apple-system, "Segoe UI", sans-serif; }
a { color: var(--teal); }
.top { background: ${HEADER_BROWN}; color: #fff; padding: .7rem 1.1rem .2rem; display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
.top a { color: #fff; text-decoration: none; opacity: .92; } .top .brand { font-weight: 700; font-size: 1.1rem; margin-right: auto; display: flex; align-items: center; gap: .5rem; opacity: 1; }
.top img { width: 1.8rem; height: 1.8rem; border-radius: .45rem; } .pill { background: rgba(255,255,255,.2); border-radius: 999px; padding: .25rem .9rem; font-weight: 600; }
.layout { max-width: 64rem; margin: 0 auto; padding: 1.5rem 1.1rem 3rem; display: grid; gap: 2rem; grid-template-columns: 14rem minmax(0, 1fr); }
.menu { display: flex; flex-direction: column; gap: .15rem; align-self: start; position: sticky; top: 1rem; font-size: .95rem; }
.menu a { padding: .3rem .7rem; border-radius: .5rem; text-decoration: none; color: var(--ink); }
.menu a[aria-current] { background: var(--btn); color: var(--btn-ink); font-weight: 600; } .menu a:hover { background: var(--line); } .menu a[aria-current]:hover { background: var(--btn); }
@media (max-width: 46rem) { .layout { grid-template-columns: 1fr; gap: 1rem; } .menu { position: static; flex-direction: row; flex-wrap: wrap; } .menu a { background: var(--card); border: 1px solid var(--line); } }
main { min-width: 0; }
h1 { font-size: 1.8rem; line-height: 1.2; margin: 0 0 .8rem; } h2 { font-size: 1.25rem; margin: 2.2rem 0 .4rem; color: var(--deep); } h3 { font-size: 1.05rem; margin: 1.5rem 0 .3rem; }
p, ul, ol { margin: .6rem 0; } ul, ol { padding-left: 1.3rem; } li { margin: .25rem 0; }
code { background: var(--line); border-radius: .3rem; padding: .05rem .35rem; font-size: .92em; }
.wide { overflow-x: auto; } table { border-collapse: collapse; width: 100%; font-size: .94rem; }
th, td { text-align: left; vertical-align: top; padding: .5rem .6rem; border-bottom: 1px solid var(--line); }
.cards { display: grid; gap: .8rem; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); margin-top: 1.2rem; }
.cards a { background: var(--card); border: 1px solid var(--line); border-radius: 1.1rem; padding: .9rem 1rem; text-decoration: none; color: var(--ink); display: block; }
.cards a:hover { border-color: var(--teal); } .cards b { display: block; color: var(--teal); } .cards span { font-size: .92rem; color: var(--soft); }
.note { background: #fbe9bd; color: #422a17; border-radius: .7rem; padding: .7rem .9rem; }
.builder { background: var(--card); border: 1px solid var(--line); border-radius: .9rem; padding: .4rem 1rem 1rem; }
.builder fieldset { border: 0; padding: 0; margin: 1rem 0 0; } .builder legend { font-weight: 700; padding: 0; }
.builder label { display: block; margin: .35rem 0; } .builder .field { font-size: .92rem; color: var(--soft); }
.builder input:not([type=radio]):not([type=checkbox]) { display: block; width: 100%; max-width: 30rem; margin-top: .2rem; padding: .45rem .6rem; border: 1px solid var(--line); border-radius: .5rem; font: inherit; background: var(--paper); color: var(--ink); }
.builder input[type=number] { max-width: 9rem; } .builder [data-when] { margin: .3rem 0 .3rem 1.6rem; }
.file textarea { width: 100%; font: 13.5px/1.5 ui-monospace, Consolas, monospace; padding: .8rem; border: 1px solid var(--line); border-radius: .7rem; background: #14201f; color: #e9efee; white-space: pre; overflow-x: auto; resize: vertical; }
button { font: inherit; font-weight: 600; background: var(--btn); color: var(--btn-ink); border: 0; border-radius: 999px; padding: .5rem 1.1rem; min-height: 44px; cursor: pointer; margin-right: .4rem; }
.copy { background: var(--card); color: var(--ink); border: 1px solid var(--soft); }
.copy:hover { border-color: var(--teal); } .copy:focus-visible, .code pre:focus-visible { outline: 3px solid var(--teal); outline-offset: 2px; }
.copy.inline { margin: .1rem 0 .1rem .4rem; padding: .3rem .9rem; }
.code { margin: .9rem 0; border: 1px solid var(--line); border-radius: .7rem; background: var(--card); overflow: hidden; }
.code .copy { display: block; margin: .4rem .5rem .1rem auto; }
.code pre { margin: 0; padding: .6rem .9rem .9rem; overflow-x: auto; font: 13.5px/1.5 ui-monospace, Consolas, monospace; }
.code code { background: none; padding: 0; font: inherit; }
code.cmd { overflow-wrap: anywhere; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.next { margin-top: 2.5rem; font-weight: 600; }
footer { border-top: 1px solid var(--line); padding: 1.3rem 1.1rem 2.5rem; font-size: .9rem; color: var(--soft); text-align: center; }
`);
console.log(`The website is in docs/site: a front page, the privacy policy and ${guides.length} guides`);

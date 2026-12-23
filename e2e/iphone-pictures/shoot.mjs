// Starts each simulator, opens the app on its pages, takes the pictures and measures the pages. See README.md.
//   node e2e/iphone-pictures/shoot.mjs <duo|iphone|iphone-middle|ipad|watch>
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const which = process.argv[2];
const top = path.join(here, '..', '..');
const products = path.join(top, 'frontend/ios/App/build/Build/Products');
const app = path.join(products, 'Debug-iphonesimulator/App.app');
const watchApp = path.join(products, 'Debug-watchsimulator/WatchApp.app');
const out = path.join(top, 'iphone-pictures', which);
const APP = 'living.lifeis.app'; const WATCH = 'living.lifeis.app.watchkitapp';
const box = '/tmp/lifeis-pictures';
mkdirSync(out, { recursive: true });
const notes = { devices: {} };
const say = (...words) => { const line = [new Date().toISOString().slice(11, 19), ...words].join(' '); console.log(line); appendFileSync(path.join(out, 'log.txt'), `${line}\n`); };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (cmd, args, options = {}) => {
  const done = spawnSync(cmd, args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024, ...options });
  return { ok: done.status === 0, text: `${done.stdout ?? ''}${done.stderr ?? ''}`.trim() };
};
const sim = (...args) => run('xcrun', ['simctl', ...args]);
const must = (...args) => { const done = sim(...args); if (!done.ok) throw new Error(`simctl ${args.join(' ')}: ${done.text}`); return done.text; };

const types = JSON.parse(execFileSync('xcrun', ['simctl', 'list', '-j', 'devicetypes'], { encoding: 'utf8' })).devicetypes;
const runtimes = JSON.parse(execFileSync('xcrun', ['simctl', 'list', '-j', 'runtimes'], { encoding: 'utf8' })).runtimes.filter((r) => r.isAvailable);

/** A new, empty simulator: the first of these names that a runtime on this Mac can run. `before` picks the runtime by version. */
function makeDevice(names, platform, before = null) {
  for (const name of names) {
    const type = types.find((t) => t.name === name);
    if (!type) continue;
    const able = runtimes.filter((r) => r.platform === platform && r.supportedDeviceTypes.some((d) => d.identifier === type.identifier));
    const runtime = (before && able.find((r) => r.version === before)) || able[0];
    if (!runtime) continue;
    const udid = must('create', `Pictures ${name}`, type.identifier, runtime.identifier);
    say(name, runtime.name, udid);
    return { udid, name, runtime: runtime.name };
  }
  throw new Error(`No simulator for ${names.join(', ')}`);
}

function boot(device) {
  const done = run('xcrun', ['simctl', 'bootstatus', device.udid, '-b'], { timeout: 480_000 });
  if (!done.ok) throw new Error(`boot: ${done.text.slice(-400)}`);
  say('booted', device.name);
}

const launch = (udid, id, more = {}) => {
  const env = { ...process.env, SIMCTL_CHILD_LIFEIS_PICTURES: box };
  for (const [key, value] of Object.entries(more)) env[`SIMCTL_CHILD_${key}`] = value;
  const done = run('xcrun', ['simctl', 'launch', '--terminate-running-process', udid, id], { env });
  if (!done.ok) throw new Error(`launch: ${done.text}`);
};

let asked = 0;
/** Runs a piece of page code in the app and gives back what it returns. */
async function ask(code, wait = 30_000) {
  const id = `q${(asked += 1)}`;
  writeFileSync(`${box}/ask.tmp`, `// ${id}\n${code}`);
  renameSync(`${box}/ask.tmp`, `${box}/ask.js`);
  const until = Date.now() + wait;
  while (Date.now() < until) {
    await sleep(200);
    try {
      const answer = JSON.parse(readFileSync(`${box}/answer.json`, 'utf8'));
      if (answer.id !== id) continue;
      if (answer.error) throw Object.assign(new Error(answer.error), { fromPage: true });
      return answer.value;
    } catch (problem) { if (problem.fromPage) throw problem; }
  }
  throw new Error('The app did not answer');
}

async function openApp(device) {
  rmSync(box, { recursive: true, force: true }); mkdirSync(box, { recursive: true });
  must('install', device.udid, app);
  launch(device.udid, APP);
  const until = Date.now() + 420_000; let last = '';
  while (Date.now() < until) {
    await sleep(3000);
    const stage = await ask("return JSON.stringify([window.picturesStage ?? 'none', Boolean(document.querySelector('main h1, header')), location.href, document.body.innerText.slice(0, 200)])", 15_000).catch((e) => `["${String(e.message).slice(0, 80).replace(/["\\\n]/g, ' ')}",false]`);
    if (stage !== last) { say('app:', stage.slice(0, 300)); last = stage; }
    const [where, drawn] = JSON.parse(stage);
    if (String(where).startsWith('failed')) throw new Error(where);
    if (where === 'ready' && drawn) { await sleep(6000); return; }
  }
  throw new Error(`The app never opened: ${last}`);
}

/**
 * Waits until the page has what it should show: its own words are there (`wants`), nothing says Loading, and the words have stopped
 * changing. A simulator on a shared Mac can take many seconds. No picture is taken of a page that never got there.
 */
async function settled(wants, inside = 'main') {
  let last = null; let same = 0; const until = Date.now() + 90_000;
  while (Date.now() < until) {
    const text = await ask(`return document.querySelector(${JSON.stringify(inside)})?.innerText ?? ''`).catch(() => null);
    same = text !== null && text === last ? same + 1 : 0; last = text;
    if (text && wants.test(text) && !/Loading…|One moment/.test(text) && same >= 2) return;
    await sleep(900);
  }
  throw new Error(`Never showed ${wants}: ${String(last).replace(/\s+/g, ' ').slice(0, 200)}`);
}
const go = async (where, wants = /\S/) => {
  await ask(`history.pushState({}, '', ${JSON.stringify(where)}); dispatchEvent(new PopStateEvent('popstate')); return 'ok'`);
  await sleep(1200);
  await settled(wants);
  await ask("window.scrollTo(0, 0); document.activeElement?.blur?.(); await document.fonts.ready; return 'ok'");
  await sleep(700);
};
/** Presses the first button or link whose words start with these. */
const press = async (words, inside = 'body') => {
  const did = await ask(`const w = ${JSON.stringify(words)}; const all = [...document.querySelectorAll(${JSON.stringify(inside)} + ' button, ' + ${JSON.stringify(inside)} + ' a')];
    const one = all.find((b) => (b.innerText.trim() || b.getAttribute('aria-label') || '').startsWith(w) || (b.getAttribute('aria-label') || '').startsWith(w)); if (!one) return 'none: ' + all.map((b) => b.innerText.trim() || b.getAttribute('aria-label')).join(' | ').slice(0, 600); one.click(); return 'ok'`);
  await sleep(1200);
  if (did !== 'ok') throw new Error(`press ${words}: ${did}`);
};

/** The page's size, the room the device asks for at each edge, and what sits under that room or off the screen. */
const measure = () => ask(`
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe); const s = getComputedStyle(probe);
  const edge = { top: parseFloat(s.paddingTop), right: parseFloat(s.paddingRight), bottom: parseFloat(s.paddingBottom), left: parseFloat(s.paddingLeft) }; probe.remove();
  const hidden = [];
  for (const el of document.querySelectorAll('button, a, input, select, h1, h2, [role=dialog] *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    const style = getComputedStyle(el); if (style.visibility === 'hidden' || style.opacity === '0') continue;
    if (el.closest('.overflow-x-auto')) continue;
    const says = (el.innerText || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40);
    if (r.right > innerWidth - edge.right + 1) hidden.push(['right', says, Math.round(r.right)]);
    else if (r.left < edge.left - 1) hidden.push(['left', says, Math.round(r.left)]);
  }
  return JSON.stringify({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio, edge, scrollWidth: document.documentElement.scrollWidth, hidden: hidden.slice(0, 12), path: location.pathname })`).then(JSON.parse);

const sizeOf = (file) => { const text = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]).text; const n = [...text.matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1])); return n.length === 2 ? `${n[0]}x${n[1]}` : 'unknown'; };
function shoot(device, folder, name, display = null) {
  mkdirSync(path.join(out, folder), { recursive: true });
  const file = path.join(out, folder, `${name}.png`);
  const done = sim('io', device.udid, 'screenshot', '--type=png', ...(display ? [`--display=${display}`] : []), file);
  if (!done.ok) { say('no picture', name, done.text.slice(-200)); return null; }
  return sizeOf(file);
}

const niceBar = (udid) => sim('status_bar', udid, 'override', '--time', '9:41', '--batteryState', 'discharging', '--batteryLevel', '100', '--cellularBars', '4', '--wifiBars', '3');

/** The pages to picture: name, address (or what to do), the words that show it is loaded, and what to do afterward. */
const roast = async () => {
  await go('/recipes', /pot roast/i);
  const href = await ask("const a = [...document.querySelectorAll('main a')].find((x) => /pot roast/i.test(x.innerText)); return a ? a.getAttribute('href') : ''");
  if (!href) throw new Error('No link to the pot roast recipe');
  await go(href, /chuck roast[\s\S]*Brown the roast/i);
};
const leave = () => press('Leave', '[data-cooking]').catch((e) => say(e.message));
const STORE = [
  ['01-home', '/', /Don't forget[\s\S]*Garage shelves[\s\S]*Morning/],
  ['02-week', '/week', /Sheet-pan chicken tacos[\s\S]*Leek and potato soup/],
  ['03-recipe', roast],
  ['04-cooking', async () => { await roast(); await press('Start cooking'); await settled(/Brown the roast[\s\S]*Next step/, '[data-cooking]'); }, null, leave],
  ['05-groceries', '/groceries', /Dish soap[\s\S]*Tortillas/],
  ['06-pantry', '/pantry', /Hot sauce/i],
  ['07-things', '/things', /Blue linen/],
  ['08-projects', '/projects', /Linen summer dress[\s\S]*Garage shelves/],
  ['09-garden', '/garden', /Watering[\s\S]*Tomatoes/],
  ['10-recipes', '/recipes', /pot roast/i],
  ['11-calendar', '/calendar', /Sheet-pan chicken tacos/],
];
const CHECKS = [
  ['16-search', async () => { await go('/', /Don't forget/); await press('Search'); }, null, () => press('Close', '[role=dialog]').catch((e) => say(e.message))],
  ['17-menu', async () => { await go('/groceries', /Dish soap/); await ask("document.querySelector('[data-life-sentence] button').click(); return 'ok'"); await sleep(500); }],
  ['19-popup', async () => { await go('/projects', /Linen summer dress/); await press('+ New project'); }, null, () => press('Close', '[role=dialog]').catch((e) => say(e.message))],
];

async function tour(device, folder, { display = null, only = null, pages = STORE } = {}) {
  const list = []; notes.devices[folder] = { ...device, pages: list };
  for (const [name, where, wants, after] of pages.filter(([n]) => !only || only.some((o) => n.includes(o)))) {
    try {
      if (typeof where === 'string') await go(where, wants); else await where();
      const size = shoot(device, folder, name, display);
      list.push({ name, size, ...(await measure()) });
      if (after) await after();
    } catch (problem) { say(folder, name, problem.message); list.push({ name, problem: problem.message }); }
  }
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(notes, null, 1));
  say(folder, 'done', list.filter((p) => p.size).length, 'pictures');
}

// ---------- the iPhone Duo ----------

let foldTool = null; let packing = null;
function buildFold() {
  const sdk = run('xcrun', ['--sdk', 'iphonesimulator', '--show-sdk-path']).text;
  const done = run('xcrun', ['--sdk', 'iphonesimulator', 'clang', '-arch', 'arm64', '-mios-simulator-version-min=26.0', '-isysroot', sdk, '-fobjc-arc', '-framework', 'Foundation', path.join(here, 'fold.m'), '-o', '/tmp/fold']);
  if (!done.ok) throw new Error(`fold.m: ${done.text}`);
  run('codesign', ['-s', '-', '-f', '/tmp/fold']);
  foldTool = '/tmp/fold';
}
const send = (udid, kind, value, pack) => sim('spawn', udid, foldTool, kind, String(value), pack);
const pageSize = async () => JSON.parse(await ask('return JSON.stringify([innerWidth, innerHeight])'));

/** Moves the hinge and waits for the app's own window to change. The first time, tries each way of packing the event. */
async function move(device, kind, value, wanted) {
  const before = await pageSize();
  for (const pack of packing ? [packing] : ['binary', 'cf', 'xml', 'cfxml']) {
    const sent = send(device.udid, kind, value, pack);
    await sleep(4000);
    const now = await pageSize().catch(() => null);
    say(`${kind} ${value} (${pack})`, sent.text.replace(/\n/g, '; '), JSON.stringify(before), 'to', JSON.stringify(now));
    if (now && wanted(now)) { packing = pack; return true; }
  }
  return false;
}

/** If the event does nothing: Xcode's Device Hub, its buttons pressed the way a person would. */
async function pressHub(words) {
  const script = `
    tell application "System Events"
      set hub to first process whose name contains "Device Hub" or name contains "DeviceHub" or name is "Simulator"
      set frontmost of hub to true
      repeat with one in (entire contents of window 1 of hub)
        try
          if (role of one is "AXButton" or role of one is "AXRadioButton" or role of one is "AXMenuButton") and ((name of one as text) is "${words}" or (description of one as text) is "${words}" or (help of one as text) is "${words}") then
            click one
            return "pressed"
          end if
        end try
      end repeat
      set told to ""
      repeat with one in (entire contents of window 1 of hub)
        try
          set told to told & (role of one) & ":" & (name of one) & "/" & (description of one) & " ; "
        end try
      end repeat
      return told
    end tell`;
  const done = run('osascript', ['-e', script], { timeout: 180_000 });
  say(`hub "${words}":`, done.text.slice(0, 3000));
  await sleep(5000);
  return done.text === 'pressed';
}
function openHub(udid) {
  const dev = run('xcode-select', ['-p']).text;
  say('hub apps:', run('bash', ['-c', `ls "${dev}/Applications" "${dev}/../Applications" 2>/dev/null; ls -d /Applications/*Hub* /Applications/*Simulator* 2>/dev/null`]).text);
  for (const name of ['Device Hub', 'DeviceHub', 'Simulator']) {
    const done = run('bash', ['-c', `open -a "${name}" --args -CurrentDeviceUDID ${udid} || open "$(find "${dev}/.." -maxdepth 4 -name "${name}.app" | head -1)"`]);
    say('open', name, done.ok, done.text.slice(0, 200));
    if (done.ok) return;
  }
}

async function duo() {
  const device = makeDevice(['iPhone Duo'], 'iOS', '27.1');
  boot(device); niceBar(device.udid);
  say(sim('io', device.udid, 'enumerate').text.slice(0, 4000));
  buildFold();
  await openApp(device);
  const first = await pageSize(); say('first size', first);
  const isOpen = ([w, h]) => Math.max(w, h) > 800;
  const wide = ([w, h]) => isOpen([w, h]) && w > h; const tall = ([w, h]) => isOpen([w, h]) && h > w;

  const lit = () => { const got = {}; for (const d of ['primary', 'primary-1', '1', '3']) { const file = path.join('/tmp', `lit-${d}.png`); rmSync(file, { force: true }); const done = sim('io', device.udid, 'screenshot', '--type=png', `--display=${d}`, file); got[d] = done.ok && existsSync(file) ? `${sizeOf(file)} ${readFileSync(file).length} bytes` : done.text.slice(-120); } return got; };
  /** The display that is lit: the biggest picture file (a dark one packs to almost nothing). */
  const best = () => { let top = ['primary', 0]; for (const d of ['primary', 'primary-1']) { const file = `/tmp/best-${d}.png`; rmSync(file, { force: true }); if (sim('io', device.udid, 'screenshot', '--type=png', `--display=${d}`, file).ok && existsSync(file)) { const n = readFileSync(file).length; if (n > top[1]) top = [d, n]; } } return top[0]; };
  notes.duo = { first, lit: lit() }; say(JSON.stringify(notes.duo));

  if (isOpen(first)) await move(device, 'hinge', 0, (s) => !isOpen(s));
  if (!isOpen(await pageSize())) await tour(device, 'duo-closed', { display: best(), pages: [...STORE, ...CHECKS] });

  let opened = await move(device, 'hinge', 180, isOpen);
  if (!opened) { openHub(device.udid); await sleep(15_000); await pressHub('Open'); opened = isOpen(await pageSize().catch(() => [0, 0])); notes.duo.byHub = opened; }
  notes.duo.opened = opened; notes.duo.litOpen = lit(); say('open', opened, JSON.stringify(notes.duo.litOpen));
  if (!opened) { shoot(device, 'duo-trouble', 'after-open'); run('screencapture', ['-x', path.join(out, 'duo-trouble-mac.png')]); return; }

  const now = await pageSize();
  await tour(device, wide(now) ? 'duo-open' : 'duo-open-tall', { display: best(), pages: [...STORE, ...CHECKS] });
  // Half open, like a laptop or a book: does anything important sit in the fold?
  await send(device.udid, 'hinge', 110, packing ?? 'binary'); await sleep(3000);
  await tour(device, 'duo-half-open', { display: best(), only: ['home', 'cooking'] });
  await send(device.udid, 'hinge', 180, packing ?? 'binary'); await sleep(3000);
  // Turned.
  const want = wide(now) ? tall : wide;
  let turned = false;
  for (const way of ['landscape-left', 'portrait', 'landscape-right']) { turned = await move(device, 'turn', way, want); if (turned) { notes.duo.turnedBy = way; break; } }
  if (!turned) { openHub(device.udid); await sleep(8000); await pressHub('Rotate Right'); turned = want(await pageSize()); }
  notes.duo.turned = turned;
  if (turned) await tour(device, wide(now) ? 'duo-open-tall' : 'duo-open', { display: best(), pages: [...STORE, ...CHECKS] });
  // Folding shut in the middle of something keeps the page.
  await go('/pantry'); const was = await ask('return location.pathname');
  await send(device.udid, 'turn', 'portrait', packing ?? 'binary'); await send(device.udid, 'hinge', 0, packing ?? 'binary'); await sleep(4000);
  notes.duo.keptPage = [was, await ask('return location.pathname').catch((e) => e.message), await pageSize().catch(() => null)];
  if (!isOpen(first)) return;
}

// ---------- iPhone, iPad and watch ----------

const phoneNames = ['iPhone 18 Pro Max', 'iPhone 17 Pro Max', 'iPhone 16 Pro Max'];
const middleNames = ['iPhone 18 Pro', 'iPhone 17 Pro', 'iPhone 16 Pro'];
const padNames = ['iPad Pro 13-inch (M6)', 'iPad Pro 13-inch (M5)', 'iPad Pro 13-inch (M4)', 'iPad Air 13-inch (M4)', 'iPad Air 13-inch (M3)'];
const watchNames = ['Apple Watch Ultra 4 (49mm)', 'Apple Watch Ultra 3 (49mm)', 'Apple Watch Series 12 (46mm)', 'Apple Watch Series 11 (46mm)'];

/** The unlock screen, for Apple's review of the purchase: the app as a new person has it, before the trial and the unlock. */
async function unlockScreen(device, folder) {
  await ask("await window.picturesKept.set('unlocked', false); setTimeout(() => location.replace('/'), 200); return 'ok'");
  await sleep(8000);
  await settled(/Don't forget/);
  await go('/settings/data', /Unlocking Life Is/);
  await ask("const h = [...document.querySelectorAll('main h2')].find((x) => /Unlocking Life Is/.test(x.innerText)); const bar = document.querySelector('header').getBoundingClientRect().height; window.scrollTo(0, h.getBoundingClientRect().top + scrollY - bar - 32); return 'ok'");
  await sleep(1200);
  notes.unlock = { size: shoot(device, folder, 'unlock'), words: await ask("return document.querySelector('main').innerText.slice(0, 1500)") };
}

async function plain(names, folder) {
  const device = makeDevice(names, 'iOS', '27.0');
  boot(device); niceBar(device.udid);
  await openApp(device);
  await tour(device, folder);
  return device;
}

/** What the iPhone would hand the watch: the grocery list, today, projects, and one dish being cooked. */
async function forWatch() {
  await go('/');
  await ask(`window.lifeisTryWatch = { showHome: async ({ home }) => { window.picturesHome = home; }, show: async ({ cook }) => { if (JSON.parse(cook).dishes.length) window.picturesCook = cook; }, status: async () => ({ supported: true, paired: true, installed: true, reachable: true }), addListener: async () => ({ remove() {} }) };
    localStorage.setItem('lifeis.watchOn', 'on'); dispatchEvent(new Event('lifeis-watch-on')); return 'ok'`);
  for (let i = 0; i < 30; i += 1) {
    await sleep(1500);
    if (await ask("const h = window.picturesHome ? JSON.parse(window.picturesHome) : null; return h && h.groceries.length && h.today.length && h.projects?.length ? 'yes' : 'no'") === 'yes') break;
  }
  await roast(); await press('Start cooking'); await settled(/Next step/, '[data-cooking]'); await sleep(2500);
  const [home, cook] = JSON.parse(await ask('return JSON.stringify([window.picturesHome ?? null, window.picturesCook ?? null])'));
  await press('Leave', '[data-cooking]').catch(() => {});
  await ask("localStorage.removeItem('lifeis.watchOn'); return 'ok'");
  if (!home) throw new Error('Nothing for the watch');
  writeFileSync('/tmp/watch-home.json', home); if (cook) writeFileSync('/tmp/watch-cook.json', cook);
  writeFileSync(path.join(out, 'watch-data.json'), JSON.stringify({ home: JSON.parse(home), cook: cook ? JSON.parse(cook) : null }, null, 1));
}

async function watch() {
  if (!existsSync('/tmp/watch-home.json')) throw new Error('The iPhone made nothing for the watch');
  const device = makeDevice(watchNames, 'watchOS', '27.0');
  boot(device);
  must('install', device.udid, watchApp);
  rmSync(box, { recursive: true, force: true }); mkdirSync(box, { recursive: true });
  const cooking = existsSync('/tmp/watch-cook.json');
  writeFileSync(`${box}/home.json`, readFileSync('/tmp/watch-home.json'));
  if (cooking) writeFileSync(`${box}/cook.json`, readFileSync('/tmp/watch-cook.json'));
  const list = []; notes.devices.watch = { ...device, pages: list };
  for (const page of ['groceries', 'today', 'outOf', 'projects', ...(cooking ? ['cooking'] : [])]) {
    try {
      launch(device.udid, WATCH, { LIFEIS_PAGE: page, ...(page === 'cooking' ? { LIFEIS_COOK: '1' } : {}) });
      await sleep(list.length ? 8000 : 20_000);
      list.push({ name: page, size: shoot(device, 'watch', page) });
    } catch (problem) { say('watch', page, problem.message); list.push({ name: page, problem: problem.message }); }
  }
}

const jobs = {
  duo,
  async iphone() { const device = await plain(phoneNames, 'iphone-large'); await forWatch().catch((e) => { say('for the watch:', e.message); notes.watchData = e.message; }); await unlockScreen(device, 'iphone-unlock').catch((e) => { say('unlock:', e.message); notes.unlock = e.message; }); sim('shutdown', device.udid); },
  async 'iphone-middle'() { const device = await plain(middleNames, 'iphone-middle'); sim('shutdown', device.udid); },
  async ipad() { const device = await plain(padNames, 'ipad'); sim('shutdown', device.udid); },
  watch,
};
const save = () => writeFileSync(path.join(out, 'report.json'), JSON.stringify(notes, null, 1));
try { await jobs[which](); } catch (problem) {
  say(which, 'stopped:', problem.message); notes.stopped = problem.message;
  mkdirSync(path.join(out, 'trouble'), { recursive: true });
  sim('io', 'booted', 'screenshot', '--type=png', path.join(out, 'trouble', `${which}.png`));
}
save();
sim('shutdown', 'all');
say('report', JSON.stringify(notes));

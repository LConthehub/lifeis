// Not a walk-through: an audit. Finds controls shorter than 44px at 375x812 on every menu and Settings page of the
// demo, and writes e2e/shots/audit-targets.md. It changes nothing in the app. Run it with
//   node e2e/run.mjs audit-targets          (it is registered in run.mjs like a walk-through, kept out of the default list)
// or by hand:  node e2e/specs/audit-targets.mjs <base url> <shots folder>   (the spec file next to the others calls this)
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { browserChoice } from './browser.mjs';

export const PAGES = ['/', '/recipes', '/week', '/groceries', '/pantry', '/prices', '/things', '/things/kinds', '/things/places', '/things/places/stickers', '/things/activities',
  '/routines', '/garden', '/day-counts', '/measures', '/jottings', '/medicines', '/care', '/checkups', '/check-in', '/incident-log', '/things/upkeep', '/things/upkeep/chart',
  '/things/stickers', '/things/report', '/things/packing', '/manual', '/privacy-check', '/what-this-app-sends', '/manual/services', '/manual/meters', '/things/wishlist', '/things/licenses',
  '/things/renting', '/things/pets', '/projects', '/calendar', '/mail', '/plans', '/plans/holidays', '/plans/trips', '/media', '/media/books', '/media/ebooks',
  '/media/audiobooks', '/media/lists', '/media/connections', '/tags', '/money', '/money/year', '/money/goals', '/money/income', '/money/splits', '/connect',
  '/settings', '/settings/home', '/settings/reminders', '/settings/calendars', '/settings/connections', '/settings/account', '/settings/data'];

// One add form per main page: the page, the button that opens it.
const OPENERS = [['/', /^Customize$/], ['/groceries', /^Share the list$/], ['/recipes', /^\+ New/], ['/projects', /^\+ New/], ['/care', /^\+ ?(Add|New)|^Add /], ['/calendar', /^\+|^Add /],
  ['/pantry', /^\+ ?(Add|New)|^Add /], ['/things', /^\+ ?(Add|New)|^Add /], ['/week', /^\+ ?(Add|New)|^Add /]];

// Runs in the page: every visible control under `root` whose tap area is under 44px tall.
function measure(rootSel) {
  const root = rootSel ? document.querySelector(rootSel) : document;
  if (!root) return [];
  const SEL = 'button, a[role=button], a[href], input, select, textarea, [role=checkbox], [role=switch], [role=tab], [role=radio], summary';
  const seen = new Set();
  const out = [];
  const visible = (el) => {
    if (!el.checkVisibility({ checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return false;
    for (let n = el, i = 0; n && n.nodeType === 1 && i < 4; n = n.parentElement, i += 1) { const b = n.getBoundingClientRect(); if (b.width <= 2 && b.height <= 2) return false; }
    return true;
  };
  const nameOf = (el) => {
    const t = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.title || el.getAttribute('name') || el.id || '').replace(/\s+/g, ' ').trim();
    return t.slice(0, 50) || `<${el.tagName.toLowerCase()}>`;
  };
  for (const el of root.querySelectorAll(SEL)) {
    if (el.tagName === 'INPUT' && ['hidden', 'file'].includes(el.type)) continue;
    if (el.tagName === 'A' && el.getAttribute('role') !== 'button' && getComputedStyle(el).display === 'inline') continue; // a link inside a sentence
    if (!visible(el)) continue;
    if (el.closest('[aria-hidden=true]')) continue;
    // The thing a finger really lands on: a wrapping label, link or button, if there is one.
    let box = el;
    const wrap = el.closest('label, a[href], button, [role=button], summary');
    if (wrap && wrap !== el && root.contains(wrap) && visible(wrap)) box = wrap;
    if (['checkbox', 'radio'].includes(el.type) || el.getAttribute('role') === 'checkbox' || el.getAttribute('role') === 'radio') { const lab = el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)); if (lab && visible(lab)) box = lab; }
    const h = box.getBoundingClientRect().height;
    if (h >= 43.5) continue;
    if (seen.has(box) && box !== el) continue;
    seen.add(box);
    const cls = String(el.getAttribute('class') || '').replace(/\s+/g, ' ').trim();
    const kind = el.tagName.toLowerCase() + (el.type && el.tagName === 'INPUT' ? `[${el.type}]` : '') + (el.getAttribute('role') ? `[${el.getAttribute('role')}]` : '');
    const hook = [...el.attributes, ...(box.attributes ?? [])].map((a) => a.name).find((n) => n.startsWith('data-') && !n.startsWith('data-react'));
    out.push({ name: nameOf(el), kind, h: Math.round(h * 10) / 10, cls: cls.slice(0, 90), hook: hook ?? '' });
  }
  return out;
}

export async function audit(base, shots) {
  const browser = await chromium.launch({ ...browserChoice, headless: true });
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => {
    const style = document.createElement('style');
    style.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}';
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
  });
  const page = await context.newPage();
  const settle = async () => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400); };
  await page.goto(base + '/'); await settle();
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.waitForSelector('main', { timeout: 15000 }); await settle();
  if (await page.getByRole('dialog').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }

  const results = []; // { where, list, sideways }
  for (const p of PAGES) {
    await page.goto(base + p); await settle();
    const list = await page.evaluate(measure, 'main');
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    results.push({ where: p, list, sideways });
  }
  const dialogs = [];
  for (const [p, label] of OPENERS) {
    await page.goto(base + p); await settle();
    if (p === '/groceries') { const more = page.getByRole('button', { name: 'More', exact: true }); if ((await more.count()) && (await more.first().getAttribute('aria-expanded')) === 'false') await more.first().click(); }
    const button = page.locator('main button, main a[role=button]').filter({ hasText: label }).first();
    if (!(await button.isVisible().catch(() => false))) { dialogs.push({ where: `${p} (no opener found)`, list: [], skipped: true }); continue; }
    await button.click().catch(() => {}); await page.waitForTimeout(500);
    const dlg = page.locator('[role=dialog]').first();
    const open = await dlg.isVisible().catch(() => false);
    const list = await page.evaluate(measure, open ? '[role=dialog]' : 'main');
    dialogs.push({ where: `${p} ${open ? 'dialog' : 'form on the page'}`, list });
  }
  await browser.close();

  const all = [...results, ...dialogs];
  const total = all.reduce((n, r) => n + r.list.length, 0);
  // Which kinds of control and which class lists repeat across pages: a shared component is the likely cause.
  const groups = new Map();
  for (const r of all) for (const c of r.list) {
    const key = `${c.kind} | ${c.cls}`;
    const g = groups.get(key) ?? { n: 0, pages: new Set(), example: c.name, h: c.h };
    g.n += 1; g.pages.add(r.where); groups.set(key, g);
  }
  const top = [...groups.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 25);
  let md = `# Controls under 44px at 375x812\n\nTotal short controls: ${total} on ${all.filter((r) => r.list.length).length} of ${all.length} pages and dialogs.\n\n`;
  md += `## Pages, most first\n\n| Page | Short |\n|---|---|\n`;
  for (const r of [...all].sort((a, b) => b.list.length - a.list.length)) md += `| ${r.where}${r.sideways ? ' (SCROLLS SIDEWAYS)' : ''} | ${r.list.length} |\n`;
  md += `\n## Repeated looks (likely shared components)\n\n| Count | Pages | Control | Height | Example | Classes |\n|---|---|---|---|---|---|\n`;
  for (const [key, g] of top) { const [kind, cls] = key.split(' | '); md += `| ${g.n} | ${g.pages.size} | ${kind} | ${g.h} | ${g.example.replace(/\|/g, '/')} | ${cls.replace(/\|/g, '/')} |\n`; }
  md += `\n## Every control\n`;
  for (const r of all) {
    md += `\n### ${r.where}: ${r.list.length}${r.skipped ? ' (not covered)' : ''}\n\n`;
    for (const c of r.list) md += `- "${c.name.replace(/\|/g, '/')}" ${c.kind}, ${c.h}px${c.hook ? `, ${c.hook}` : ''}, \`${c.cls}\`\n`;
  }
  mkdirSync(shots, { recursive: true });
  writeFileSync(path.join(shots, 'audit-targets.md'), md);
  return { total, all, top };
}

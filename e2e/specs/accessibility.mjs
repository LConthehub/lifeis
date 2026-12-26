// Every page of Life Is, checked against the common standard (WCAG 2.1 AA), in light and in dark, by hand (no
// outside checker is installed). What it looks at, on each page:
//   names      every input, select, textarea, button, link and picture has a name a screen reader can say
//              (read from the browser's own accessibility tree), and no heading is empty
//   structure  one main landmark, a language, one top heading, headings that do not skip a level, a page title
//   contrast   words at 4.5 to 1 (3 to 1 for large words), the edges of fields at 3 to 1, hints in fields at 4.5 to 1,
//              worked out from the colors really on the page. Words over a picture are skipped, and counted.
//   keyboard   Tab reaches every control, never gets stuck, and the one in focus shows a ring that can be seen
//   dialogs    opening one moves focus into it, Tab stays inside, Escape closes it, focus goes back to the button
//   reflow     words doubled in size at 1280 wide, and 320 wide: nothing scrolls sideways, nothing is cut off,
//              nothing overlaps, and the bars that stay in place leave room to read
// Pages with a number or a code in the address are found by following the links on their list page.
// A problem is printed once, with every page it was on: fix it where it is made and it goes from all of them.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);

// ---------- what runs inside the page ----------
function lib() {
  const A = (window.__a11y = {});
  let canvas = null;
  A.parse = (s) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(String(s).trim());
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? parseFloat(x) / 100 : Number(x)));
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    try {
      canvas ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = '#000'; canvas.fillStyle = s; canvas.fillRect(0, 0, 1, 1);
      const d = canvas.getImageData(0, 0, 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
    } catch { return { r: 0, g: 0, b: 0, a: 0 }; }
  };
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  A.ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  A.over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  A.hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  // Words kept for a screen reader only (clipped to a point).
  A.srOnly = (el) => { for (let n = el, i = 0; n && n.nodeType === 1 && i < 4; n = n.parentElement, i += 1) { const r = n.getBoundingClientRect(); if (r.width <= 2 && r.height <= 2) return true; } return false; };
  A.visible = (el) => {
    if (!el.checkVisibility({ checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // The colors a spot can have behind it (more than one only under a gradient), or why it can't be known.
  A.bg = (el) => {
    const layers = [];
    let skip = null;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const image = cs.backgroundImage;
      if (image && image !== 'none') {
        if (/url\(/.test(image)) { skip = 'a picture'; break; }
        const stops = (image.match(/rgba?\([^)]*\)/g) || []).map(A.parse);
        if (stops.length) layers.push({ stops });
      }
      const c = A.parse(cs.backgroundColor);
      if (c.a > 0) { layers.push({ c }); if (c.a >= 1) break; }
    }
    if (skip) return { skip, cands: [] };
    let cands = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (const layer of layers.reverse()) {
      if (layer.c) cands = cands.map((b) => A.over(layer.c, b));
      else cands = layer.stops.flatMap((s) => cands.map((b) => A.over(s, b)));
      const seen = new Set();
      cands = cands.filter((c) => { const k = A.hex(c); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
    }
    return { skip: null, cands };
  };
  A.opacityOf = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
  A.describe = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 4).join('.') : '';
    const label = el.getAttribute('aria-label') ? ` aria-label="${el.getAttribute('aria-label').slice(0, 30)}"` : '';
    const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const type = el.tagName === 'INPUT' ? `[${el.type}]` : '';
    return `<${el.tagName.toLowerCase()}${type}${el.id ? '#' + el.id : ''}${cls ? '.' + cls : ''}${label}>${text ? ` "${text}"` : ''}`;
  };
  A.sig = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 6).join('.') : '';
    return `${el.tagName.toLowerCase()}.${cls}`;
  };

  A.contrast = () => {
    const out = []; let checked = 0; let picture = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const t = walker.currentNode;
      if (!t.nodeValue.trim()) continue;
      const el = t.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest('script,style,noscript,template,option,svg,[hidden]')) continue;
      if (!A.visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 3 || r.height < 3 || A.srOnly(el)) continue;
      if (el.closest(':disabled,[aria-disabled="true"]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.webkitTextFillColor === 'rgba(0, 0, 0, 0)') continue;
      const bg = A.bg(el);
      if (bg.skip) { picture += 1; continue; }
      const fg = A.parse(cs.color);
      const op = A.opacityOf(el);
      const size = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const need = large ? 3 : 4.5;
      let worst = Infinity; let worstBg = null; let worstFg = null;
      for (const b of bg.cands) {
        const f = A.over({ ...fg, a: fg.a * op }, b);
        const ratio = A.ratio(f, b);
        if (ratio < worst) { worst = ratio; worstBg = b; worstFg = f; }
      }
      checked += 1;
      if (worst < need) {
        out.push({ sig: `${A.sig(el)} ${A.hex(worstFg)} on ${A.hex(worstBg)}`, msg: `${worst.toFixed(2)} to 1, needs ${need}: ${A.describe(el)} is ${A.hex(worstFg)} on ${A.hex(worstBg)}` });
      }
    }
    // The hints shown inside empty fields.
    for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
      if (!A.visible(el) || el.disabled || el.type === 'hidden') continue;
      const own = A.bg(el);
      if (own.skip) continue;
      const ph = A.parse(getComputedStyle(el, '::placeholder').color);
      let worst = Infinity; let worstBg = null; let worstFg = null;
      for (const b of own.cands) { const f = A.over(ph, b); const ratio = A.ratio(f, b); if (ratio < worst) { worst = ratio; worstBg = b; worstFg = f; } }
      checked += 1;
      if (worst < 4.5) out.push({ sig: `placeholder ${A.sig(el)} ${A.hex(worstFg)} on ${A.hex(worstBg)}`, msg: `${worst.toFixed(2)} to 1, needs 4.5: the hint inside ${A.describe(el)} is ${A.hex(worstFg)} on ${A.hex(worstBg)}` });
    }
    return { out, checked, picture };
  };

  // The edge of a field (its border, or how its fill differs from what is around it) must stand out at 3 to 1.
  A.edges = () => {
    const out = [];
    const fields = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=submit]):not([type=button]):not([type=color]), select, textarea';
    for (const el of document.querySelectorAll(fields)) {
      if (!A.visible(el) || el.disabled) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      const cs = getComputedStyle(el);
      const outside = A.bg(el.parentElement);
      if (outside.skip) continue;
      const fill = A.parse(cs.backgroundColor);
      let worst = Infinity;
      for (const p of outside.cands) {
        const own = A.over(fill, p);
        let best = A.ratio(own, p);
        for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
          if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none') {
            const line = A.over(A.parse(cs[`border${side}Color`]), own);
            best = Math.max(best, A.ratio(line, p));
          }
        }
        worst = Math.min(worst, best);
      }
      if (worst < 3) out.push({ sig: `${A.sig(el)}`, msg: `the edge of ${A.describe(el)} is ${worst.toFixed(2)} to 1 against what is around it, needs 3` });
    }
    return out;
  };

  // The headings, the landmark, the language and the title.
  A.structure = () => {
    const out = [];
    if (!document.documentElement.getAttribute('lang')) out.push({ sig: 'no lang', msg: 'the page has no language (lang) on <html>' });
    const mains = [...document.querySelectorAll('main, [role=main]')].filter(A.visible);
    if (mains.length !== 1) out.push({ sig: `main x${mains.length}`, msg: `${mains.length} main landmarks (needs one)` });
    const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(A.visible)
      .map((h) => ({ level: h.getAttribute('aria-level') ? Number(h.getAttribute('aria-level')) : (/^H(\d)$/.exec(h.tagName)?.[1] ? Number(h.tagName[1]) : 2), el: h }));
    const tops = heads.filter((h) => h.level === 1);
    if (tops.length === 0) out.push({ sig: 'no h1', msg: `no top heading (h1). The first heading is ${heads[0] ? A.describe(heads[0].el) : 'none at all'}` });
    if (tops.length > 1) out.push({ sig: 'many h1', msg: `${tops.length} top headings (h1): ${tops.slice(0, 3).map((h) => A.describe(h.el)).join(' | ')}` });
    let before = 0;
    for (const h of heads) {
      if (before && h.level > before + 1) out.push({ sig: `skip h${before} to h${h.level}`, msg: `a heading jumps from level ${before} to ${h.level}: ${A.describe(h.el)}` });
      before = h.level;
    }
    if (!document.title.trim()) out.push({ sig: 'no title', msg: 'the page has no title' });
    return { out, title: document.title, h1: tops[0] ? tops[0].el.innerText.trim() : '' };
  };

  // Everything that Tab should reach.
  A.focusables = () => {
    const all = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=true], audio[controls], video[controls]')];
    const radios = new Set();
    return all.filter((el) => {
      if (el.disabled || el.getAttribute('tabindex') === '-1' || el.closest('[inert], [hidden]')) return false;
      if (!A.visible(el)) return false;
      if (el.tagName === 'INPUT' && el.type === 'radio' && el.name) { const k = `${el.form?.id ?? ''}|${el.name}`; const group = all.filter((o) => o.tagName === 'INPUT' && o.type === 'radio' && o.name === el.name && o.form === el.form); const stop = group.find((o) => o.checked) ?? group[0]; if (radios.has(k) || el !== stop) return false; radios.add(k); }
      if (el.tagName === 'DETAILS') return false;
      return true;
    });
  };
  const SNAP = ['outlineStyle', 'outlineWidth', 'outlineColor', 'boxShadow', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'backgroundColor', 'color', 'textDecorationLine', 'opacity', 'transform'];
  const snap = (el) => { const cs = getComputedStyle(el); const o = {}; for (const k of SNAP) o[k] = cs[k]; return o; };
  // Chrome stops at each part of a date or time field (month, day, year, the calendar button), up to 7 in one field, and
  // focus stays on the field meanwhile. Those stops are allowed for; more than that in one field is still a trap.
  A.extraStops = (el) => (el?.tagName === 'INPUT' && ['date', 'time', 'month', 'week', 'datetime-local'].includes(el.type) ? 6 : 0);
  A.startKeys = () => {
    A.order = []; A.snaps = new Map(); A.pending = false; A.stuck = 0; A.maxStuck = 0;
    document.addEventListener('keydown', (e) => { if (e.key === 'Tab') { if (A.pending) A.stuck += 1; A.maxStuck = Math.max(A.maxStuck, A.stuck - A.extraStops(document.activeElement)); A.pending = true; } }, true);
    document.addEventListener('focusin', (e) => {
      A.pending = false; A.stuck = 0;
      if (e.target === document.body || e.target === document.documentElement) return;
      A.order.push(e.target);
      if (!A.snaps.has(e.target)) A.snaps.set(e.target, snap(e.target));
    }, true);
  };
  A.finishKeys = (limit) => {
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const want = A.focusables().slice(0, limit ?? 1e9);
    const got = new Set(A.order);
    const missing = want.filter((el) => !got.has(el)).map((el) => ({ sig: `${A.sig(el)}`, msg: `Tab does not reach ${A.describe(el)}` }));
    const rings = [];
    for (const el of got) {
      if (!el.isConnected || !A.visible(el)) continue;
      const on = A.snaps.get(el); const off = snap(el);
      let ok = false; const cands = []; let changed = false; let weak = false;
      if (on.outlineStyle === 'auto' && off.outlineStyle !== 'auto') ok = true; // the browser's own ring: two tones, seen on any color
      else if (on.outlineStyle !== 'none' && parseFloat(on.outlineWidth) > 0 && A.parse(on.outlineColor).a > 0) cands.push(A.parse(on.outlineColor));
      if (on.boxShadow !== off.boxShadow && on.boxShadow !== 'none') for (const c of on.boxShadow.match(/rgba?\([^)]*\)/g) || []) cands.push(A.parse(c));
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (on[`border${side}Color`] !== off[`border${side}Color`]) cands.push(A.parse(on[`border${side}Color`]));
      if (on.backgroundColor !== off.backgroundColor) cands.push({ ...A.parse(on.backgroundColor), fill: true, before: A.parse(off.backgroundColor) });
      if (on.textDecorationLine !== off.textDecorationLine || on.transform !== off.transform) changed = true;
      if (changed) ok = true;
      const outside = A.bg(el.parentElement);
      for (const c of cands) {
        if (ok) break;
        if (outside.skip || !outside.cands.length) { ok = true; break; }
        const worst = Math.min(...outside.cands.map((p) => A.ratio(A.over(c, c.fill ? A.over(c.before, p) : p), c.fill ? A.over(c.before, p) : p)));
        if (worst >= 3) ok = true; else weak = true;
      }
      if (!ok) rings.push({ sig: `${weak ? 'faint' : 'none'} ${A.sig(el)}`, weak, msg: `${weak ? 'the focus ring is too faint (under 3 to 1) on' : 'nothing shows when Tab lands on'} ${A.describe(el)}` });
    }
    return { missing, rings, stuck: A.maxStuck, reached: got.size, wanted: A.focusables().length };
  };

  // Words doubled in size, or a narrow screen: nothing sideways, cut off, overlapping or hidden under a bar that stays put.
  A.reflow = () => {
    const out = [];
    const w = window.innerWidth;
    if (document.documentElement.scrollWidth > w + 1) {
      const wide = [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.right > w + 1 && r.width > 0 && A.visible(el); })
        .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right).slice(0, 2);
      out.push({ sig: `sideways ${wide.map(A.sig).join(' ')}`, msg: `scrolls sideways (${document.documentElement.scrollWidth}px in ${w}px): ${wide.map(A.describe).join(' | ')}` });
    }
    // Cut off.
    for (const el of document.querySelectorAll('body *')) {
      if (!A.visible(el) || A.srOnly(el)) continue;
      const cs = getComputedStyle(el);
      const clipX = (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 1;
      const clipY = (cs.overflowY === 'hidden' || cs.overflowY === 'clip') && el.scrollHeight > el.clientHeight + 1;
      if (!clipX && !clipY) continue;
      const text = (el.innerText || '').trim();
      if (!text) continue;
      if (el.closest('[aria-hidden="true"], svg')) continue;
      const dots = cs.textOverflow === 'ellipsis' && clipX;
      if (dots && (el.title || el.querySelector('[title]'))) continue;
      out.push({ sig: `cut ${dots ? 'dots' : ''} ${A.sig(el)}`, msg: `${dots ? 'words end in dots, so some are hidden' : 'words are cut off'} in ${A.describe(el)}` });
    }
    // Overlapping words.
    const fixedUp = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return n; } return null; };
    const lines = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode;
      if (!t.nodeValue.trim()) continue;
      const el = t.parentElement;
      if (!el || el.closest('script,style,noscript,template,option,svg,[hidden]') || !A.visible(el) || A.srOnly(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      const range = document.createRange(); range.selectNodeContents(t);
      const layer = fixedUp(el);
      // Only the part of the words a person can see: what a clipped box (a row with dots at its end) hides does not count.
      const clip = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const o = getComputedStyle(n);
        if (o.overflowX !== 'visible') { const b = n.getBoundingClientRect(); clip.left = Math.max(clip.left, b.left); clip.right = Math.min(clip.right, b.right); }
        if (o.overflowY !== 'visible') { const b = n.getBoundingClientRect(); clip.top = Math.max(clip.top, b.top); clip.bottom = Math.min(clip.bottom, b.bottom); }
      }
      for (const raw of range.getClientRects()) {
        const r = { left: Math.max(raw.left, clip.left), right: Math.min(raw.right, clip.right), top: Math.max(raw.top, clip.top), bottom: Math.min(raw.bottom, clip.bottom) };
        r.width = r.right - r.left; r.height = r.bottom - r.top;
        if (r.width > 4 && r.height > 4) lines.push({ r, el, layer });
      }
    }
    lines.sort((a, b) => a.r.top - b.r.top);
    const hit = new Set();
    for (let i = 0; i < lines.length; i += 1) {
      for (let j = i + 1; j < lines.length && lines[j].r.top < lines[i].r.bottom; j += 1) {
        const a = lines[i]; const b = lines[j];
        if (a.el === b.el || a.layer !== b.layer) continue;
        const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ix <= 0 || iy <= 0) continue;
        if (ix * iy < 0.3 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) continue;
        const key = A.sig(a.el) + ' / ' + A.sig(b.el);
        if (hit.has(key)) continue;
        hit.add(key);
        out.push({ sig: `overlap ${key}`, msg: `words overlap: ${A.describe(a.el)} and ${A.describe(b.el)}` });
      }
    }
    // Bars that stay in place must leave most of the screen to read in.
    let bars = 0; const names = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      if (r.width < w * 0.5 || r.height < 1 || r.height > window.innerHeight * 0.9) continue;
      if (el.closest('[role=dialog]')) continue;
      if (r.top <= 1 || r.bottom >= window.innerHeight - 1) { bars += r.height; names.push(A.describe(el)); }
    }
    if (bars > window.innerHeight * 0.5) out.push({ sig: `bars ${names.map((n) => n.slice(0, 20)).join('')}`, msg: `bars that stay in place take ${Math.round((bars / window.innerHeight) * 100)}% of the screen height: ${names.join(' | ')}` });
    return out;
  };
}

// ---------- the pages ----------
const STATIC = ['/', '/recipes', '/week', '/groceries', '/pantry', '/prices', '/things', '/things/kinds', '/things/places', '/things/places/stickers', '/things/activities',
  '/routines', '/garden', '/day-counts', '/measures', '/jottings', '/medicines', '/care', '/checkups', '/check-in', '/incident-log', '/incident-log/print', '/things/upkeep', '/things/upkeep/chart',
  '/things/stickers', '/things/report', '/things/guns/print', '/things/packing', '/manual', '/privacy-check', '/what-this-app-sends', '/manual/services', '/manual/meters', '/things/wishlist', '/things/licenses',
  '/things/renting', '/things/renting/print', '/things/pets', '/projects', '/calendar', '/mail', '/plans', '/plans/holidays', '/plans/trips', '/media', '/media/books', '/media/ebooks',
  '/media/audiobooks', '/media/print', '/media/out', '/media/out/stack', '/media/out/before', '/media/lists', '/media/connections', '/tags', '/money', '/money/year', '/money/goals', '/money/income', '/money/splits', '/connect',
  '/do/add-to-groceries?item=eggs', '/settings', '/settings/home', '/settings/reminders', '/settings/calendars', '/settings/connections', '/settings/ai', '/settings/tools', '/settings/account', '/settings/data'];
// A page with a number in its address: [the list page to find one on, the pattern of the link, what is added after it].
const FOUND = [
  ['/recipes', /^\/recipes\/\d+$/], ['/things/places', /^\/things\/places\/\d+$/], ['/things/places', /^\/things\/places\/\d+$/, '/fill'], ['/things/places', /^\/things\/places\/\d+$/, '/walk'],
  ['/garden', /^\/garden\/\d+$/], ['/care', /^\/care\/\d+$/], ['/care', /^\/care\/\d+$/, '/sheet'], ['/things/upkeep', /^\/things\/upkeep\/\d+$/], ['/things/pets', /^\/things\/pets\/\d+$/],
  ['/things', /^\/things\/\d+$/], ['/projects', /^\/projects\/\d+$/], ['/plans', /^\/plans\/\d+$/], ['/plans/holidays', /^\/plans\/holidays\/\d+$/], ['/plans/trips', /^\/plans\/trips\/\d+$/],
  ['/media', /^\/media\/\d+$/], ['/media/lists', /^\/media\/lists\/\d+$/], ['/tags', /^\/tags\/\d+$/],
];
// Dialogs: the page, the button that opens one.
const OPENERS = [['/', /^Customize$/], ['/', /^Search everything/], ['/groceries', /^Share the list$/], ['/recipes', /^\+ New/], ['/projects', /^\+ New/], ['/care', /^\+ ?(Add|New)|^Add /], ['/calendar', /^\+|^Add /]];

const found = []; // { kind, sig, msg, where, mode }
const notes = [];
const counts = { pages: 0, words: 0, picture: 0, tabs: 0 };
const add = (kind, where, mode, list) => { for (const f of list) found.push({ kind, where, mode, sig: f.sig, msg: f.msg }); };

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.addInitScript(lib);
await context.addInitScript(() => {
  // Nothing moves on its own, so a ring or a color is read as it will end up.
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}';
  document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
});

const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };
const load = async (page, path) => { await page.goto(base + path); await settle(page); };

async function accessibleNames(page, cdp) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const need = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'listbox', 'img', 'image', 'heading', 'dialog']);
  const bad = nodes.filter((n) => !n.ignored && need.has(n.role?.value) && !(n.name?.value ?? '').trim() && n.backendDOMNodeId);
  const out = [];
  for (const n of bad.slice(0, 40)) {
    try {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: n.backendDOMNodeId });
      const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(){ const A = window.__a11y; return { d: A.describe(this), s: A.sig(this), h: this.outerHTML.slice(0, 110) }; }', returnByValue: true });
      const kind = n.role.value === 'img' || n.role.value === 'image' ? 'a picture with no alt text' : n.role.value === 'heading' ? 'an empty heading' : `a ${n.role.value} with no name`;
      out.push({ sig: `${kind}: ${result.value.s}`, msg: `${kind}: ${result.value.d}  ${result.value.h.replace(/\s+/g, ' ')}` });
    } catch { out.push({ sig: `a ${n.role.value} with no name`, msg: `a ${n.role.value} with no name` }); }
  }
  return out;
}

async function keyboard(page, label, mode, cap) {
  const want = await page.evaluate(() => window.__a11y.focusables().length);
  await page.evaluate(() => { window.scrollTo(0, 0); if (document.activeElement) document.activeElement.blur(); window.__a11y.startKeys(); });
  const extra = await page.evaluate(() => window.__a11y.focusables().reduce((n, el) => n + window.__a11y.extraStops(el), 0));
  const presses = Math.min(want + extra + 6, cap ?? 900);
  for (let i = 0; i < presses; i += 1) await page.keyboard.press('Tab');
  counts.tabs += presses;
  const r = await page.evaluate((limit) => window.__a11y.finishKeys(limit), cap ? presses - 6 : undefined);
  if (!cap) add('keys-reach', label, mode, r.missing);
  if (r.stuck >= 3) add('keys-trap', label, mode, [{ sig: 'stuck', msg: `Tab gets stuck: ${r.stuck} presses in a row did not move focus` }]);
  add('keys-ring', label, mode, r.rings);
}

async function reflow(page, label) {
  // Words at 200% on a wide screen.
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.waitForTimeout(250);
  add('reflow-200', label, 'light', await page.evaluate(() => window.__a11y.reflow()));
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  // 400% of a wide screen is a 320 wide one.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.waitForTimeout(250);
  add('reflow-320', label, 'light', await page.evaluate(() => window.__a11y.reflow()));
  await page.setViewportSize({ width: 1280, height: 900 });
}

async function auditPage(page, cdp, path, label, { signedOut = false } = {}) {
  for (const mode of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
    await load(page, path);
    const now = new URL(page.url());
    if (mode === 'light') {
      if (!signedOut && now.pathname + now.search !== path && !path.startsWith('/do/')) { notes.push(`note ${label} went on to ${now.pathname}`); }
      add('names', label, mode, await accessibleNames(page, cdp));
      const s = await page.evaluate(() => window.__a11y.structure());
      add('structure', label, mode, s.out);
      titles.push({ label, title: s.title, h1: s.h1 });
    }
    const c = await page.evaluate(() => window.__a11y.contrast());
    counts.words += c.checked; counts.picture += c.picture;
    add('contrast', label, mode, c.out);
    add('edges', label, mode, await page.evaluate(() => window.__a11y.edges()));
    await keyboard(page, label, mode, mode === 'dark' ? 40 : undefined);
    if (mode === 'light') await reflow(page, label);
  }
  counts.pages += 1;
}
const titles = [];

// ---------- the sign-in page, then in ----------
const first = await context.newPage();
const firstCdp = await context.newCDPSession(first);
await firstCdp.send('DOM.enable');
await auditPage(first, firstCdp, '/', 'the sign-in page', { signedOut: true });
await first.goto(base + '/'); await settle(first);
await first.getByRole('button', { name: 'Try the demo' }).click();
await first.waitForSelector('main', { timeout: 15000 }); await settle(first);
const dialog = first.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) { await first.keyboard.press('Escape'); await first.waitForTimeout(300); }

// Somebody to care for, so the care pages have something on them.
await first.evaluate(async () => {
  const send = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
  const mom = await send('/api/care', { name: 'Mom', relation: 'my mother', emergency: 'Call 911, then Dr. Ames', note: 'Likes the window seat' });
  if (!mom?.id) return;
  const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await send(`/api/care/${mom.id}/visits`, { kind: 'appointment', title: 'Heart clinic', day: day(3), time: '09:30', place: 'Oak Clinic', driver: 'Hank' });
  await send(`/api/care/${mom.id}/visits`, { kind: 'ride', title: 'Ride to the pharmacy', day: day(5) });
  await send(`/api/care/${mom.id}/contacts`, { name: 'Dr. Ames', role: 'Heart doctor', phone: '555 0100' });
  await send(`/api/care/${mom.id}/papers`, { name: 'Power of attorney', where_kept: 'Gray folder in the desk' });
  await send(`/api/care/${mom.id}/notes`, { words: 'Ate well, a good day', day: day(0) });
});

// Find the pages that have a number in their address.
const pages = STATIC.map((p) => [p, p]);
for (const [list, pattern, after = ''] of FOUND) {
  await first.goto(base + list); await settle(first);
  const links = await first.evaluate(() => [...document.querySelectorAll('main a[href]')].map((a) => a.getAttribute('href')));
  const hit = links.find((h) => pattern.test(h));
  if (hit) pages.push([hit + after, `${list}/…${after} (${hit}${after})`]);
  else notes.push(`note no sample for ${list}${after ? ' ' + after : ''} (none to follow from the list), so that page was not checked`);
}

// ---------- every page, three at a time ----------
const queue = [...pages];
const worker = async () => {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  while (queue.length) {
    const [path, label] = queue.shift();
    try { await auditPage(page, cdp, path, label); } catch (e) { found.push({ kind: 'crashed', where: label, mode: 'light', sig: 'crash', msg: `the check stopped: ${String(e.message).split('\n')[0].slice(0, 160)}` }); }
  }
  await page.close();
};
await Promise.all([worker(), worker(), worker()]);

// ---------- dialogs ----------
const dpage = await context.newPage();
for (const [path, name] of OPENERS) {
  const label = `${path} dialog "${name.source.replace(/[\^$\\]/g, '').slice(0, 24)}"`;
  await dpage.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await load(dpage, path);
  if (path === '/groceries') { const more = dpage.getByRole('button', { name: 'More', exact: true }); if ((await more.count()) && (await more.first().getAttribute('aria-expanded')) === 'false') await more.first().click(); }
  const opener = dpage.getByRole('button', { name }).first();
  if (!(await opener.count())) { notes.push(`note ${label}: no such button on the page, so no dialog was tried`); continue; }
  await opener.focus();
  await opener.press('Enter');
  await dpage.waitForTimeout(500);
  const open = dpage.locator('[role=dialog]').first();
  if (!(await open.count())) { notes.push(`note ${label}: nothing opened`); continue; }
  const inside = () => dpage.evaluate(() => { const d = document.querySelector('[role=dialog]'); return Boolean(d && d.contains(document.activeElement)); });
  const problems = [];
  if (!(await inside())) problems.push({ sig: 'focus stays outside ' + label, msg: `${label}: focus does not move into the dialog when it opens` });
  let left = false;
  for (let i = 0; i < 25 && !left; i += 1) { await dpage.keyboard.press('Tab'); if (!(await inside())) left = true; }
  if (left) problems.push({ sig: 'focus leaves ' + label, msg: `${label}: Tab walks out of the open dialog, behind it` });
  await dpage.keyboard.press('Escape');
  await dpage.waitForTimeout(400);
  if (await dpage.locator('[role=dialog]').count()) problems.push({ sig: 'escape ' + label, msg: `${label}: Escape does not close it` });
  else {
    const back = await opener.evaluate((el) => document.activeElement === el);
    if (!back) problems.push({ sig: 'focus not given back ' + label, msg: `${label}: focus does not go back to the button that opened it` });
  }
  add('dialogs', label, 'light', problems);
  counts.pages += 0;
}

// ---------- pictures at phone size, before and after a fix (A11Y_SHOTS=before or after) ----------
if (process.env.A11Y_SHOTS) {
  const tag = process.env.A11Y_SHOTS;
  await dpage.setViewportSize({ width: 375, height: 812 });
  const care = pages.find(([p]) => p.startsWith('/care/') && !p.endsWith('/sheet') && p !== '/care')?.[0];
  const project = pages.find(([p]) => /^[/]projects[/][0-9]+$/.test(p))?.[0];
  for (const [path, name] of [['/', 'home'], ['/recipes', 'recipes'], ['/groceries', 'groceries'], ['/things', 'things'], ['/calendar', 'calendar'], ['/settings/home', 'settings'], [care, 'care'], [project, 'project']]) {
    if (!path) continue;
    for (const mode of ['light', 'dark']) {
      await dpage.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
      await load(dpage, path);
      await dpage.screenshot({ path: `${shots}/accessibility-${name}${mode === 'dark' ? '-dark' : ''}-${tag}-375.png`, fullPage: false });
    }
  }
  await dpage.emulateMedia({ colorScheme: 'light' });
  await first.setViewportSize({ width: 375, height: 812 });
  await first.context().clearCookies();
  await first.goto(base + '/'); await settle(first);
  await first.screenshot({ path: `${shots}/accessibility-signin-${tag}-375.png` });
}

// ---------- the note a phone app shows when the free trial of a part has ended ----------
const device = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await device.addInitScript(lib);
await device.addInitScript(() => { window.lifeisApp = { place: { kind: 'device' } }; });
const dv = await device.newPage();
await dv.route('**/api/access', (route) => route.fulfill({ json: { state: 'ended', trial_days: 14, days_left: 0, price: '$14.99' } }));
await dv.goto(base + '/'); await settle(dv);
await dv.getByRole('button', { name: 'Try the demo' }).click().catch(() => {});
await dv.waitForSelector('main', { timeout: 15000 }).catch(() => {});
await dv.goto(base + '/projects'); await settle(dv);
if (await dv.locator('[data-access="ended"]').count()) {
  const dcdp = await device.newCDPSession(dv);
  await dcdp.send('DOM.enable');
  for (const mode of ['light', 'dark']) {
    await dv.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
    await dv.goto(base + '/projects'); await settle(dv);
    const c = await dv.evaluate(() => {
      const note = document.querySelector('[data-access]');
      const all = window.__a11y.contrast();
      const mine = [...note.querySelectorAll('*'), note].map((e) => window.__a11y.describe(e));
      return all.out.filter((f) => mine.some((m) => f.msg.includes(m.slice(0, 40))));
    });
    add('contrast', 'the trial-ended note', mode, c);
    if (mode === 'light') add('names', 'the trial-ended note', mode, await accessibleNames(dv, dcdp));
  }
  counts.pages += 1;
} else notes.push('note the trial-ended note did not show with the phone app faked, so it was not checked');
await device.close();
await browser.close();

// ---------- the page titles: each page should say which it is ----------
const sameTitle = new Map();
for (const t of titles) { const k = t.title.trim(); sameTitle.set(k, [...(sameTitle.get(k) ?? []), t.label]); }
for (const [title, labels] of sameTitle) {
  if (labels.length > 3) for (const w of labels) found.push({ kind: 'structure', where: w, mode: 'light', sig: `same title "${title}"`, msg: `${labels.length} pages share the title "${title}", so the tab and a screen reader cannot say which page this is` });
}

// ---------- what was found ----------
const KINDS = [
  ['names', 'every control and picture has a name a screen reader can say'],
  ['structure', 'a main landmark, a language, one top heading, no skipped levels, a page title that says which page'],
  ['contrast', 'words are at least 4.5 to 1 (3 to 1 when large), in light and dark'],
  ['edges', 'the edges of fields are at least 3 to 1, in light and dark'],
  ['keys-reach', 'Tab reaches every control'],
  ['keys-trap', 'Tab never gets stuck'],
  ['keys-ring', 'the control in focus shows a ring that can be seen'],
  ['dialogs', 'a dialog takes focus, keeps it, closes on Escape and gives focus back'],
  ['reflow-200', 'words doubled in size: no sideways scroll, cut-off words, overlaps or bars in the way'],
  ['reflow-320', 'at 320 wide: no sideways scroll, cut-off words, overlaps or bars in the way'],
  ['crashed', 'every page could be checked'],
];
for (const [kind, what] of KINDS) {
  const these = found.filter((f) => f.kind === kind);
  if (!these.length) { console.log(`PASS ${what}`); continue; }
  const groups = new Map();
  for (const f of these) { const g = groups.get(f.sig) ?? { msg: f.msg, where: new Set(), dark: new Set(), light: new Set() }; g.where.add(f.where); (f.mode === 'dark' ? g.dark : g.light).add(f.where); groups.set(f.sig, g); }
  console.log(`---- NOT YET: ${what}: ${these.length} found, ${groups.size} different`);
  const shown = [...groups.values()].slice(0, Number(process.env.A11Y_SHOW ?? 40));
  for (const g of shown) { const w = [...g.where]; const only = g.light.size === 0 ? ', dark only' : g.dark.size ? ', light and dark' : ', light only'; console.log(`FAIL ${kind}: ${g.msg} (${w.length} ${w.length === 1 ? 'page' : 'pages'}${only}: ${w.slice(0, 4).join('; ')}${w.length > 4 ? '; …' : ''})`); }
  if (groups.size > shown.length) console.log(`FAIL ${kind}: and ${groups.size - shown.length} more kinds (set A11Y_SHOW=999 to see all)`);
}
console.log(`note ${counts.pages} pages checked (${counts.words} pieces of text, ${counts.picture} over a picture and skipped, ${counts.tabs} Tab presses), each in light and dark`);
for (const n of notes) console.log(n);

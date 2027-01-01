// What makes a printed sticker look like a piece of its theme: the theme's own fonts, and the one touch each theme has in
// the app (frontend/src/themeTouches.css), drawn here as flat shapes in the PDF. Nothing here is new art: the hearts are
// the owner's own outlined heart (stickerHeart.ts) or the pixel heart the Terminal and Dream island themes already use,
// and the rest is lines, rings, stripes and squares in the theme's own colors. The classic look has none of this.
import { clip, degrees, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { HEART_INNER, HEART_OUTER } from './stickerHeart.ts';
import type { StickerLook } from '../../core/src/stickerThemes.ts';

export const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
/** A color mixed toward another (0 is `a`, 1 is `b`), as a hex string. */
export const mix = (a: string, b: string, t: number) => {
  const n = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map((i) => Math.round(n(a, i) * (1 - t) + n(b, i) * t).toString(16).padStart(2, '0')).join('');
};

/** The fonts of a theme: the files in ./fonts, and how big its letters run next to the others. */
export type ThemeFonts = { head: string; body: string; headScale: number; script?: string; fallback?: string };
export const THEME_FONTS: Record<string, ThemeFonts> = {
  classic: { head: 'Fraunces-SoftBold.ttf', body: 'Nunito-Bold.ttf', headScale: 1 },
  plain: { head: 'Inter-800.ttf', body: 'Inter-500.ttf', headScale: 1 },
  cyber: { head: 'SpaceMono-700.ttf', body: 'SpaceGrotesk-500.ttf', headScale: 0.86 },
  // Schoolroom's headings are the owner's own printing. It has no accented letters, so Lexend fills those in.
  school: { head: 'MyPrint-Bold.ttf', body: 'Atkinson-400.ttf', headScale: 1.18, fallback: 'Lexend-800.ttf' },
  term: { head: 'VT323.ttf', body: 'PlexMono-500.ttf', headScale: 1.4 },
  cute: { head: 'Fredoka-700.ttf', body: 'Nunito-Bold.ttf', headScale: 1 },
  cape: { head: 'Righteous.ttf', body: 'Nunito-Bold.ttf', headScale: 1 },
  ship: { head: 'Orbitron-700.ttf', body: 'SpaceGrotesk-500.ttf', headScale: 0.82 },
  motel: { head: 'Bodoni-700.ttf', body: 'Jost-500.ttf', headScale: 1, script: 'GreatVibes.ttf' },
  frog: { head: 'Grandstander-800.ttf', body: 'Nunito-Bold.ttf', headScale: 1 },
  island: { head: 'Pixelify-600.ttf', body: 'Figtree-500.ttf', headScale: 1 },
};
export const fontsOf = (id?: string | null): ThemeFonts => THEME_FONTS[id ?? 'classic'] ?? THEME_FONTS.classic!;

// ---- small drawing helpers (points; y goes up) ----
const clipTo = (page: PDFPage, x: number, y: number, w: number, h: number) => page.pushOperators(pushGraphicsState(), rectangle(x, y, w, h), clip(), endPath());
const unclip = (page: PDFPage) => page.pushOperators(popGraphicsState());
/** A rounded rectangle as a path that starts at its top left (what drawSvgPath wants). */
const rounded = (w: number, h: number, r: number) => {
  r = Math.min(r, w / 2, h / 2);
  return `M${r} 0 H${w - r} Q${w} 0 ${w} ${r} V${h - r} Q${w} ${h} ${w - r} ${h} H${r} Q0 ${h} 0 ${h - r} V${r} Q0 0 ${r} 0 Z`;
};
export function roundRect(page: PDFPage, x: number, y: number, w: number, h: number, r: number, o: { color?: string; border?: string; width?: number; opacity?: number; borderOpacity?: number }) {
  page.drawSvgPath(rounded(w, h, r), { x, y: y + h, ...(o.color ? { color: hex(o.color), opacity: o.opacity ?? 1 } : {}), ...(o.border ? { borderColor: hex(o.border), borderWidth: o.width ?? 1, borderOpacity: o.borderOpacity ?? 1 } : {}) });
}
/** A soft light: rings that fade toward the edge, one on top of the next. */
function glow(page: PDFPage, cx: number, cy: number, rx: number, ry: number, color: string, strength: number, steps = 9) {
  for (let i = 0; i < steps; i++) {
    const t = 1 - i / steps;
    page.drawEllipse({ x: cx, y: cy, xScale: rx * t, yScale: ry * t, color: hex(color), opacity: strength / steps });
  }
}
/** The owner's heart as an outline, `w` wide, centered at cx,cy, in `color`, with `inside` showing through its middle. */
export function outlineHeart(page: PDFPage, cx: number, cy: number, w: number, color: string, inside: string, turn = 0) {
  page.drawSvgPath(HEART_OUTER, { x: cx, y: cy, scale: w, color: hex(color), rotate: degrees(turn) });
  page.drawSvgPath(HEART_INNER, { x: cx, y: cy, scale: w, color: hex(inside), rotate: degrees(turn) });
}
/** The pixel heart the Terminal and Dream island themes use (7 by 6 squares), its lower left at x,y, each square `u` wide. */
export function pixelHeart(page: PDFPage, x: number, y: number, u: number, color: string) {
  const sq: [number, number, number, number][] = [[1, 0, 2, 1], [4, 0, 2, 1], [0, 1, 1, 2], [3, 1, 1, 1], [6, 1, 1, 2], [1, 3, 1, 1], [5, 3, 1, 1], [2, 4, 1, 1], [4, 4, 1, 1], [3, 5, 1, 1]];
  for (const [cx, cy, w, h] of sq) page.drawRectangle({ x: x + cx * u, y: y + (5 - cy - (h - 1)) * u, width: w * u + 0.05, height: h * u + 0.05, color: hex(color) });
}

/** Where things go on one sticker. `k` is a scale: 1 on the large size, a half on the small and the 1 x 1 in ones. */
export type Frame = { x: number; y: number; w: number; h: number; k: number; bar: { y: number; h: number }; card: { x: number; y: number; w: number; h: number; r: number }; tiny: boolean; tall: boolean };
export type Measure = (s: string, size: number) => number;
export type Brand = { text: string; x: number; y: number; size: number; font: PDFFont; color: string };

/** One theme's touches. Each piece draws in order: the page behind, the bar, the card, then (after the words) the last touches. */
export type Touches = {
  /** Corner of the card, in points at scale 1. */
  corner: number;
  /** The space between the bar and the card, as a strip of the page. */
  gap?: number;
  page?: (p: PDFPage, f: Frame, l: StickerLook) => void;
  bar?: (p: PDFPage, f: Frame, l: StickerLook) => void;
  card?: (p: PDFPage, f: Frame, l: StickerLook) => void;
  /** After "Life Is" in the bar: its heart. `x` is where the word ended. */
  heart?: (p: PDFPage, f: Frame, l: StickerLook, x: number, size: number) => void;
  /** Drawn on top of everything but the code. */
  over?: (p: PDFPage, f: Frame, l: StickerLook) => void;
  /** After the last line of the name: where it ended and how big its letters were. */
  afterName?: (p: PDFPage, f: Frame, l: StickerLook, x: number, y: number, size: number) => void;
  /** A script for the name (large sizes only). */
  scriptName?: boolean;
};

const barHeart = (p: PDFPage, f: Frame, l: StickerLook, x: number, size: number, color = l.text, turn = 0) =>
  outlineHeart(p, x + size * 0.55, f.bar.y + f.bar.h / 2 + size * 0.02, size * 0.95, color, l.bg, turn);

export const TOUCHES: Record<string, Touches> = {
  classic: { corner: 0 },
  // Plain: a soft light at the top of the page.
  plain: {
    corner: 6 * 1,
    page: (p, f, l) => { clipTo(p, f.x, f.y, f.w, f.h); glow(p, f.x + f.w * 0.05, f.y + f.h * 0.9, f.w * 0.85, f.h * 0.6, '#ffc98a', 0.38); glow(p, f.x + f.w, f.y, f.w * 0.7, f.h * 0.4, '#f7b7a3', 0.22); unclip(p); },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size),
  },
  // Cyberpunk: neon edge round the box, letters falling behind the bar, a glow on the bar's words.
  cyber: {
    corner: 3,
    card: (p, f, l) => {
      const c = f.card;
      // The glow: wide faint lines outside the edge, then the edge in three of the theme's colors, side by side.
      for (const [d, a] of [[4.5, 0.05], [3.2, 0.08], [2, 0.12]] as const) roundRect(p, c.x - d * f.k, c.y - d * f.k, c.w + 2 * d * f.k, c.h + 2 * d * f.k, c.r + d * f.k, { border: l.glow, width: 1.2 * f.k, borderOpacity: a });
      const w = 1.6 * f.k;
      roundRect(p, c.x, c.y, c.w, c.h, c.r, { border: l.glow, width: w });
      // Top and right in violet-blue, bottom in magenta: drawn as short runs over the violet edge.
      p.drawLine({ start: { x: c.x + c.w, y: c.y }, end: { x: c.x + c.w, y: c.y + c.h - c.r }, thickness: w, color: hex(l.link) });
      p.drawLine({ start: { x: c.x + c.r, y: c.y }, end: { x: c.x + c.w - c.r, y: c.y }, thickness: w, color: hex(l.title) });
      p.drawLine({ start: { x: c.x, y: c.y + c.r }, end: { x: c.x, y: c.y + c.h * 0.5 }, thickness: w, color: hex(l.title) });
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size, l.accent),
  },
  // Schoolroom: ruled paper with a red margin line, a darker edge under the bar, a teacher's heart.
  school: {
    corner: 5,
    bar: (p, f, l) => p.drawRectangle({ x: f.x, y: f.bar.y, width: f.w, height: 2.4 * f.k, color: hex(mix(l.bg, '#000000', 0.25)) }),
    card: (p, f, l) => {
      const c = f.card;
      clipTo(p, c.x, c.y, c.w, c.h);
      const gap = 13 * f.k;
      for (let yy = c.y + c.h - gap * 1.35; yy > c.y; yy -= gap) p.drawLine({ start: { x: c.x, y: yy }, end: { x: c.x + c.w, y: yy }, thickness: 0.5 * Math.max(f.k, 0.7), color: hex(l.line), opacity: 0.55 });
      p.drawLine({ start: { x: c.x + 7 * f.k, y: c.y }, end: { x: c.x + 7 * f.k, y: c.y + c.h }, thickness: 0.7 * Math.max(f.k, 0.7), color: hex('#d81e2c'), opacity: 0.55 });
      unclip(p);
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size, l.accent, 12),
  },
  // Terminal: screen lines over everything, a cursor block after the name, a pixel heart.
  term: {
    corner: 0,
    over: (p, f) => {
      clipTo(p, f.x, f.y, f.w, f.h);
      const step = 3 * Math.max(f.k, 0.7);
      for (let yy = f.y; yy < f.y + f.h; yy += step) p.drawRectangle({ x: f.x, y: yy, width: f.w, height: step / 2, color: rgb(0, 0, 0), opacity: 0.07 });
      unclip(p);
    },
    heart: (p, f, l, x, size) => pixelHeart(p, x + size * 0.15, f.bar.y + f.bar.h / 2 - size * 0.38, size * 0.13, l.text),
    afterName: (p, f, l, x, y, size) => p.drawRectangle({ x: x + size * 0.12, y: y - size * 0.02, width: size * 0.42, height: size * 0.72, color: hex(l.title) }),
  },
  // Cutesy: puffy, round boxes with a shine on top and a soft shade under.
  cute: {
    corner: 14,
    card: (p, f, l) => {
      const c = f.card;
      const k = f.k;
      for (const [d, a] of [[1.2, 0.05], [2.4, 0.05], [3.6, 0.04]] as const) roundRect(p, c.x + d * k, c.y + d * k, c.w - 2 * d * k, c.h - 2 * d * k, Math.max(c.r - d * k, 1), { border: l.glow, width: 2.4 * k, borderOpacity: a });
      // The shine: a thin white curve just inside the top edge.
      p.drawSvgPath(`M${c.r} 0 H${c.w - c.r}`, { x: c.x, y: c.y + c.h - 2.6 * k, borderColor: rgb(1, 1, 1), borderWidth: 2 * k, borderOpacity: 0.95 });
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size, l.accent),
  },
  // Cape Fine: the sky fades toward sunset down the page.
  cape: {
    corner: 10,
    page: (p, f, l) => {
      const n = 14;
      for (let i = 0; i < n; i++) p.drawRectangle({ x: f.x, y: f.y + f.h - ((i + 1) / n) * f.h, width: f.w, height: f.h / n + 0.4, color: hex(mix('#dcebf6', '#fdf0d4', Math.max(0, (i / (n - 1) - 0.35) / 0.65))) });
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size),
  },
  // Rust bucket: a riveted panel (one rivet is a heart), warning tape under the bar, a red lamp.
  ship: {
    corner: 3,
    gap: 3.4,
    bar: (p, f, l) => {
      // Warning tape along the bar's lower edge.
      const th = 3.2 * f.k;
      clipTo(p, f.x, f.bar.y - th, f.w, th);
      p.drawRectangle({ x: f.x, y: f.bar.y - th, width: f.w, height: th, color: hex('#f2b632') });
      for (let xx = f.x - th; xx < f.x + f.w + th; xx += th * 2.4) p.drawSvgPath(`M0 0 L${th * 1.2} 0 L${th * 2.2} ${th} L${th} ${th} Z`, { x: xx, y: f.bar.y, color: hex('#1a1614') });
      unclip(p);
      // The red lamp at the bar's end, with its light.
      const cx = f.x + f.w - 8 * f.k, cy = f.bar.y + f.bar.h / 2;
      glow(p, cx, cy, 13 * f.k, 13 * f.k, '#ff3c1e', 0.5);
      p.drawCircle({ x: cx, y: cy, size: 3 * f.k, color: hex('#ff3c1e') });
      p.drawCircle({ x: cx - 0.8 * f.k, y: cy + 0.9 * f.k, size: 0.9 * f.k, color: hex('#ffd2c4') });
    },
    card: (p, f, l) => {
      const c = f.card, rv = mix(l.line, '#000000', 0.25), o = 5 * f.k, r = 1.9 * f.k;
      roundRect(p, c.x, c.y, c.w, c.h, c.r, { border: l.line, width: 0.9 * f.k });
      for (const [rx, ry] of [[c.x + o, c.y + o], [c.x + c.w - o, c.y + o], [c.x + o, c.y + c.h - o]] as const) {
        p.drawCircle({ x: rx, y: ry, size: r, color: hex(rv) });
        p.drawCircle({ x: rx - 0.4 * f.k, y: ry + 0.45 * f.k, size: r * 0.4, color: hex(mix(rv, '#ffffff', 0.5)) });
      }
      // The fourth rivet is a heart.
      outlineHeart(p, c.x + c.w - o, c.y + c.h - o, r * 3.2, rv, l.tile);
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size, l.accent),
  },
  // Motel dusk: velvet folds in the bar, the lamp's light on the box, a script name on the big sizes.
  motel: {
    corner: 9,
    page: (p, f) => {
      const n = 10;
      for (let i = 0; i < n; i++) p.drawRectangle({ x: f.x, y: f.y + f.h - ((i + 1) / n) * f.h, width: f.w, height: f.h / n + 0.4, color: hex(mix('#fbf1dc', '#fde2b4', Math.max(0, (i / (n - 1) - 0.3) / 0.7))) });
    },
    bar: (p, f, l) => {
      clipTo(p, f.x, f.bar.y, f.w, f.bar.h);
      const per = 28 * f.k;
      for (let xx = f.x; xx < f.x + f.w; xx += per) {
        for (const [o, w, a] of [[0, 3 * f.k, 0.42], [3 * f.k, 3 * f.k, 0.24], [6 * f.k, 3 * f.k, 0.1]] as const) p.drawRectangle({ x: xx + o, y: f.bar.y, width: w, height: f.bar.h, color: rgb(0, 0, 0), opacity: a });
        p.drawRectangle({ x: xx + 12 * f.k, y: f.bar.y, width: 6 * f.k, height: f.bar.h, color: rgb(1, 1, 1), opacity: 0.07 });
      }
      unclip(p);
    },
    card: (p, f, l) => {
      const c = f.card;
      clipTo(p, c.x, c.y, c.w, c.h);
      glow(p, c.x + c.w / 2, c.y + c.h, c.w * 0.42, 70 * f.k, l.accent, 0.3);
      unclip(p);
      roundRect(p, c.x, c.y, c.w, c.h, c.r, { border: l.line, width: 0.8 * f.k });
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size, l.accent),
    scriptName: true,
  },
  // Frog pond: still rings on the water.
  frog: {
    corner: 13,
    card: (p, f, l) => {
      const c = f.card;
      clipTo(p, c.x, c.y, c.w, c.h);
      const rg = mix(l.tile, l.title, 0.2), rh = mix(l.tile, l.title, 0.11);
      const ring = (cx: number, cy: number, r: number, col: string) => p.drawCircle({ x: cx, y: cy, size: r, borderColor: hex(col), borderWidth: 1.7 * f.k });
      const cx = c.x + c.w * 0.3, cy = c.y + c.h * 0.36;
      ring(cx, cy, 13 * f.k, rg); ring(cx, cy, 25 * f.k, rh); ring(cx, cy, 41 * f.k, rh);
      const dx = c.x + c.w * 0.74, dy = c.y + c.h * 0.86;
      ring(dx, dy, 9 * f.k, rg); ring(dx, dy, 19 * f.k, rh);
      unclip(p);
    },
    heart: (p, f, l, x, size) => barHeart(p, f, l, x, size, l.accent),
  },
  // Dream island: chunky square edges, a banded shoreline under the bar, pixel hearts.
  island: {
    corner: 0,
    gap: 10,
    bar: (p, f) => {
      const u = 2.4 * f.k;
      ['#5fb3c4', '#8fd0d3', '#c6e6d6', '#fff6d6'].forEach((c, i) => p.drawRectangle({ x: f.x, y: f.bar.y - u * (i + 1), width: f.w, height: u + 0.2, color: hex(c) }));
    },
    card: (p, f) => {
      const c = f.card, e = 2.2 * f.k;
      for (const [rx, ry, rw, rh] of [[c.x - e, c.y - e, c.w + 2 * e, e], [c.x - e, c.y + c.h, c.w + 2 * e, e], [c.x - e, c.y, e, c.h], [c.x + c.w, c.y, e, c.h]] as const) p.drawRectangle({ x: rx, y: ry, width: rw, height: rh, color: hex('#857a4e') });
    },
    heart: (p, f, l, x, size) => { const u = size * 0.12; pixelHeart(p, x + size * 0.15, f.bar.y + f.bar.h / 2 - u * 3, u, l.accent); pixelHeart(p, x + size * 0.15 + u * 8.5, f.bar.y + f.bar.h / 2 - u * 3, u, l.accent); },
  },
};
/** Cyberpunk's letters falling behind the bar, as the app draws them (themeTouches, ThemeTouches.jsx): mixed letters and numbers in columns, bold, some faint and some bright, and a few pink hearts. A fixed spread, so a sticker prints the same every time. */
export function drawRain(p: PDFPage, f: Frame, l: StickerLook, font: PDFFont) {
  clipTo(p, f.x, f.bar.y, f.w, f.bar.h);
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789';
  const size = 7.5 * f.k, col = 9 * f.k, row = 8.2 * f.k;
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const rain = '#a47cff';
  let c = 0;
  for (let xx = f.x + 2 * f.k; xx < f.x + f.w - col; xx += col) {
    const off = next() * row;
    const a = 0.22 + next() * 0.65;
    const rows = Math.ceil(f.bar.h / row) + 1;
    for (let j = 0; j < rows; j++) {
      if (next() < 0.25) continue;
      const yy = f.bar.y + f.bar.h - off - j * row;
      p.drawText(LETTERS[Math.floor(next() * LETTERS.length)]!, { x: xx, y: yy, size, font, color: hex(rain), opacity: a });
    }
    c++;
  }
  // A few hearts fall with the letters, in the bar's pink.
  for (const t of [0.19, 0.58, 0.83]) outlineHeart(p, f.x + f.w * t, f.bar.y + f.bar.h * (t > 0.5 ? 0.42 : 0.6), 8 * f.k, l.accent, l.bg);
  unclip(p);
}

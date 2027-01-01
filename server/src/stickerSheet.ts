// Label stickers as a print-ready PDF: a Letter page of stickers, each with its name and a QR code with the heart in
// the middle (the same look as the Life Is promo stickers). Flat color only. Nothing here draws art: the heart is traced
// from the owner's own file (stickerHeart.ts). The code is made here, on this server; nothing is sent anywhere.
import QRCode from 'qrcode';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { HEART_INNER, HEART_OUTER } from './stickerHeart.ts';
import { STICKER_LOOKS, type StickerLook } from '../../core/src/stickerThemes.ts';
import { TOUCHES, drawRain, fontsOf, hex as hexc, roundRect, type Frame, type ThemeFonts } from './stickerStyles.ts';

export type StickerSize = 'large' | 'small' | 'tiny';
export const STICKER_SIZES: StickerSize[] = ['large', 'small', 'tiny'];
export type StickerOrientation = 'wide' | 'tall';
export type StickerShow = { name?: boolean; place?: boolean; asset?: boolean };
export type StickerLine = { name: string; /** A smaller line under the name, such as where it is kept. */ line?: string | null; /** What the code opens. */ address: string };

// Fonts. The classic look prints in the promo fonts, Fraunces (soft, bold) and Nunito (bold). Every theme prints in its own
// fonts, the ones the app shows in that theme (stickerStyles.ts lists them). All are under the SIL Open Font License, which
// allows putting them in a document, except Schoolroom's My Print, which is the owner's own printing. The files and their
// licenses sit in ./fonts. Each is cut at one weight from the fonts in frontend/src/fonts.
const fontBytes = (name: string) => readFileSync(new URL(`./fonts/${name}`, import.meta.url));

const IN = 72;
const hex = hexc;
/** The look of a theme (or 'classic', the promo sticker), by its id. Anything else is the classic look. */
export const lookOf = (id?: string | null): StickerLook => STICKER_LOOKS.find((l) => l.id === id) ?? STICKER_LOOKS[0]!;
const C = { brown: rgb(0x5f / 255, 0x36 / 255, 0x1b / 255), ink: rgb(0x42 / 255, 0x2a / 255, 0x17 / 255), cream: rgb(0xf6 / 255, 0xea / 255, 0xd0 / 255),
  gold: rgb(0xf2 / 255, 0xce / 255, 0x47 / 255), white: rgb(1, 1, 1) };

/** Sizes in inches. `tile` is the cream square the code sits on, quiet zone included. */
export const SIZES: Record<StickerSize, { w: number; h: number; tile: number; name: number; line: number; stripe: number; cols: number; rows: number; pad: number }> = {
  large: { w: 3.5, h: 2, tile: 1.55, name: 21, line: 9, stripe: 0.16, cols: 2, rows: 5, pad: 0.17 },
  small: { w: 2, h: 1, tile: 0.8, name: 11, line: 6, stripe: 0.07, cols: 3, rows: 10, pad: 0.09 },
  // 1 x 1 in: the code (about 0.72 in wide, on a 0.84 in tile) and a short name under it.
  tiny: { w: 1, h: 1, tile: 0.84, name: 6, line: 0, stripe: 0.03, cols: 7, rows: 10, pad: 0.03 },
};
/** A size laid out wide (as in SIZES) or tall (turned a quarter: the code goes under the name). The 1 x 1 in one is square, so it is the same both ways. */
export function geometry(size: StickerSize, orientation: StickerOrientation = 'wide') {
  const g = SIZES[size];
  if (orientation !== 'tall' || size === 'tiny') return { ...g, tall: false };
  const tall = size === 'large' ? { cols: 4, rows: 3 } : { cols: 7, rows: 5 };
  return { ...g, w: g.h, h: g.w, ...tall, tall: true };
}
export const HEART_SHARE = 0.25; // the heart's width, as a share of the code's width (with the quiet zone out)
export const QUIET = 3; // modules

/** The code's squares: true where dark. Level H, so the heart can sit on it and the code still reads. */
export function qrModules(text: string): { size: number; dark: (x: number, y: number) => boolean } {
  const q = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const { size, data } = q.modules;
  return { size, dark: (x, y) => data[y * size + x] === 1 };
}

/** Draws one code with its heart: `x`,`y` is the tile's bottom left, `tile` its side, all in points. */
export function drawCode(page: PDFPage, text: string, x: number, y: number, tile: number, look: StickerLook = lookOf()): void {
  const cream = hex(look.tile), ink = hex(look.ink);
  const { size, dark } = qrModules(text);
  const total = size + 2 * QUIET;
  const m = tile / total;
  page.drawRectangle({ x, y, width: tile, height: tile, color: cream });
  // One path per row run keeps the file small. Squares are overlapped a hair so no seams show.
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!dark(c, r)) { c++; continue; }
      let end = c;
      while (end < size && dark(end, r)) end++;
      page.drawRectangle({ x: x + (QUIET + c) * m, y: y + tile - (QUIET + r + 1) * m - 0.15, width: (end - c) * m, height: m + 0.3, color: ink });
      c = end;
    }
  }
  const heart = size * m * HEART_SHARE;
  const cx = x + tile / 2;
  const cy = y + tile / 2;
  // A cream ring around the heart (so no square touches it), then the outline, then the cream inside.
  page.drawSvgPath(HEART_OUTER, { x: cx, y: cy, scale: heart, color: cream, borderColor: cream, borderWidth: m * 0.9 / heart });
  page.drawSvgPath(HEART_OUTER, { x: cx, y: cy, scale: heart, color: ink });
  page.drawSvgPath(HEART_INNER, { x: cx, y: cy, scale: heart, color: cream });
}

/** Text the font can write (accents and Spanish letters included): anything else becomes a question mark. */
const safe = (font: PDFFont, s: string) => {
  const has = new Set((font as unknown as { getCharacterSet(): number[] }).getCharacterSet());
  return Array.from(s.normalize('NFC')).map((ch) => (has.has(ch.codePointAt(0)!) ? ch : '?')).join('');
};

/** A theme's fonts, put in a document (only the letters used are kept). `head` is for names, `body` for small words. */
export type Fonts = { head: PDFFont; body: PDFFont; script?: PDFFont; fallback?: PDFFont; spec: ThemeFonts };
export async function embedFonts(pdf: PDFDocument, theme?: string | null): Promise<Fonts> {
  pdf.registerFontkit(fontkit);
  const spec = fontsOf(lookOf(theme).id);
  const one = (f: string) => pdf.embedFont(fontBytes(f), { subset: true });
  return { spec, head: await one(spec.head), body: await one(spec.body), ...(spec.script ? { script: await one(spec.script) } : {}), ...(spec.fallback ? { fallback: await one(spec.fallback) } : {}) };
}
/** Whether a font has every letter of a text. */
const hasAll = (font: PDFFont, s: string) => {
  const has = new Set((font as unknown as { getCharacterSet(): number[] }).getCharacterSet());
  return Array.from(s.normalize('NFC')).every((ch) => has.has(ch.codePointAt(0)!));
};

/** Words wrapped to a width, to at most `most` lines; the last line ends in "..." if there was more. */
export function wrap(font: PDFFont, text: string, size: number, width: number, most: number): string[] {
  const words = safe(font, text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const tryLine = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(tryLine, size) <= width || !line) { line = tryLine; continue; }
    lines.push(line);
    line = w;
  }
  if (line) lines.push(line);
  if (lines.length > most) {
    const kept = lines.slice(0, most);
    let last = kept[most - 1]! + ' ' + lines.slice(most).join(' ');
    while (last.length > 1 && font.widthOfTextAtSize(`${last}...`, size) > width) last = last.slice(0, -1);
    kept[most - 1] = `${last.trimEnd()}...`;
    return kept;
  }
  return lines;
}

/** What shows under a sticker's name: where it is kept and the asset number, as the person picked. */
export function stickerLine(made: { place?: string | null; asset_no?: string | null }, show: StickerShow = {}): string | null {
  return [show.place === false ? null : made.place, show.asset === false ? null : made.asset_no].filter(Boolean).join(' · ') || null;
}

/** The line under the name on one line if it fits; otherwise each part (where it is kept, the asset number) on its own line, with no dot left at an end. */
export function wrapLine(font: PDFFont, line: string, size: number, width: number, most: number): string[] {
  const one = safe(font, line);
  if (font.widthOfTextAtSize(one, size) <= width) return [one];
  return line.split(' · ').flatMap((part) => wrap(font, part, size, width, most)).slice(0, most);
}

/** One sticker, its bottom left corner at x,y. */
function drawSticker(page: PDFPage, bold: PDFFont, plain: PDFFont, s: StickerLine, size: StickerSize, orientation: StickerOrientation, x: number, y: number, look: StickerLook, showName: boolean): void {
  const g = geometry(size, orientation);
  const W = g.w * IN, H = g.h * IN, pad = g.pad * IN, tile = g.tile * IN;
  const text = hex(look.text), accent = hex(look.accent);
  page.drawRectangle({ x, y, width: W, height: H, color: hex(look.bg) });
  const band = g.stripe * IN;
  look.stripe.forEach((color, i) => page.drawRectangle({ x, y: y + band * (3 - i) / 4, width: W, height: band / 4 + 0.2, color: hex(color) }));
  if (size === 'tiny') {
    // Just the code, and a short name under it if there is room and it was asked for.
    const qx = x + (W - tile) / 2, qy = y + H - pad - tile;
    drawCode(page, s.address, qx, qy, tile, look);
    if (showName && s.name) {
      const room = W - pad * 2;
      let fs = g.name;
      const one = safe(bold, s.name);
      while (fs > 4.5 && bold.widthOfTextAtSize(one, fs) > room) fs -= 0.25;
      const line = bold.widthOfTextAtSize(one, fs) > room ? wrap(bold, s.name, fs, room, 1)[0]! : one;
      page.drawText(line, { x: x + (W - bold.widthOfTextAtSize(line, fs)) / 2, y: y + band + (qy - y - band - fs * 0.7) / 2, size: fs, font: bold, color: text });
    }
    return;
  }
  if (g.tall) {
    // Tall: the name and its line on top, the code under them, "Scan to open" under the code, then "Life Is" above the stripe.
    const textW = W - pad * 2;
    const small = g.line * 0.95;
    const foot = y + band + pad * 0.5;
    const qx = x + (W - tile) / 2, qy = foot + (g.line + 2) + small + 6;
    drawCode(page, s.address, qx, qy, tile, look);
    let ty = y + H - pad;
    if (showName && s.name) {
      let fs = g.name * 0.95;
      let lines = wrap(bold, s.name, fs, textW, 3);
      while (fs > g.name * 0.5 && (lines.some((l) => bold.widthOfTextAtSize(l, fs) > textW) || lines.join(' ').endsWith('...'))) { fs -= 1; lines = wrap(bold, s.name, fs, textW, 3); }
      ty -= fs * 0.85;
      for (const l of lines) { page.drawText(l, { x: x + pad, y: ty, size: fs, font: bold, color: text }); ty -= fs * 1.12; }
    }
    if (s.line) {
      ty -= g.line * 0.2;
      for (const l of wrapLine(plain, s.line, g.line, textW, 3)) { page.drawText(l, { x: x + pad, y: ty, size: g.line, font: plain, color: text }); ty -= g.line * 1.2; }
    }
    const tag = 'Scan to open';
    page.drawText(tag, { x: x + (W - plain.widthOfTextAtSize(tag, small)) / 2, y: qy - small - 3, size: small, font: plain, color: accent });
    page.drawText('Life Is', { x: x + pad, y: foot, size: g.line + 2, font: bold, color: accent });
    return;
  }
  const qx = x + W - pad - tile;
  const qy = y + band + (H - band - tile) / 2 + (size === 'large' ? 6 : 0);
  drawCode(page, s.address, qx, qy, tile, look);
  const textW = qx - x - pad * 2;
  let ty = y + H - pad;
  if (showName && s.name) {
    // The name: the biggest size that fits in up to three lines.
    let fs = g.name;
    let lines = wrap(bold, s.name, fs, textW, 3);
    while (fs > g.name * 0.55 && (lines.length > 2 || lines.some((l) => bold.widthOfTextAtSize(l, fs) > textW) || lines.join(' ').endsWith('...'))) {
      fs -= 1;
      lines = wrap(bold, s.name, fs, textW, 3);
    }
    const lead = fs * 1.12;
    ty -= fs * 0.85;
    for (const l of lines) { page.drawText(l, { x: x + pad, y: ty, size: fs, font: bold, color: text }); ty -= lead; }
  } else ty -= g.line;
  if (s.line) {
    const extra = wrapLine(plain, s.line, g.line, textW, 3);
    ty -= g.line * 0.2;
    for (const l of extra) { page.drawText(l, { x: x + pad, y: ty, size: g.line, font: plain, color: text }); ty -= g.line * 1.2; }
  }
  const small = g.line * 0.95;
  page.drawText('Life Is', { x: x + pad, y: y + band + pad * 0.5, size: g.line + 2, font: bold, color: accent });
  const tag = 'Scan to open';
  // Only where there is room under the code (not on the small wide one).
  if (qy - small - 2 >= y + band + 1) page.drawText(tag, { x: qx + (tile - plain.widthOfTextAtSize(tag, small)) / 2, y: qy - small - 2, size: small, font: plain, color: accent });
}

/** One themed sticker (every look but the classic one): a bar across the top with "Life Is", and a card under it holding the name and the code, with the theme's own touches. */
function drawThemed(page: PDFPage, F: Fonts, s: StickerLine, size: StickerSize, orientation: StickerOrientation, x: number, y: number, look: StickerLook, showName: boolean): void {
  const g = geometry(size, orientation);
  const W = g.w * IN, H = g.h * IN, k = Math.min(W, H) / 144;
  const T = TOUCHES[look.id] ?? TOUCHES.classic!;
  const tiny = size === 'tiny';
  const barH = tiny ? 3.4 : Math.max(11, 21 * k);
  const inset = tiny ? 1.6 : Math.max(3, 5 * k);
  const gapTop = tiny ? inset : Math.max(inset, (T.gap ?? 0) * k + 1.5 * k);
  const barY = y + H - barH;
  const card = { x: x + inset, y: y + inset, w: W - 2 * inset, h: barY - gapTop - (y + inset), r: T.corner * k };
  const f: Frame = { x, y, w: W, h: H, k, bar: { y: barY, h: barH }, card, tiny, tall: g.tall };
  // The page behind, the bar, then the card.
  page.drawRectangle({ x, y, width: W, height: H, color: hex(look.page) });
  T.page?.(page, f, look);
  page.drawRectangle({ x, y: barY, width: W, height: barH, color: hex(look.bg) });
  T.bar?.(page, f, look);
  if (look.id === 'cyber' && !tiny) drawRain(page, f, look, F.head);
  roundRect(page, card.x, card.y, card.w, card.h, card.r, { color: look.tile });
  T.card?.(page, f, look);
  if (!tiny) {
    // "Life Is" and the theme's heart, in the bar.
    const bs = Math.min(barH * 0.62, 13 * Math.max(k, 0.85)) * F.spec.headScale;
    const bx = card.x + 6 * k, by = barY + (barH - bs * 0.7) / 2;
    const word = 'Life Is';
    if (look.id === 'cyber') for (const [dx, a] of [[0, 0.3], [0.5, 0.2]] as const) page.drawText(word, { x: bx + dx, y: by, size: bs, font: F.head, color: hex(look.accent), opacity: a });
    page.drawText(word, { x: bx, y: by, size: bs, font: F.head, color: hex(look.text) });
    T.heart?.(page, f, look, bx + F.head.widthOfTextAtSize(word, bs) + bs * 0.15, bs);
  }
  const pad = Math.max(3, g.pad * IN * 0.85);
  const tile = Math.min(g.tile * IN * (g.tall && size === 'small' ? 1.08 : 1), card.h - (tiny ? 9.5 : 7 * k), card.w - (g.tall ? 3 : 0));
  const head = (t: string) => (F.fallback && !hasAll(F.head, t) ? F.fallback : F.head);
  const plain = F.body;
  const nameColor = look.head, lineColor = look.quiet, tagColor = look.title;
  let nameFont: PDFFont = head(s.name);
  const big = size === 'large' && T.scriptName && F.script && hasAll(F.script, s.name);
  if (big) nameFont = F.script!;
  const hs = F.spec.headScale * (big ? 1.3 : 1);
  if (tiny) {
    const qx = x + (W - tile) / 2, qy = card.y + card.h - tile - 0.8;
    T.over?.(page, f, look);
    drawCode(page, s.address, qx, qy, tile, look);
    if (showName && s.name) {
      const room = W - 3;
      let fs = g.name * hs;
      const one = safe(nameFont, s.name);
      while (fs > 4.5 && nameFont.widthOfTextAtSize(one, fs) > room) fs -= 0.25;
      const line = nameFont.widthOfTextAtSize(one, fs) > room ? wrap(nameFont, s.name, fs, room, 1)[0]! : one;
      page.drawText(line, { x: x + (W - nameFont.widthOfTextAtSize(line, fs)) / 2, y: card.y + 1.6 + (qy - card.y - 1.6 - fs * 0.7) / 2, size: fs, font: nameFont, color: hex(nameColor) });
    }
    return;
  }
  const writeName = (textX: number, textW: number, startY: number, most: number, floor: number) => {
    let ty = startY;
    let fs = g.name * hs;
    let lines = wrap(nameFont, s.name, fs, textW, most);
    const lineRows = s.line ? wrapLine(plain, s.line, g.line, textW, 3).length : 0;
    const avail = startY - floor;
    const tooTall = () => fs * 0.85 + lines.length * fs * 1.12 + (lineRows ? g.line * (0.2 + 1.2 * (lineRows - 1) + 0.3) : 0) > avail;
    const bad = () => tooTall() || lines.length > most || lines.some((l) => nameFont.widthOfTextAtSize(l, fs) > textW) || lines.join(' ').endsWith('...');
    while (fs > g.name * 0.35 * hs && (bad() || (!g.tall && lines.length > 2))) { fs -= 1; lines = wrap(nameFont, s.name, fs, textW, most); }
    const lead = fs * 1.12;
    ty -= fs * 0.85;
    lines.forEach((l, i) => {
      page.drawText(l, { x: textX, y: ty, size: fs, font: nameFont, color: hex(nameColor) });
      if (i === lines.length - 1) T.afterName?.(page, f, look, textX + nameFont.widthOfTextAtSize(l, fs), ty, fs);
      ty -= lead;
    });
    return ty;
  };
  const writeLine = (textX: number, textW: number, ty: number) => {
    if (!s.line) return;
    ty -= g.line * 0.2;
    for (const l of wrapLine(plain, s.line, g.line, textW, 3)) { page.drawText(l, { x: textX, y: ty, size: g.line, font: plain, color: hex(lineColor) }); ty -= g.line * 1.2; }
  };
  const small = g.line * 0.95;
  const tag = 'Scan to open';
  if (g.tall) {
    const textW = card.w - pad * 2;
    const foot = card.y + pad * 0.5;
    const qx = card.x + (card.w - tile) / 2, qy = foot + small + 5;
    T.over?.(page, f, look);
    drawCode(page, s.address, qx, qy, tile, look);
    let ty = card.y + card.h - pad;
    if (showName && s.name) ty = writeName(card.x + pad, textW, ty, 3, qy + tile + 2);
    writeLine(card.x + pad, textW, ty);
    page.drawText(tag, { x: card.x + (card.w - plain.widthOfTextAtSize(tag, small)) / 2, y: foot, size: small, font: plain, color: hex(tagColor) });
    return;
  }
  const qx = card.x + card.w - pad - tile, qy = card.y + (card.h - tile) / 2;
  T.over?.(page, f, look);
    drawCode(page, s.address, qx, qy, tile, look);
  const textX = card.x + pad, textW = qx - textX - pad * 0.8;
  let ty = card.y + card.h - pad;
  if (showName && s.name) ty = writeName(textX, textW, ty, 3, card.y + pad * 0.4); else ty -= g.line;
  writeLine(textX, textW, ty);
  // "Scan to open" only where there is room under the code.
  if (qy - small - 2 >= card.y + 1) page.drawText(tag, { x: qx + (tile - plain.widthOfTextAtSize(tag, small)) / 2, y: qy - small - 2, size: small, font: plain, color: hex(tagColor) });
}

/** A Letter page (more if needed) of stickers, each exactly its size, side by side, with short cut marks in the margins. */
export async function stickerSheetPdf(stickers: StickerLine[], size: StickerSize = 'large', options: { theme?: string | null; show?: StickerShow; orientation?: StickerOrientation } = {}): Promise<Uint8Array> {
  const look = lookOf(options.theme);
  const showName = options.show?.name !== false;
  const orientation = options.orientation === 'tall' ? 'tall' : 'wide';
  const g = geometry(size, orientation);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Life Is stickers');
  pdf.setProducer('Life Is');
  pdf.setCreator('Life Is');
  const fonts = await embedFonts(pdf, look.id);
  const { head: bold, body: plain } = fonts;
  const PW = 8.5 * IN, PH = 11 * IN;
  const gw = g.cols * g.w * IN, gh = g.rows * g.h * IN;
  const left = (PW - gw) / 2, top = (PH + gh) / 2;
  const per = g.cols * g.rows;
  const list = stickers.length ? stickers : [];
  for (let start = 0; start < list.length; start += per) {
    const page = pdf.addPage([PW, PH]);
    list.slice(start, start + per).forEach((s, i) => {
      const col = i % g.cols, row = Math.floor(i / g.cols);
      const sx = left + col * g.w * IN, sy = top - (row + 1) * g.h * IN;
      if (look.id === 'classic') drawSticker(page, bold, plain, s, size, orientation, sx, sy, look, showName);
      else drawThemed(page, fonts, s, size, orientation, sx, sy, look, showName);
    });
    // Cut marks: a short dark line in the margin at every edge of the grid.
    const mark = 0.15 * IN;
    const black = rgb(0, 0, 0);
    for (let c = 0; c <= g.cols; c++) {
      const mx = left + c * g.w * IN;
      page.drawLine({ start: { x: mx, y: top + 4 }, end: { x: mx, y: top + 4 + mark }, thickness: 0.4, color: black });
      page.drawLine({ start: { x: mx, y: top - gh - 4 }, end: { x: mx, y: top - gh - 4 - mark }, thickness: 0.4, color: black });
    }
    for (let r = 0; r <= g.rows; r++) {
      const my = top - r * g.h * IN;
      page.drawLine({ start: { x: left - 4, y: my }, end: { x: left - 4 - mark, y: my }, thickness: 0.4, color: black });
      page.drawLine({ start: { x: left + gw + 4, y: my }, end: { x: left + gw + 4 + mark, y: my }, thickness: 0.4, color: black });
    }
  }
  return pdf.save();
}

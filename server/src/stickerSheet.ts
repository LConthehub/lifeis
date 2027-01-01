// Label stickers as a print-ready PDF: a Letter page of stickers, each with its name and a QR code with the heart in
// the middle (the same look as the Life Is promo stickers). Flat color only. Nothing here draws art: the heart is traced
// from the owner's own file (stickerHeart.ts). The code is made here, on this server; nothing is sent anywhere.
import QRCode from 'qrcode';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { HEART_INNER, HEART_OUTER } from './stickerHeart.ts';

export type StickerSize = 'large' | 'small';
export type StickerLine = { name: string; /** A smaller line under the name, such as where it is kept. */ line?: string | null; /** What the code opens. */ address: string };

// The two fonts of the promo stickers and the website: Fraunces (soft, bold) for the name and "Life Is", Nunito (bold) for
// the small words. Both are under the SIL Open Font License, which allows putting them in a document; the license files
// sit beside them in ./fonts. They are cut from the variable fonts in docs/site-src at one weight each.
const FONT_FILES = { head: 'Fraunces-SoftBold.ttf', body: 'Nunito-Bold.ttf' } as const;
const fontBytes = (name: string) => readFileSync(new URL(`./fonts/${name}`, import.meta.url));

const IN = 72;
const C = { brown: rgb(0x5f / 255, 0x36 / 255, 0x1b / 255), ink: rgb(0x42 / 255, 0x2a / 255, 0x17 / 255), cream: rgb(0xf6 / 255, 0xea / 255, 0xd0 / 255),
  gold: rgb(0xf2 / 255, 0xce / 255, 0x47 / 255), white: rgb(1, 1, 1) };
const STRIPE = [rgb(0x60 / 255, 0x30 / 255, 0x4f / 255), rgb(0x3a / 255, 0x74 / 255, 0x2f / 255), C.gold, rgb(0xe7 / 255, 0x60 / 255, 0x2c / 255)];

/** Sizes in inches. `tile` is the cream square the code sits on, quiet zone included. */
export const SIZES: Record<StickerSize, { w: number; h: number; tile: number; name: number; line: number; stripe: number; cols: number; rows: number; pad: number }> = {
  large: { w: 3.5, h: 2, tile: 1.55, name: 21, line: 9, stripe: 0.16, cols: 2, rows: 5, pad: 0.17 },
  small: { w: 2, h: 1, tile: 0.8, name: 11, line: 6, stripe: 0.07, cols: 3, rows: 10, pad: 0.09 },
};
export const HEART_SHARE = 0.25; // the heart's width, as a share of the code's width (with the quiet zone out)
export const QUIET = 3; // modules

/** The code's squares: true where dark. Level H, so the heart can sit on it and the code still reads. */
export function qrModules(text: string): { size: number; dark: (x: number, y: number) => boolean } {
  const q = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const { size, data } = q.modules;
  return { size, dark: (x, y) => data[y * size + x] === 1 };
}

/** Draws one code with its heart: `x`,`y` is the tile's bottom left, `tile` its side, all in points. */
export function drawCode(page: PDFPage, text: string, x: number, y: number, tile: number): void {
  const { size, dark } = qrModules(text);
  const total = size + 2 * QUIET;
  const m = tile / total;
  page.drawRectangle({ x, y, width: tile, height: tile, color: C.cream });
  // One path per row run keeps the file small. Squares are overlapped a hair so no seams show.
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!dark(c, r)) { c++; continue; }
      let end = c;
      while (end < size && dark(end, r)) end++;
      page.drawRectangle({ x: x + (QUIET + c) * m, y: y + tile - (QUIET + r + 1) * m - 0.15, width: (end - c) * m, height: m + 0.3, color: C.ink });
      c = end;
    }
  }
  const heart = size * m * HEART_SHARE;
  const cx = x + tile / 2;
  const cy = y + tile / 2;
  // A cream ring around the heart (so no square touches it), then the outline, then the cream inside.
  page.drawSvgPath(HEART_OUTER, { x: cx, y: cy, scale: heart, color: C.cream, borderColor: C.cream, borderWidth: m * 0.9 / heart });
  page.drawSvgPath(HEART_OUTER, { x: cx, y: cy, scale: heart, color: C.ink });
  page.drawSvgPath(HEART_INNER, { x: cx, y: cy, scale: heart, color: C.cream });
}

/** Text the font can write (accents and Spanish letters included): anything else becomes a question mark. */
const safe = (font: PDFFont, s: string) => {
  const has = new Set((font as unknown as { getCharacterSet(): number[] }).getCharacterSet());
  return Array.from(s.normalize('NFC')).map((ch) => (has.has(ch.codePointAt(0)!) ? ch : '?')).join('');
};

/** The two fonts, put in a document (only the letters used are kept). */
export async function embedFonts(pdf: PDFDocument): Promise<{ head: PDFFont; body: PDFFont }> {
  pdf.registerFontkit(fontkit);
  return { head: await pdf.embedFont(fontBytes(FONT_FILES.head), { subset: true }), body: await pdf.embedFont(fontBytes(FONT_FILES.body), { subset: true }) };
}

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

/** One sticker, its bottom left corner at x,y. */
function drawSticker(page: PDFPage, bold: PDFFont, plain: PDFFont, s: StickerLine, size: StickerSize, x: number, y: number): void {
  const g = SIZES[size];
  const W = g.w * IN, H = g.h * IN, pad = g.pad * IN, tile = g.tile * IN;
  page.drawRectangle({ x, y, width: W, height: H, color: C.brown });
  const band = g.stripe * IN;
  STRIPE.forEach((color, i) => page.drawRectangle({ x, y: y + band * (3 - i) / 4, width: W, height: band / 4 + 0.2, color }));
  const qx = x + W - pad - tile;
  const qy = y + band + (H - band - tile) / 2 + (size === 'large' ? 6 : 0);
  drawCode(page, s.address, qx, qy, tile);
  const textW = qx - x - pad * 2;
  // The name: the biggest size that fits in up to three lines.
  let fs = g.name;
  let lines = wrap(bold, s.name, fs, textW, 3);
  while (fs > g.name * 0.55 && (lines.length > 2 || lines.some((l) => bold.widthOfTextAtSize(l, fs) > textW) || lines.join(' ').endsWith('...'))) {
    fs -= 1;
    lines = wrap(bold, s.name, fs, textW, 3);
  }
  const lead = fs * 1.12;
  let ty = y + H - pad - fs * 0.85;
  for (const l of lines) { page.drawText(l, { x: x + pad, y: ty, size: fs, font: bold, color: C.white }); ty -= lead; }
  if (s.line) {
    const extra = wrap(plain, s.line, g.line, textW, 2);
    ty -= g.line * 0.2;
    for (const l of extra) { page.drawText(l, { x: x + pad, y: ty, size: g.line, font: plain, color: C.cream }); ty -= g.line * 1.2; }
  }
  const small = g.line * 0.95;
  page.drawText('Life Is', { x: x + pad, y: y + band + pad * 0.5, size: g.line + 2, font: bold, color: C.gold });
  const tag = 'Scan to open';
  page.drawText(tag, { x: qx + (tile - plain.widthOfTextAtSize(tag, small)) / 2, y: qy - small - 2, size: small, font: plain, color: C.gold });
}

/** A Letter page (more if needed) of stickers, each exactly its size, side by side, with short cut marks in the margins. */
export async function stickerSheetPdf(stickers: StickerLine[], size: StickerSize = 'large'): Promise<Uint8Array> {
  const g = SIZES[size];
  const pdf = await PDFDocument.create();
  pdf.setTitle('Life Is stickers');
  pdf.setProducer('Life Is');
  pdf.setCreator('Life Is');
  const { head: bold, body: plain } = await embedFonts(pdf);
  const PW = 8.5 * IN, PH = 11 * IN;
  const gw = g.cols * g.w * IN, gh = g.rows * g.h * IN;
  const left = (PW - gw) / 2, top = (PH + gh) / 2;
  const per = g.cols * g.rows;
  const list = stickers.length ? stickers : [];
  for (let start = 0; start < list.length; start += per) {
    const page = pdf.addPage([PW, PH]);
    list.slice(start, start + per).forEach((s, i) => {
      const col = i % g.cols, row = Math.floor(i / g.cols);
      drawSticker(page, bold, plain, s, size, left + col * g.w * IN, top - (row + 1) * g.h * IN);
    });
    // Cut marks: a short dark line in the margin at every edge of the grid.
    const mark = 0.2 * IN;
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

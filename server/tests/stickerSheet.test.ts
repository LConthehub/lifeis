/** The sticker sheet: one heart for the server and the pages, a real PDF, and the right number of stickers per page. */
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import { HEART_INNER, HEART_OUTER, HEART_RATIO } from '../src/stickerHeart.ts';
import { SIZES, embedFonts, geometry, lookOf, qrModules, stickerLine, stickerSheetPdf, wrap, wrapLine } from '../src/stickerSheet.ts';

it('keeps the same heart on the server and in the pages', () => {
  const page = readFileSync(new URL('../../frontend/src/qrHeart.js', import.meta.url), 'utf8');
  expect(page).toContain(`'${HEART_OUTER}'`);
  expect(page).toContain(`'${HEART_INNER}'`);
  expect(page).toContain(`HEART_RATIO = ${HEART_RATIO.toFixed(4)}`);
});

it('makes the code at level H, so a heart can sit on it', () => {
  const { size } = qrModules('https://home.example.org/t/K7M2PQ9XWA');
  // Version 4 to 6 for an address this long at level H; version 1 would mean a lower level was used.
  expect(size).toBeGreaterThanOrEqual(33);
});

it('makes a PDF with each sticker its exact size, and a new page after ten large or thirty small', async () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Thing ${i + 1}`, line: 'Garage', address: `https://home.example.org/t/AAAAAAAA${String(i).padStart(2, '0')}` }));
  expect(SIZES.large.w * SIZES.large.h).toBe(7);
  expect([SIZES.large.w, SIZES.large.h]).toEqual([3.5, 2]);
  expect(SIZES.large.cols * SIZES.large.rows).toBe(10);
  expect(SIZES.small.cols * SIZES.small.rows).toBe(30);
  const pages = async (n: number, size: 'large' | 'small') => (await PDFDocument.load(await stickerSheetPdf(items(n), size))).getPageCount();
  expect(await pages(1, 'large')).toBe(1);
  expect(await pages(10, 'large')).toBe(1);
  expect(await pages(11, 'large')).toBe(2);
  expect(await pages(30, 'small')).toBe(1);
  expect(await pages(31, 'small')).toBe(2);
  const one = await PDFDocument.load(await stickerSheetPdf(items(1)));
  expect(one.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
});

it('writes names the font cannot draw as question marks, and long names to three lines at most', async () => {
  const pdf = await PDFDocument.create();
  const { head: font } = await embedFonts(pdf);
  expect(wrap(font, 'Küche 台所', 20, 300, 3).join(' ')).toBe('Küche ??');
  expect(wrap(font, 'Cajón de la niña ¿Dónde?', 20, 600, 3).join(' ')).toBe('Cajón de la niña ¿Dónde?');
  const long = wrap(font, 'word '.repeat(60), 20, 150, 3);
  expect(long).toHaveLength(3);
  expect(long[2]!.endsWith('...')).toBe(true);
  expect(() => stickerSheetPdf([{ name: '台所', address: 'https://home.example.org/t/X' }])).not.toThrow();
});

it('lays out tall and 1 x 1 in stickers, and a page holds as many as it says', async () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `T ${i}`, address: `https://home.example.org/t/AAAAAAAA${String(i).padStart(2, '0')}` }));
  const pages = async (n: number, size: 'large' | 'small' | 'tiny', orientation: 'wide' | 'tall') => (await PDFDocument.load(await stickerSheetPdf(items(n), size, { orientation }))).getPageCount();
  expect([geometry('large', 'tall').w, geometry('large', 'tall').h]).toEqual([2, 3.5]);
  expect([geometry('tiny', 'tall').w, geometry('tiny', 'tall').h]).toEqual([1, 1]);
  // Every size fits the page with room for the cut marks.
  for (const size of ['large', 'small', 'tiny'] as const) for (const o of ['wide', 'tall'] as const) {
    const g = geometry(size, o);
    expect(g.cols * g.w).toBeLessThanOrEqual(8);
    expect(g.rows * g.h).toBeLessThanOrEqual(10.5);
  }
  expect(await pages(70, 'tiny', 'wide')).toBe(1);
  expect(await pages(71, 'tiny', 'wide')).toBe(2);
  expect(await pages(12, 'large', 'tall')).toBe(1);
  expect(await pages(13, 'large', 'tall')).toBe(2);
  expect(await pages(35, 'small', 'tall')).toBe(1);
});

it('uses a theme\'s colors, and the classic look for one it does not know', async () => {
  expect(lookOf('cyber').bg).not.toBe(lookOf('classic').bg);
  expect(lookOf('nope').id).toBe('classic');
  expect(lookOf(null).id).toBe('classic');
  for (const theme of ['classic', 'plain', 'cape', 'cyber', 'term']) expect((await stickerSheetPdf([{ name: 'Regular', address: 'https://home.example.org/t/X' }], 'large', { theme })).length).toBeGreaterThan(1000);
});

it('builds the line under a name from what is shown, and never leaves a dot at a line end', async () => {
  expect(stickerLine({ place: 'Office', asset_no: '000-001' })).toBe('Office · 000-001');
  expect(stickerLine({ place: 'Office', asset_no: '000-001' }, { place: false })).toBe('000-001');
  expect(stickerLine({ place: 'Office', asset_no: '' }, { asset: false })).toBe('Office');
  expect(stickerLine({ place: null, asset_no: null })).toBeNull();
  const pdf = await PDFDocument.create();
  const { body } = await embedFonts(pdf);
  expect(wrapLine(body, 'Epson ET-2720 · 000-001', 9, 400, 3)).toEqual(['Epson ET-2720 · 000-001']);
  const cut = wrapLine(body, 'Epson ET-2720 · 000-001', 9, 80, 3);
  expect(cut).toEqual(['Epson ET-2720', '000-001']);
  expect(cut.some((l) => l.endsWith('·'))).toBe(false);
});

it('prints every theme in every size, with accents and a long name', async () => {
  const { STICKER_LOOKS } = await import('../../core/src/stickerThemes.ts');
  const items = [{ name: 'Café d’été à la crème with a very long name that wraps', line: 'Garage · 000-001', address: 'https://home.example.org/t/K7M2PQ9XWA' }];
  for (const look of STICKER_LOOKS) {
    for (const size of ['large', 'small', 'tiny'] as const) {
      for (const orientation of ['wide', 'tall'] as const) {
        const bytes = await stickerSheetPdf(items, size, { theme: look.id, orientation });
        expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
      }
    }
  }
}, 60000);

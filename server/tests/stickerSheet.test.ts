/** The sticker sheet: one heart for the server and the pages, a real PDF, and the right number of stickers per page. */
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, it } from 'vitest';
import { HEART_INNER, HEART_OUTER, HEART_RATIO } from '../src/stickerHeart.ts';
import { SIZES, embedFonts, qrModules, stickerSheetPdf, wrap } from '../src/stickerSheet.ts';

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

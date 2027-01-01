/**
 * The sticker sheet as a PDF for the pages: the same sheet an AI app gets from the connector (stickerSheet.ts). This is
 * kept apart from makingRoutes.ts on purpose: that file is also built into the phone app, and the PDF drawing is not.
 */
import { inventory, type Db } from '../../core/src/index.ts';
import { notUnderstood, type Context, type Route } from './http.ts';
import { stickerSheetPdf, type StickerSize } from './stickerSheet.ts';

export function stickerRoutes(db: Db): Route[] {
  return [
    ['POST', /^\/api\/things\/stickers\/pdf$/, async (c: Context) => {
      const ids = Array.isArray(c.body.ids) ? c.body.ids : null;
      if (!ids || ids.length === 0 || ids.length > 500 || !ids.every((id) => Number.isInteger(id) && (id as number) > 0)) throw notUnderstood('ids');
      const size: StickerSize | null = c.body.size === 'small' ? 'small' : c.body.size === undefined || c.body.size === 'large' ? 'large' : null;
      if (!size) throw notUnderstood('size');
      // The address in each code: where the page was opened from, or else where the person reached Life Is.
      let origin = c.origin;
      if (typeof c.body.origin === 'string') { try { const u = new URL(c.body.origin); if (u.protocol === 'https:' || u.protocol === 'http:') origin = u.origin; } catch { /* the request's own address is used */ } }
      if (!origin) throw notUnderstood('origin');
      const made = await inventory(db, c.user.id, c.clock).thingStickers(ids as number[]);
      const pdf = await stickerSheetPdf(made.map((m) => ({ name: m.name, line: [m.place, m.asset_no].filter(Boolean).join(' · ') || null, address: `${origin}/t/${m.code}` })), size);
      return { body: pdf, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="life-is-stickers.pdf"', 'Cache-Control': 'private, no-store' } };
    }],
  ];
}

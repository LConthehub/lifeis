import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { buttonClass, cardClass, inputClass, quietButtonClass } from '../components/ui';
import { onDevice, serverOrigin } from '../where';
import { isBrowserDemo, searchNow } from '../browserDemo.js';
import { STICKER_LOOKS } from '../stickerLooks.js';
import { t } from '../lang.js';

// The sizes, in inches, as the sticker PDF lays them out (server/src/stickerSheet.ts). `zoom` only makes the preview easier to see.
const SIZES = {
  large: { label: '3.5 x 2 in', w: 3.5, h: 2, tile: 1.55, pad: 0.17, name: 21, line: 9, zoom: 1, per: '10 to a page' },
  small: { label: '2 x 1 in', w: 2, h: 1, tile: 0.8, pad: 0.09, name: 11, line: 6, zoom: 1.6, per: '30 to a page' },
  tiny: { label: '1 x 1 in', w: 1, h: 1, tile: 0.84, pad: 0.03, name: 6, line: 0, zoom: 3, per: '70 to a page' },
};
const PX = 96;
const fieldset = 'space-y-2 rounded-xl border border-life-200 p-3 dark:border-life-700';
const legend = 'px-1 text-sm font-semibold text-life-800 dark:text-life-50';

/** One sticker as the PDF will draw it, in the theme's colors, with a stand-in code (the real one is the thing's own). */
function Preview({ look, size, tall, show, name, line, picture }) {
  const g = SIZES[size];
  const isTall = tall && size !== 'tiny';
  const k = (g.zoom * PX);
  const W = (isTall ? g.h : g.w) * k, H = (isTall ? g.w : g.h) * k;
  const pt = (n) => `${(n * 96 / 72 * g.zoom).toFixed(2)}px`;
  const pad = g.pad * k, tile = g.tile * k, band = { large: 0.16, small: 0.07, tiny: 0.03 }[size] * k;
  const shownName = show.name ? name : '';
  // The name's size: as big as the PDF would make it, so the longest word fits its space (about 0.58 of the size per letter).
  const room = (isTall ? W - 2 * pad : W - tile - 3 * pad) / (96 / 72 * g.zoom);
  const longest = Math.max(1, ...String(shownName).split(/\s+/).map((w) => w.length));
  const nameSize = Math.max(g.name * 0.5, Math.min(isTall ? g.name * 0.95 : g.name, room / (longest * 0.58)));
  const img = picture ? <img src={picture} alt={t('The code on the sticker')} style={{ width: tile, height: tile, borderRadius: 2 }} /> : <span style={{ width: tile, height: tile, display: 'block' }} />;
  const words = (
    <>
      {shownName && <div className="font-display" style={{ fontSize: pt(nameSize), lineHeight: 1.12, fontWeight: 700, color: look.text, overflowWrap: 'normal' }}>{shownName}</div>}
      {line && g.line > 0 && <div style={{ fontSize: pt(g.line), marginTop: 2 * g.zoom, color: look.text, fontWeight: 700 }}>{line}</div>}
    </>
  );
  const tag = (s) => <div style={{ fontSize: pt(g.line * 0.95), color: look.accent, fontWeight: 700, textAlign: 'center', marginTop: 2 }}>{s}</div>;
  const brand = <div className="font-display" style={{ fontSize: pt(g.line + 2), color: look.accent, fontWeight: 700 }}>Life Is</div>;
  let inner;
  if (size === 'tiny') {
    inner = (
      <div style={{ padding: pad, display: 'flex', flexDirection: 'column', alignItems: 'center', height: H - band }}>
        {img}
        {shownName && <div className="font-display" style={{ fontSize: pt(Math.min(g.name, (W - 2 * pad) / (96 / 72 * g.zoom) / (Math.max(1, String(shownName).length) * 0.58))), lineHeight: 1, color: look.text, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', maxWidth: '100%' }}>{shownName}</div>}
      </div>
    );
  } else if (isTall) {
    inner = (
      <div style={{ padding: pad, display: 'flex', flexDirection: 'column', height: H - band }}>
        {words}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>{img}{tag(t('Scan to open'))}</div>
        <div style={{ marginTop: 4 }}>{brand}</div>
      </div>
    );
  } else {
    inner = (
      <div style={{ padding: pad, display: 'flex', gap: pad, height: H - band }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>{words}<div style={{ marginTop: 'auto' }}>{brand}</div></div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>{img}{size === 'large' && tag(t('Scan to open'))}</div>
      </div>
    );
  }
  return (
    <div role="img" aria-label={t('Sticker preview')} style={{ width: W, height: H, background: look.bg, position: 'relative', overflow: 'hidden', flex: 'none' }} data-sticker-preview>
      {inner}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: band, display: 'flex', flexDirection: 'column' }}>
        {look.stripe.map((c, i) => <span key={i} style={{ flex: 1, background: c }} />)}
      </div>
    </div>
  );
}

/**
 * The sticker maker: pick the things, the look (one of the app's themes), the size, the way up and what shows, watch the
 * sticker change, and save the sheet as a PDF. The PDF is made by the server (server/src/stickerRoutes.ts), the same as
 * Claude's. Not in the phone app or the browser demo, which have no server to make it.
 */
export function StickerMakerPage() {
  const query = new URLSearchParams(searchNow());
  const [things, setThings] = useState(null);
  const [picked, setPicked] = useState(() => new Set((query.get('ids') ?? '').split(',').map(Number).filter(Boolean)));
  const [find, setFind] = useState('');
  const [theme, setTheme] = useState('classic');
  const [size, setSize] = useState('large');
  const [orientation, setOrientation] = useState('wide');
  const [show, setShow] = useState({ name: true, place: true, asset: true });
  const [picture, setPicture] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { axios.get('/api/things/items').then(({ data }) => setThings(data)).catch(() => setThings([])); }, []);
  const look = STICKER_LOOKS.find((l) => l.id === theme) ?? STICKER_LOOKS[0];
  const first = useMemo(() => (things ?? []).find((x) => x.id === [...picked][0]), [things, picked]);
  const name = first?.name ?? t('Sample thing');
  const line = [show.place ? (first ? first.place : t('Kept in a place')) : null, show.asset ? first?.asset_no : null].filter(Boolean).join(' · ') || null;

  useEffect(() => {
    let live = true;
    import('../qr.js').then(({ qrPicture }) => qrPicture(`${serverOrigin()}/t/2222222222`, 360, { heart: true, colors: { dark: look.ink, light: look.tile } }))
      .then((url) => { if (live) setPicture(url); }).catch(() => {});
    return () => { live = false; };
  }, [look]);

  if (isBrowserDemo || onDevice()) {
    return (
      <div className="space-y-3">
        <Link to="/things" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Things')}</Link>
        <div className={`${cardClass} text-sm text-gray-700 dark:text-life-100`}>{t('The sticker maker needs a Life Is on your own server. This one keeps everything on the phone, so it can print stickers from a thing, one at a time.')}</div>
      </div>
    );
  }

  const shownThings = (things ?? []).filter((x) => !find.trim() || `${x.name} ${x.kind ?? ''} ${x.place ?? ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const save = async () => {
    setProblem(''); setSaving(true);
    try {
      const { data } = await axios.post('/api/things/stickers/pdf', { ids: [...picked], size, orientation, theme, show, origin: serverOrigin() }, { responseType: 'arraybuffer' });
      const { handOver } = await import('../device/handOver.js');
      await handOver(new Uint8Array(data), 'life-is-stickers.pdf');
    } catch { setProblem(t("The PDF couldn't be made just now.")); }
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      <Link to="/things" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Things')}</Link>
      <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Sticker maker')}</h1>
      <p className="text-sm text-gray-600 dark:text-life-100">{t('Pick the things, a look, a size and what shows. Then save the sheet to print.')}</p>

      <div className={`${cardClass} space-y-3`}>
        <h2 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Your sticker')}</h2>
        <div className="flex min-h-[120px] items-center justify-center overflow-x-auto rounded-xl bg-gray-100 p-3 dark:bg-life-900" data-preview-box>
          <Preview look={look} size={size} tall={orientation === 'tall'} show={show} name={name} line={line} picture={picture} />
        </div>
        <p className="text-xs text-gray-600 dark:text-life-200">{t('This shows the first thing you pick. The code here is a stand-in; each sticker gets its own thing’s code.')}{SIZES[size].zoom > 1 ? ` ${t('Shown larger than it prints.')}` : ''}</p>
      </div>

      <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
        <fieldset className={fieldset}>
          <legend className={legend}>1. {t('What gets a sticker')}</legend>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Find a thing')} aria-label={t('Find a thing')} className={inputClass} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={quietButtonClass} onClick={() => setPicked(new Set(shownThings.map((x) => x.id)))}>{t('Pick all shown')}</button>
            <button type="button" className={quietButtonClass} onClick={() => setPicked(new Set())}>{t('Pick none')}</button>
            <span className="self-center text-sm text-gray-600 dark:text-life-200" data-picked-count>{t('{n} picked', { n: picked.size })}</span>
          </div>
          <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label={t('Things')}>
            {things === null && <li className="text-sm text-gray-500">{t('Loading')}</li>}
            {things?.length === 0 && <li className="text-sm text-gray-500 dark:text-life-200">{t('No things yet. Add one in Things first.')}</li>}
            {shownThings.map((x) => (
              <li key={x.id}>
                <label className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm text-gray-800 hover:bg-life-50 dark:text-life-50 dark:hover:bg-life-800">
                  <input type="checkbox" checked={picked.has(x.id)} onChange={() => toggle(x.id)} className="h-5 w-5" />
                  <span className="min-w-0 flex-1"><span className="font-medium">{x.name}</span>{x.place ? <span className="block truncate text-xs text-gray-600 dark:text-life-200">{x.place}</span> : null}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>2. {t('Look')}</legend>
          <p className="text-xs text-gray-600 dark:text-life-200">{t('The colors come from the app’s themes. The code is always dark on light, so it scans.')}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('Look')}>
            {STICKER_LOOKS.map((l) => (
              <label key={l.id} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm ${theme === l.id ? 'border-life-600 ring-2 ring-life-300' : 'border-life-200 dark:border-life-700'} text-gray-800 dark:text-life-50`}>
                <input type="radio" name="look" value={l.id} checked={theme === l.id} onChange={() => setTheme(l.id)} className="sr-only" />
                <span aria-hidden="true" className="flex h-6 w-9 flex-none flex-col overflow-hidden rounded" style={{ background: l.bg }}><span className="flex-1" /><span className="flex h-2">{l.stripe.map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</span></span>
                <span className="min-w-0 truncate">{l.id === 'classic' ? t('Life Is') : l.name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>3. {t('Size')}</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Size')}>
            {Object.entries(SIZES).map(([id, s]) => (
              <label key={id} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${size === id ? 'border-life-600 ring-2 ring-life-300' : 'border-life-200 dark:border-life-700'} text-gray-800 dark:text-life-50`}>
                <input type="radio" name="size" value={id} checked={size === id} onChange={() => setSize(id)} className="sr-only" />
                <span><span className="font-medium">{s.label}</span> <span className="text-xs text-gray-600 dark:text-life-200">{t(s.per)}</span></span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Way up')}>
            {[['wide', 'Wide'], ['tall', 'Tall']].map(([id, label]) => (
              <label key={id} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm ${size === 'tiny' ? 'opacity-50' : 'cursor-pointer'} ${orientation === id ? 'border-life-600 ring-2 ring-life-300' : 'border-life-200 dark:border-life-700'} text-gray-800 dark:text-life-50`}>
                <input type="radio" name="orientation" value={id} checked={orientation === id} disabled={size === 'tiny'} onChange={() => setOrientation(id)} className="sr-only" />
                {t(label)}
              </label>
            ))}
            {size === 'tiny' && <span className="self-center text-xs text-gray-600 dark:text-life-200">{t('This one is square.')}</span>}
          </div>
        </fieldset>

        <fieldset className={fieldset}>
          <legend className={legend}>4. {t('What shows')}</legend>
          {[['name', 'Name'], ['place', 'Where it is kept'], ['asset', 'Asset number']].map(([id, label]) => (
            <label key={id} className={`flex min-h-11 items-center gap-3 text-sm text-gray-800 dark:text-life-50 ${size === 'tiny' && id !== 'name' ? 'opacity-50' : ''}`}>
              <input type="checkbox" checked={show[id]} disabled={size === 'tiny' && id !== 'name'} onChange={(e) => setShow((s) => ({ ...s, [id]: e.target.checked }))} className="h-5 w-5" />
              {t(label)}
            </label>
          ))}
          <p className="text-xs text-gray-600 dark:text-life-200">{t('The code is always there.')}{size === 'tiny' ? ` ${t('The 1 x 1 in sticker has room for a short name only.')}` : ''}</p>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={saving || picked.size === 0} className={buttonClass}>{saving ? t('Making it') : t('Save as PDF')}</button>
          {picked.size === 0 && <span className="text-sm text-gray-600 dark:text-life-200">{t('Pick at least one thing.')}</span>}
        </div>
        {problem && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</p>}
        <p className="text-xs text-gray-600 dark:text-life-200">{t('Print at actual size, not “fit to page”. Only someone signed in to your Life Is can open what a code points to.')}</p>
      </form>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Mark } from '../components/Icon';
import { HowThisWorks, buttonClass, quietButtonClass, cardClass, inputClass, errorMessage } from '../components/ui';
import { t } from '../lang.js';
import { saidAmount } from '../saidThings.js';
import NoteText from '../components/NoteText';

// At most 7 across, so every box stays big enough to tap on a phone; up to 12 down.
const MAX_ACROSS = 7;
const MAX_DOWN = 12;
const quiet = 'text-sm text-gray-600 dark:text-life-200';

/** A count of boxes as a whole number from 1 up to max. */
const sized = (text, max) => Math.min(max, Math.max(1, Math.round(Number(text) || 1)));

/** One number box with its label, at least 44px tall. */
function Number_({ label, value, onChange, min = 1, max = MAX_DOWN }) {
  return (
    <label className="block min-w-0 flex-1 space-y-1">
      <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{label}</span>
      <input type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} min-h-[44px]`} />
    </label>
  );
}

/** Make the map, or change its size. */
function SizeForm({ grid, onSave, onCancel }) {
  const [cols, setCols] = useState(String(grid?.cols ?? 4));
  const [rows, setRows] = useState(String(grid?.rows ?? 3));
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(sized(cols, MAX_ACROSS), sized(rows, MAX_DOWN)); }} className={`${cardClass} space-y-3`}>
      <p className={quiet}>{grid ? t('How many boxes across and down.') : t('Pick how many boxes across (up to {across}) and down (up to {down}). You can change it later.', { across: MAX_ACROSS, down: MAX_DOWN })}</p>
      <div className="flex gap-3">
        <Number_ label={t('Across')} value={cols} max={MAX_ACROSS} onChange={setCols} />
        <Number_ label={t('Down')} value={rows} max={MAX_DOWN} onChange={setRows} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass}>{grid ? t('Save size') : t('Make the map')}</button>
        {onCancel && <button type="button" onClick={onCancel} className={quietButtonClass}>{t('Cancel')}</button>}
      </div>
    </form>
  );
}

/** A room's map: the room's spots laid on a small grid. Tap a spot to see what is in it; search to light up where something is. */
export default function RoomMap() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const [map, setMap] = useState(null);          // null while loading, false when the place is gone
  const [problem, setProblem] = useState('');
  const [find, setFind] = useState(params.get('find') || '');
  const [found, setFound] = useState({ spots: [], things: [] });
  const [open, setOpen] = useState(Number(params.get('spot')) || null);   // the spot whose contents show
  const [contents, setContents] = useState(null);
  const [editing, setEditing] = useState(false);
  const [sizing, setSizing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pick, setPick] = useState(null);        // the spot being placed
  const [corner, setCorner] = useState(null);    // the first corner tapped, 0-based
  const [exact, setExact] = useState({ x: '1', y: '1', w: '1', h: '1' });
  const [adding, setAdding] = useState('');
  const asked = useRef(0);

  const load = useCallback(() => axios.get(`/api/things/places/${id}/map`).then(({ data }) => { setMap(data); return data; }).catch(() => setMap(false)), [id]);
  useEffect(() => { load(); }, [load]);

  // What is kept in the spot that is open.
  useEffect(() => {
    if (!open || !map) { setContents(null); return undefined; }
    let live = true;
    axios.get(`/api/things/places/${id}/map/spot`, { params: { spot: open } }).then(({ data }) => { if (live) setContents(data); }).catch(() => { if (live) setContents(false); });
    return () => { live = false; };
  }, [id, open, map]);

  // The search: the spots that hold a match are lit.
  useEffect(() => {
    const words = find.trim();
    if (!words) { setFound({ spots: [], things: [] }); return undefined; }
    const mine = ++asked.current;
    const timer = setTimeout(() => {
      axios.get(`/api/things/places/${id}/map/find`, { params: { q: words } }).then(({ data }) => { if (mine === asked.current) setFound(data); }).catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [find, id]);

  const spotNamed = (spot) => map?.spots.find((s) => s.id === spot);

  // Choosing a spot to place fills the exact boxes with where it is now.
  const choose = (spot) => {
    setPick(spot);
    setCorner(null);
    const box = spotNamed(spot)?.box;
    setExact(box ? { x: String(box.x + 1), y: String(box.y + 1), w: String(box.w), h: String(box.h) } : { x: '1', y: '1', w: '1', h: '1' });
  };

  const send = async (request, done) => {
    setProblem('');
    try {
      const { data } = await request();
      setMap(data);
      if (done) done(data);
    } catch (err) { setProblem(errorMessage(err, t("That didn't work. Try again."))); }
  };

  const place = (box) => send(() => axios.put(`/api/things/places/${id}/map/spot`, { spot_id: pick, ...box }), () => { setCorner(null); setExact({ x: String(box.x + 1), y: String(box.y + 1), w: String(box.w), h: String(box.h) }); });

  const tapBox = (x, y) => {
    if (!pick) { setProblem(t('Choose a spot first, then tap its boxes.')); return; }
    if (!corner) { setCorner({ x, y }); setProblem(''); return; }
    place({ x: Math.min(corner.x, x), y: Math.min(corner.y, y), w: Math.abs(corner.x - x) + 1, h: Math.abs(corner.y - y) + 1 });
  };

  const addSpot = async (e) => {
    e.preventDefault();
    const name = adding.trim();
    if (!name) return;
    setProblem('');
    try {
      await axios.post('/api/things/places', { name, parent_id: id });
      setAdding('');
      const data = await load();
      const made = data && data.spots.filter((s) => s.name === name).sort((a, b) => b.id - a.id)[0];
      if (made) { setEditing(true); choose(made.id); }
    } catch (err) { setProblem(errorMessage(err, t("Couldn't add that spot. Try again."))); }
  };

  if (map === null) return null;
  if (map === false) return <p className="text-sm text-gray-500 dark:text-life-300">{t("That place isn't here anymore. It may have been deleted.")} <Link to="/things/places" className="underline">{t('All places')}</Link></p>;

  const grid = map.grid;
  const lit = new Set(found.spots);
  const placed = map.spots.filter((s) => s.box);
  const covered = new Set();
  for (const s of placed) if (s.id !== pick || !editing) for (let yy = s.box.y; yy < s.box.y + s.box.h; yy += 1) for (let xx = s.box.x; xx < s.box.x + s.box.w; xx += 1) covered.add(`${xx},${yy}`);
  const cells = [];
  if (grid && editing) for (let yy = 0; yy < grid.rows; yy += 1) for (let xx = 0; xx < grid.cols; xx += 1) if (!covered.has(`${xx},${yy}`)) cells.push([xx, yy]);
  const picked = spotNamed(pick);
  const asking = find.trim();

  const saveExact = (e) => {
    e.preventDefault();
    place({ x: Number(exact.x) - 1, y: Number(exact.y) - 1, w: Number(exact.w), h: Number(exact.h) });
  };

  const where = found.spots.length === 1 ? spotNamed(found.spots[0])?.name ?? t('1 spot') : t('{n} spots', { n: found.spots.length });
  const names = found.things.slice(0, 3).map((thing) => thing.name).join(', ');
  const sentence = !asking ? '' : found.things.length === 0 ? t('Nothing found on this map.')
    : found.things.length > 3 ? t('Found {things} and {n} more in {where}.', { things: names, n: found.things.length - 3, where }) : t('Found {things} in {where}.', { things: names, where });

  return (
    <div className="space-y-4">
      <nav aria-label={t('Where this is')} className="text-sm text-life-700 dark:text-life-100">
        <Link to={`/things/places/${id}`} className="inline-flex min-h-[44px] items-center underline">← {map.room.name}</Link>
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('{room} map', { room: map.room.name })}</h1>
        {grid && <button type="button" onClick={() => { setEditing(!editing); setPick(null); setCorner(null); setProblem(''); }} aria-pressed={editing} className={editing ? buttonClass : quietButtonClass}>{editing ? t('Done') : t('Edit map')}</button>}
      </div>

      {!grid || sizing ? (
        <SizeForm grid={grid} onCancel={grid ? () => setSizing(false) : null} onSave={(cols, rows) => send(() => axios.put(`/api/things/places/${id}/map`, { cols, rows }), () => setSizing(false))} />
      ) : (
        <>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} aria-label={t('Find something on this map')} placeholder={t('Find something on this map')} className={`${inputClass} min-h-[44px]`} />
          <p className={quiet} role="status" aria-live="polite">{sentence}</p>

          <div className="relative grid w-full max-w-xl gap-[2px]" data-room-grid style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`, gridAutoRows: 'minmax(44px, auto)' }}>
            {!editing && grid && Array.from({ length: grid.cols * grid.rows }, (_, n) => {
              const xx = n % grid.cols;
              const yy = Math.floor(n / grid.cols);
              return covered.has(`${xx},${yy}`) ? null : <div key={`e${n}`} aria-hidden="true" className="rounded bg-life-50 dark:bg-life-800" style={{ gridColumn: xx + 1, gridRow: yy + 1 }} />;
            })}
            {cells.map(([xx, yy]) => (
              <button key={`c${xx},${yy}`} type="button" onClick={() => tapBox(xx, yy)} aria-label={corner && corner.x === xx && corner.y === yy ? t('Box, column {x}, row {y}, first corner', { x: xx + 1, y: yy + 1 }) : t('Box, column {x}, row {y}', { x: xx + 1, y: yy + 1 })}
                className={`rounded ${corner && corner.x === xx && corner.y === yy ? 'bg-life-600 dark:bg-life-300' : 'bg-life-50 hover:bg-life-100 dark:bg-life-800 dark:hover:bg-life-700'}`} style={{ gridColumn: xx + 1, gridRow: yy + 1 }} />
            ))}
            {placed.map((s) => {
              const isLit = lit.has(s.id);
              const isOpen = open === s.id && !editing;
              const isPick = editing && pick === s.id;
              return (
                <button key={s.id} type="button" data-spot={s.name} data-lit={isLit ? 'yes' : undefined}
                  onClick={() => (editing ? choose(s.id) : setOpen(open === s.id ? null : s.id))}
                  aria-pressed={editing ? isPick : isOpen}
                  aria-label={isLit ? t('{name}, has what you searched for', { name: s.name }) : s.name}
                  className={`flex min-w-0 items-center justify-center overflow-hidden rounded px-0.5 text-center text-[11px] font-semibold leading-tight sm:text-sm ${isLit ? 'bg-life-700 text-white ring-4 ring-life-400 dark:bg-life-300 dark:text-life-900' : 'bg-life-200 text-life-900 dark:bg-life-600 dark:text-life-50'} ${isOpen || isPick ? 'outline outline-[3px] outline-offset-1 outline-life-900 dark:outline-white' : ''} ${isPick ? 'pointer-events-none' : ''}`}
                  style={{ gridColumn: `${s.box.x + 1} / span ${s.box.w}`, gridRow: `${s.box.y + 1} / span ${s.box.h}` }}>
                  <span className="break-words [overflow-wrap:anywhere]">{s.name}</span>
                </button>
              );
            })}
          </div>

          {editing ? (
            <section className={`${cardClass} space-y-3`} aria-label={t('Place the spots')}>
              <p className={quiet}>{t('Choose a spot, then tap two boxes: one corner, then the opposite corner. Tap the same box twice for a single box.')}</p>
              <ul className="flex flex-wrap gap-2" aria-label={t('Spots in this room')}>
                {map.spots.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => choose(s.id)} aria-pressed={pick === s.id}
                      className={`min-h-[44px] rounded-full px-4 text-sm ${pick === s.id ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`}>{s.box ? s.name : t('{name} (not placed)', { name: s.name })}</button>
                  </li>
                ))}
              </ul>
              {map.spots.length === 0 && <p className={quiet}>{t('This room has no spots yet. Add one below.')}</p>}
              {picked && (
                <form onSubmit={saveExact} className="space-y-2">
                  <p className="text-sm font-semibold text-life-800 dark:text-life-50">{corner ? t('{name}: now tap the opposite corner', { name: picked.name }) : picked.name}</p>
                  <div className="flex gap-2">
                    <Number_ label={t('Column')} value={exact.x} max={grid.cols} onChange={(v) => setExact({ ...exact, x: v })} />
                    <Number_ label={t('Row')} value={exact.y} max={grid.rows} onChange={(v) => setExact({ ...exact, y: v })} />
                    <Number_ label={t('Wide')} value={exact.w} max={grid.cols} onChange={(v) => setExact({ ...exact, w: v })} />
                    <Number_ label={t('Tall')} value={exact.h} max={grid.rows} onChange={(v) => setExact({ ...exact, h: v })} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className={buttonClass}>{t('Save boxes')}</button>
                    {picked.box && <button type="button" onClick={() => send(() => axios.put(`/api/things/places/${id}/map/spot`, { spot_id: picked.id, x: null }))} className={quietButtonClass}>{t('Take off the map')}</button>}
                  </div>
                </form>
              )}
              <form onSubmit={addSpot} className="space-y-1">
                <label className="block space-y-1">
                  <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Add a spot to this room')}</span>
                  <div className="flex gap-1.5">
                    <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={t('Tool shelf')} className={`${inputClass} min-h-[44px]`} />
                    <button type="submit" disabled={!adding.trim()} className={quietButtonClass}>{t('Add')}</button>
                  </div>
                </label>
              </form>
              <div className="flex flex-wrap gap-2 border-t border-life-100 pt-3 dark:border-life-700">
                <button type="button" onClick={() => setSizing(true)} className={quietButtonClass}>{t('Change size')}</button>
                {!removing ? <button type="button" onClick={() => setRemoving(true)} className={quietButtonClass}>{t('Remove the map')}</button> : (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={quiet}>{t('Your spots and what is in them stay.')}</span>
                    <button type="button" onClick={() => send(() => axios.put(`/api/things/places/${id}/map`, { cols: null }), () => { setRemoving(false); setEditing(false); })} className={quietButtonClass}>{t('Remove it')}</button>
                    <button type="button" onClick={() => setRemoving(false)} className={quietButtonClass}>{t('Keep it')}</button>
                  </span>
                )}
              </div>
            </section>
          ) : (
            <>
              {map.spots.some((s) => !s.box) && <p className={quiet}>{t('Not on the map yet: {names}. Choose Edit map to place them.', { names: map.spots.filter((s) => !s.box).map((s) => s.name).join(', ') })}</p>}
              {placed.length === 0 && <p className={quiet}>{t('Add your first spot with Edit map. A spot is a shelf, bin or cupboard in this room.')}</p>}
              {open && contents !== null && <SpotPanel contents={contents} onClose={() => setOpen(null)} />}
              {!open && placed.length > 0 && <p className={quiet}>{t('Tap a spot to see what is kept there.')}</p>}
            </>
          )}
        </>
      )}
      {problem && <p className="text-sm text-red-600" role="alert">{problem}</p>}
      {grid && !editing && (
        <HowThisWorks>
          <p>{t('The map is a plain grid. Each spot is a place inside this room, laid over some boxes.')}</p>
          <p>{t('Searching lights up the spots that hold a match, including what is in places inside them.')}</p>
        </HowThisWorks>
      )}
    </div>
  );
}

/** What is kept in a spot, and the House Manual notes about it. */
function SpotPanel({ contents, onClose }) {
  if (contents === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That spot isn't on this map anymore.")}</p>;
  const { spot, things, notes } = contents;
  return (
    <section className={`${cardClass} space-y-3`} aria-label={t('What is in {name}', { name: spot.name })} data-spot-panel>
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold text-life-800 dark:text-life-50">{spot.name}</h2>
        <Link to={`/things/places/${spot.id}`} className={quietButtonClass}>{t('Open place')}</Link>
        <button type="button" onClick={onClose} className={quietButtonClass}>{t('Close')}</button>
      </div>
      {things.length === 0 && notes.length === 0 && <p className={quiet}>{t('Nothing is kept here yet.')}</p>}
      {things.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-700 dark:text-life-100">{t('Kept here')}</h3>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {things.map((t) => (
              <li key={t.id} className="flex min-h-[44px] items-baseline gap-2 py-2 text-sm">
                <Mark of={t.icon} />
                <span className="flex-1 text-gray-800 dark:text-life-50"><Link to={`/things/${t.id}`} className="hover:underline">{t.name}</Link>
                  {t.place && t.place !== spot.path && <span className="block text-xs text-gray-500 dark:text-life-300">{t.place.slice(spot.path.length + 3)}</span>}</span>
                <span className="text-gray-500 dark:text-life-300">{saidAmount(t.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {notes.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-700 dark:text-life-100">{t('In the House Manual')}</h3>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {notes.map((n) => (
              <li key={n.id} className="py-2 text-sm">
                <p className="font-medium text-gray-800 dark:text-life-50"><Link to="/manual" className="hover:underline">{n.title}</Link>
                  {n.private && <span className="ml-2 rounded bg-gray-100 px-1.5 text-[11px] font-normal text-gray-600">{t('private: not on the shared link')}</span>}</p>
                {n.phone && <p>{n.phone}</p>}
                {n.body && <p className="whitespace-pre-line text-gray-700 dark:text-life-100"><NoteText of={n.body} /></p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

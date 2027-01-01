import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { inputClass, quietButtonClass, errorMessage } from './ui';
import { rich } from './Rich';
import { t } from '../lang.js';
import { matchPlace } from '../placeMatch.js';

const RECENT = 'lifeis.recent-spots';
const SHOWN = 8;
const above = (path) => path.split(' › ').slice(0, -1).join(' › ');

export const lately = () => { try { return JSON.parse(window.localStorage.getItem(RECENT) || '[]'); } catch { return []; } };
export const remember = (id) => {
  try { window.localStorage.setItem(RECENT, JSON.stringify([id, ...lately().filter((x) => x !== id)].slice(0, 4))); } catch { /* storage may be off: the list just stays empty */ }
};

/** The typed letters in bold, wherever they fall in the words, whatever their case. */
function Marked({ text, q }) {
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  if (at < 0) return text;
  return <>{text.slice(0, at)}<b className="font-bold">{text.slice(at, at + q.length)}</b>{text.slice(at + q.length)}</>;
}

/**
 * Where something is: one spot out of every place kept, found by typing (its name or any part of its path), from the
 * spots used lately, or by looking through them one room at a time. A spot that is not there yet is made right here: type
 * it and choose "Add a new spot called", or choose a spot and "Add a spot inside" it, at any depth. A new place can still be
 * typed as several levels at once ("Bedroom › Bookshelf"): any level that already exists is used, and only the missing
 * ones are made, each inside the one before.
 *
 * Words typed that fit no one spot are held in the box, and the thing is not saved without them: a page that is told of
 * them (onPending) stops its own Save and says why; on any other page the box is marked not ready, so its form is not sent.
 * `asks` is for a page where picking a spot moves the thing at once: leaving the box never moves it, and the spot the words
 * name waits for a tap on "Use this spot".
 */
export default function PlacePicker({ value, places, onChange, onPlaces, onPending, asks = false, saveAdds = false }) {
  const id = useId();
  const [text, setText] = useState(null);       // null: not typing (the chosen spot shows); else what is typed
  const [active, setActive] = useState(0);
  const [browse, setBrowse] = useState(null);   // null, or { at: the room being looked through, or null for the top }
  const [inside, setInside] = useState(null);   // null, or { parent, words }: a new spot being made inside one
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const [held, setHeld] = useState(null);       // null, or the words typed that fit no one spot: kept in the box, never dropped
  const pointer = useRef(null);
  const field = useRef(null);
  const chosen = typeof value === 'number' ? places.find((p) => p.id === value) : null;
  const q = (text ?? '').trim().toLowerCase();

  const choose = (spot) => {
    if (typeof spot === 'number') remember(spot);
    onChange(spot);
    setText(null); setBrowse(null); setInside(null); setError(''); hold(null);
  };
  const heldLine = (words) => (matchPlace(places, words).several
    ? t('More than one spot fits "{name}". Choose the one you mean from the list.', { name: words })
    : saveAdds ? t('"{name}" is added as a new spot when you save. Or choose a spot from the list.', { name: words })
    : t('"{name}" is not a spot yet. Add it, or choose a spot from the list.', { name: words }));
  // Set at once, not after the page is drawn again: pressing Save takes the words out of the box just before the form is sent.
  const notReady = (words) => { if (!onPending) field.current?.setCustomValidity(words === null ? '' : heldLine(words)); };
  const hold = (words) => { setHeld(words); onPending?.(words); notReady(words); };
  // The box is drawn anew after looking through the spots: it still holds the words.
  useLayoutEffect(() => { notReady(held); });
  // A spot chosen outside the box (one of the fridge buttons, say) takes the place of words still held in it.
  useEffect(() => { if (held !== null) { setText(null); hold(null); } }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the box with words typed: the one spot they name is used; otherwise they stay in the box with a line saying what to do.
  const settle = () => {
    const words = (text ?? '').trim();
    if (!words) { setText(null); return; }
    const found = matchPlace(places, words);
    if (found.spot && found.spot.id === value) { setText(null); hold(null); }
    else if (found.spot && !asks) choose(found.spot.id);
    else hold(words);
  };

  // Every level named is used if it is there and made if it is not, each inside the one before.
  const make = async (words, parent) => {
    const names = words.split(/\s*(?:›|>|\/)\s*/).map((n) => n.trim()).filter(Boolean);
    if (!names.length) return;
    setBusy(true); setError('');
    try {
      let list = places;
      let at = parent;
      for (const name of names) {
        const same = (p) => p.parent_id === at && p.name.toLowerCase() === name.toLowerCase();
        let found = list.find(same);
        if (!found) {
          list = (await axios.post('/api/things/places', { name, parent_id: at })).data;
          found = list.filter(same).sort((a, b) => b.id - a.id)[0];
        }
        at = found.id;
      }
      onPlaces(list);
      choose(at);
    } catch (err) { setError(errorMessage(err, t("Couldn't make that place"))); }
    setBusy(false);
  };

  const rows = useMemo(() => {
    if (text === null) return [];
    if (!q) {
      const used = lately().map((n) => places.find((p) => p.id === n)).filter(Boolean);
      const start = used.length ? used : places.filter((p) => p.path === 'Kitchen › Fridge' || p.path === 'Kitchen › Freezer');
      return start.map((p) => ({ spot: p }));
    }
    const byPath = (x, y) => x.path.localeCompare(y.path);
    const starts = places.filter((p) => p.name.toLowerCase().startsWith(q)).sort(byPath);
    const named = places.filter((p) => !p.name.toLowerCase().startsWith(q) && p.name.toLowerCase().includes(q)).sort(byPath);
    const pathed = places.filter((p) => !p.name.toLowerCase().includes(q) && p.path.toLowerCase().includes(q)).sort(byPath);
    const list = [...starts, ...named, ...pathed].slice(0, SHOWN).map((p) => ({ spot: p }));
    return [...list, { add: text.trim() }];
  }, [text, q, places]);

  const pick = (row) => (row.add !== undefined ? make(row.add, null) : choose(row.spot.id));
  const keys = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[active]) pick(rows[active]); }
    else if (e.key === 'Escape' && text !== null) { e.stopPropagation(); setText(null); if (held !== null) hold(null); }
  };

  // A new spot inside the chosen one.
  if (inside !== null) {
    const parent = places.find((p) => p.id === inside.parent);
    return (
      <div className="space-y-1">
        {parent && <p className="text-xs text-gray-500 dark:text-life-300">{t('Inside {place}', { place: parent.path })}</p>}
        <div className="flex gap-1.5">
          <input autoFocus value={inside.words} onChange={(e) => setInside({ ...inside, words: e.target.value })} aria-label={t('The new spot')}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); make(inside.words, inside.parent); } if (e.key === 'Escape') setInside(null); }}
            placeholder={t('Bottom right')} className={`${inputClass} min-h-[44px]`} />
          <button type="button" onClick={() => make(inside.words, inside.parent)} disabled={busy || !inside.words.trim()} className={`${quietButtonClass} min-h-[44px]`}>{t('Add')}</button>
        </div>
        <button type="button" onClick={() => setInside(null)} className="min-h-[44px] text-sm underline">{t('Back')}</button>
        {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      </div>
    );
  }

  // Looking through every spot, one room at a time.
  if (browse !== null) {
    const at = browse.at === null ? null : places.find((p) => p.id === browse.at) ?? null;
    const kids = places.filter((p) => p.parent_id === (at ? at.id : null)).sort((a, b) => a.name.localeCompare(b.name));
    return (
      <div className="space-y-1 rounded-xl border border-life-200 bg-card p-2 dark:border-life-700 dark:bg-life-800" data-browse>
        <p className="px-1 text-xs text-gray-500 dark:text-life-300">{at ? at.path : t('All spots')}</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => (at ? setBrowse({ at: at.parent_id }) : setBrowse(null))} className={`${quietButtonClass} min-h-[44px]`}>{at ? t('Back') : t('Back to typing')}</button>
          {at && <button type="button" onClick={() => choose(at.id)} className="min-h-[44px] rounded-xl bg-life-600 px-3 text-sm font-semibold text-white dark:bg-life-500">{t('Use this spot')}</button>}
        </div>
        {kids.length === 0 ? <p className="px-1 py-2 text-sm text-gray-500 dark:text-life-300">{t('Nothing inside.')}</p> : (
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {kids.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setBrowse({ at: p.id })} className="flex min-h-[48px] w-full items-center gap-2 px-1 text-left text-sm text-gray-800 dark:text-life-50">
                  <span className="flex-1">{p.name}</span>
                  {places.some((c) => c.parent_id === p.id) && <span className="text-xs text-gray-500 dark:text-life-300">{t('{n} inside', { n: places.filter((c) => c.parent_id === p.id).length })}</span>}
                  <span aria-hidden="true" className="text-gray-500 dark:text-life-300">›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const open = text !== null && focused;
  const said = held !== null ? matchPlace(places, held) : null;
  return (
    <div className="space-y-1">
      <div className="relative">
        <input ref={field} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-label={t('Where')}
          aria-activedescendant={open && rows[active] ? `${id}-${active}` : undefined} autoComplete="off"
          value={text ?? chosen?.path ?? ''} placeholder={t('Type a spot, like freezer')} className={`${inputClass} min-h-[44px] scroll-mt-[calc(var(--header-height,6rem)+2.5rem)]`}
          onFocus={(e) => {
            setFocused(true);
            if (held === null) setText('');
            setActive(0);
            // On a phone the keyboard takes the lower half: bring the box to the top so the spots under it can be seen.
            const at = e.target;
            if (window.matchMedia?.('(max-width: 640px)').matches) setTimeout(() => at.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 250);
          }} onClick={() => { setFocused(true); if (text === null) { setText(''); setActive(0); } }} onBlur={() => { setFocused(false); settle(); }}
          onChange={(e) => { setText(e.target.value); setActive(0); if (held !== null) hold(null); }} onKeyDown={keys} />
        {open && (
          // Pressing the list keeps the box focused, so choosing a row is not lost to the box closing first. A click inside a form's label would otherwise be passed on to the box and open the list again.
          <div onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.preventDefault()} className="mt-1 overflow-hidden rounded-xl border border-life-200 bg-card shadow-lg dark:border-life-700 dark:bg-life-800">
            {!q && rows.length > 0 && <p className="px-3 pb-0.5 pt-2 text-xs font-medium text-gray-500 dark:text-life-300">{t('Used lately')}</p>}
            <ul role="listbox" id={`${id}-list`} aria-label={t('Spots')}>
              {rows.map((row, n) => (
                <li key={row.add !== undefined ? 'add' : row.spot.id} id={`${id}-${n}`} role="option" aria-selected={n === active}
                  onClick={() => pick(row)} onMouseMove={(e) => {
                    // Only a pointer that really moved picks a row: the list moving under a still pointer (as the box is brought up) does not.
                    const at = `${e.clientX},${e.clientY}`;
                    if (pointer.current !== null && pointer.current !== at) setActive(n);
                    pointer.current = at;
                  }}
                  className={`flex min-h-[48px] cursor-pointer flex-col justify-center border-t border-life-50 px-3 py-1.5 first:border-t-0 dark:border-life-700 ${n === active ? 'bg-life-50 dark:bg-life-700' : ''}`}>
                  {row.add !== undefined ? (
                    <span className="text-sm font-semibold text-life-700 dark:text-life-100">{t('Add a new spot called "{name}"', { name: row.add })}</span>
                  ) : (
                    <>
                      <span className="text-base text-gray-800 dark:text-life-50"><Marked text={row.spot.name} q={q} /></span>
                      {above(row.spot.path) && <span className="text-xs text-gray-500 dark:text-life-300"><Marked text={above(row.spot.path)} q={q} /></span>}
                    </>
                  )}
                </li>
              ))}
            </ul>
            {!q && rows.length === 0 && <p className="px-3 py-2 text-sm text-gray-500 dark:text-life-300">{t('Type a name to find a spot or make one.')}</p>}
            {places.length > 0 && (
              <p className="border-t border-life-50 px-3 py-1 text-xs text-gray-600 dark:border-life-700 dark:text-life-200">
                {rich(t('Or {look}, one room at a time.'), { look: <button type="button" onClick={() => { setText(null); if (held !== null) hold(null); setBrowse({ at: null }); }} className="min-h-[44px] underline">{t('look through all {n} spots', { n: places.length })}</button> })}
              </p>
            )}
          </div>
        )}
      </div>
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      {held !== null && !open && said?.spot && (
        <div className="flex flex-wrap items-center gap-2" data-spot-asks>
          <span className="text-sm text-gray-800 dark:text-life-50">{said.spot.path}</span>
          <button type="button" onClick={() => choose(said.spot.id)} className="min-h-[44px] rounded-xl bg-life-600 px-3 text-sm font-semibold text-white dark:bg-life-500">{t('Use this spot')}</button>
        </div>
      )}
      {held !== null && !open && !said?.spot && (
        <div className="space-y-1" role="alert" data-spot-held>
          <p className="text-xs text-red-600">{heldLine(held)}</p>
          {!said?.several && <button type="button" onClick={() => make(held, null)} disabled={busy} className={`${quietButtonClass} min-h-[44px]`}>{t('Add a new spot called "{name}"', { name: held })}</button>}
        </div>
      )}
      {chosen && !open && held === null && (
        <div className="flex flex-wrap gap-x-4">
          <button type="button" onClick={() => setInside({ parent: chosen.id, words: '' })} className="min-h-[44px] text-sm text-life-700 underline dark:text-life-200">{t('Add a spot inside')}</button>
          <button type="button" onClick={() => choose('')} className="min-h-[44px] text-sm text-life-700 underline dark:text-life-200">{t('No spot')}</button>
        </div>
      )}
    </div>
  );
}

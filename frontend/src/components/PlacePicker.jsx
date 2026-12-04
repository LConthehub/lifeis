import { useState } from 'react';
import axios from 'axios';
import { inputClass, quietButtonClass, errorMessage } from './ui';

const NEW = 'new';

/**
 * Where something is: one of the places already kept, or a new one made right here. Pick a place, then "Add a spot
 * inside" makes a new one inside it, at any depth: pick Kitchen › Cabinets, add "Bottom right". "A new place…" makes one
 * at the top. A new place can still be typed as several levels at once ("Bedroom › Bookshelf"): any level that
 * already exists is used, and only the missing ones are made, each inside the one before.
 */
export default function PlacePicker({ value, places, onChange, onPlaces }) {
  const [typing, setTyping] = useState(null);   // null, or { parent: the place it goes inside (or null), words }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = typeof value === 'number' ? places.find((p) => p.id === value) : null;

  const make = async () => {
    const names = typing.words.split(/\s*(?:›|>|\/)\s*/).map((n) => n.trim()).filter(Boolean);
    if (!names.length) return;
    setBusy(true); setError('');
    try {
      let list = places;
      let parent = typing.parent;
      for (const name of names) {
        const same = (p) => p.parent_id === parent && p.name.toLowerCase() === name.toLowerCase();
        let found = list.find(same);
        if (!found) {
          list = (await axios.post('/api/things/places', { name, parent_id: parent })).data;
          found = list.filter(same).sort((a, b) => b.id - a.id)[0];
        }
        parent = found.id;
      }
      onPlaces(list);
      onChange(parent);
      setTyping(null);
    } catch (err) { setError(errorMessage(err, "Couldn't make that place")); }
    setBusy(false);
  };

  if (typing !== null) {
    const inside = typing.parent !== null ? places.find((p) => p.id === typing.parent) : null;
    return (
      <div className="space-y-1">
        {inside && <p className="text-xs text-gray-500 dark:text-life-300">Inside {inside.path}</p>}
        <div className="flex gap-1.5">
          <input autoFocus value={typing.words} onChange={(e) => setTyping({ ...typing, words: e.target.value })} aria-label={inside ? 'The new spot' : 'The new place'}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } if (e.key === 'Escape') setTyping(null); }}
            placeholder={inside ? 'Bottom right' : 'Bedroom'} className={`${inputClass} min-h-[44px]`} />
          <button type="button" onClick={make} disabled={busy || !typing.words.trim()} className={`${quietButtonClass} min-h-[44px]`}>Add</button>
        </div>
        <p className="text-xs text-gray-500 dark:text-life-300">
          <button type="button" onClick={() => setTyping(null)} className="min-h-[44px] underline">Back to the list</button>
        </p>
        {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <select value={value ?? ''} onChange={(e) => (e.target.value === NEW ? setTyping({ parent: null, words: '' }) : onChange(e.target.value === '' ? '' : Number(e.target.value)))} className={`${inputClass} min-h-[44px]`}>
        <option value="">No place</option>
        {places.map((p) => <option key={p.id} value={p.id}>{p.path}</option>)}
        <option value={NEW}>A new place…</option>
      </select>
      {chosen && (
        <button type="button" onClick={() => setTyping({ parent: chosen.id, words: '' })} className="min-h-[44px] text-sm text-life-700 underline dark:text-life-200">
          Add a spot inside
        </button>
      )}
    </div>
  );
}

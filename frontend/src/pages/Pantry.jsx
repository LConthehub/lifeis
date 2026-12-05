import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Icon from '../components/Icon';
import ScanToPantry from '../components/ScanToPantry';
import UseItUp from '../components/UseItUp';
import Art from '../components/Art';
import { useSignInKind } from '../components/signInKind';
import PlacePicker from '../components/PlacePicker';
import { FoodDatalist, useFoodSuggestions } from '../components/FoodSuggestions';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, HowThisWorks } from '../components/ui';

const BLANK = { name: '', quantity: '', unit: '', place_id: '', expires_on: '', low_at: '', frozen_on: '' };
const dayWords = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const NO_SPOT = 'No spot yet';
const SHOW = 5;
const chip = (on) => `min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm ${on ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`;

/** What's in the house, where, how much, and what's running out or going off. */
export default function Pantry() {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [room, setRoom] = useState(null);         // a room chip, or null for all
  const [toggled, setToggled] = useState({});     // spot path -> opened or folded by the person
  const [more, setMore] = useState(new Set());    // spots showing every food, not the first five
  const [closeAsks, setCloseAsks] = useState(0);   // the scan sheet's X was pressed; the sheet decides whether to ask first
  // A kid can look at the pantry and not change it, so nothing here asks them to.
  const adult = useSignInKind() === 'adult';
  const load = useCallback(() => { axios.get('/api/kitchen/pantry').then(({ data: d }) => setData(d)).catch(() => setData(false)); }, []);
  useEffect(() => { load(); }, [load]);
  if (data === false) return <p className="text-sm text-gray-600 dark:text-life-200">Your pantry couldn't be loaded. Try again in a moment.</p>;
  if (!data) return null;
  const word = q.trim().toLowerCase();
  const found = data.items.filter((p) => !word || p.name.toLowerCase().includes(word) || (p.place || '').toLowerCase().includes(word));
  const edit = (p) => setEditing({ ...BLANK, ...p, quantity: p.quantity ?? '', unit: p.unit || '', place_id: p.place_id ?? '',
    expires_on: p.expires_on || '', low_at: p.low_at ?? '', frozen_on: p.frozen_on || '' });
  // Rooms are the first word of a path. Room chips only help once there are two or more.
  const roomOf = (p) => (p.place ? p.place.split(' › ')[0] : null);
  const rooms = [...new Set(found.map(roomOf).filter(Boolean))].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
  const allRooms = new Set(data.items.map(roomOf).filter(Boolean));
  const inRoom = room && allRooms.has(room) ? found.filter((p) => roomOf(p) === room) : found;
  // By spot: its name as the heading and the rooms it is in small under it. Food with no spot comes last.
  const groups = [...new Set(inRoom.map((p) => p.place || ''))].sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.toLowerCase() < y.toLowerCase() ? -1 : 1))
    .map((path) => ({ path, items: inRoom.filter((p) => (p.place || '') === path) }));
  const isOpen = (g) => (g.path in toggled ? toggled[g.path]
    : Boolean(word) || groups.length <= 3 || g.items.some((p) => p.days_left != null && p.days_left <= 3));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">Pantry</h1>
        {adult && <button type="button" onClick={() => setScanning(true)} className={`${quietButtonClass} min-h-[44px]`}><Icon of="scan" /> Scan to add</button>}
        {adult && <button type="button" onClick={() => setEditing({ ...BLANK })} className={`${buttonClass} min-h-[44px]`}>+ Add</button>}
      </div>
      {(data.low.length > 0 || data.expiring.length > 0) && (
        <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">
          {data.low.length > 0 && <>Running low: {data.low.join(', ')}. </>}
          {data.expiring.length > 0 && <>Check the dates: {data.expiring.join(', ')}.</>}
        </p>
      )}
      <UseItUp key={data.items.map((p) => `${p.id}${p.expires_on}`).join()} />
      {data.items.length === 0 ? (
        <div className={`${cardClass} space-y-2 text-sm text-gray-600 dark:text-life-100`}>
          <Art slot="empty" className="mx-auto block h-12 w-12" />
          {adult ? (
            <>
              <p className="text-center">Add what you have, so you can see what's running low.</p>
              <HowThisWorks>
                <p>You can also add food when you check it off your grocery list.</p>
                <p>Set a low amount to see when you're running out. Add a use-by date to see it when it's close.</p>
                <p>If you have some but don't know how much, leave the amount empty.</p>
              </HowThisWorks>
            </>
          ) : <p className="text-center">Nothing here yet. An adult can add food.</p>}
        </div>
      ) : (
        <section className={`${cardClass} space-y-2`}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find food" aria-label="Find in the pantry" className={`${inputClass} min-h-[44px]`} />
          {allRooms.size >= 2 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Rooms">
              <button type="button" onClick={() => setRoom(null)} aria-pressed={!room} className={chip(!room)}>All {found.length}</button>
              {rooms.map((r) => <button key={r} type="button" onClick={() => setRoom(r)} aria-pressed={room === r} className={chip(room === r)}>{r} {found.filter((p) => roomOf(p) === r).length}</button>)}
            </div>
          )}
          {groups.length === 0 && <p className="py-2 text-sm text-gray-500 dark:text-life-300">Nothing matches that.</p>}
          <div className="divide-y divide-life-100 dark:divide-life-700">
            {groups.map((g) => {
              const open = isOpen(g);
              const name = g.path ? g.path.split(' › ').pop() : NO_SPOT;
              const up = g.path.includes(' › ') ? g.path.split(' › ').slice(0, -1).join(' › ') : '';
              const list = open ? (more.has(g.path) ? g.items : g.items.slice(0, SHOW)) : [];
              return (
                <div key={g.path || 'none'} data-spot={name}>
                  <h2>
                    <button type="button" aria-expanded={open} onClick={() => setToggled({ ...toggled, [g.path]: !open })} className="flex min-h-[52px] w-full items-center gap-2 py-1.5 text-left">
                      <span aria-hidden="true" className="w-4 text-center text-xs text-gray-500 dark:text-life-300">{open ? '▾' : '▸'}</span>
                      <span className="flex-1">
                        <span className="block font-semibold text-life-800 dark:text-life-50">{name}</span>
                        {up && <span className="block text-xs font-normal text-gray-500 dark:text-life-300">{up}</span>}
                      </span>
                      <span className="text-sm font-normal text-gray-500 dark:text-life-300">{g.items.length}</span>
                    </button>
                  </h2>
                  {open && (
                    <ul>
                      {list.map((p) => (
                        <li key={p.id}>
                          <button type="button" onClick={() => edit(p)} className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2 py-2 pl-6 text-left">
                            <span className="flex-1 text-sm text-gray-800 dark:text-life-50">{p.name}</span>
                            {p.low && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">low</span>}
                            {p.days_left != null && p.days_left <= 3 && <span className="rounded bg-red-100 px-1.5 text-[11px] text-red-700">{p.days_left < 0 ? 'past its date' : p.days_left === 0 ? 'today' : `${p.days_left} days`}</span>}
                            <span className="text-sm text-gray-500 dark:text-life-300">{p.amount}</span>
                            {p.expires_on && p.days_left > 3 && <span data-use-by className="basis-full text-xs text-gray-500 dark:text-life-300">Use by {dayWords(p.expires_on)}</span>}
                            {p.in_freezer && p.frozen_on && <span className="basis-full text-xs text-gray-500 dark:text-life-300">Frozen {dayWords(p.frozen_on)}</span>}
                            {p.thawing && <span data-thawing className="basis-full text-xs text-gray-600 dark:text-life-200">{p.thawing.amount} thawing{p.thawing.place ? ` in ${p.thawing.place}` : ''}{p.thawing.expires_on ? `, use by ${dayWords(p.thawing.expires_on)}` : ''}</span>}
                          </button>
                        </li>
                      ))}
                      {g.items.length > SHOW && !more.has(g.path) && (
                        <li><button type="button" onClick={() => setMore(new Set([...more, g.path]))} className="min-h-[44px] pl-6 text-sm font-semibold text-life-700 dark:text-life-100">Show {g.items.length - SHOW} more</button></li>
                      )}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {scanning && (
        <Modal title="Scan to add to the pantry" onClose={() => setCloseAsks((n) => n + 1)}>
          <ScanToPantry onChanged={load} closeAsks={closeAsks} onClose={() => { setScanning(false); setCloseAsks(0); load(); }} />
        </Modal>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : 'Add to the pantry'} onClose={() => setEditing(null)}>
          <PantryForm item={editing} fridges={data.fridges || []} onDone={() => { setEditing(null); load(); }} />
        </Modal>
      )}
    </div>
  );
}

function PantryForm({ item, fridges, onDone }) {
  const [thawing, setThawing] = useState(false);   // the Move to thaw choice is open
  const [fridge, setFridge] = useState(fridges.length === 1 ? String(fridges[0].id) : '');
  const [form, setForm] = useState(item);
  const [error, setError] = useState('');
  const [places, setPlaces] = useState([]);
  useEffect(() => { axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {}); }, []);
  const suggested = useFoodSuggestions(form.id ? '' : form.name);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      await axios.put('/api/kitchen/pantry', { name: form.name, quantity: form.quantity === '' ? null : Number(form.quantity), unit: form.unit || null,
        place_id: form.place_id === '' ? null : form.place_id, expires_on: form.expires_on || null, low_at: form.low_at === '' ? null : Number(form.low_at), frozen_on: form.frozen_on || null });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save. Try again."));
    }
  };
  const moveToThaw = async () => {
    setError('');
    try { await axios.post(`/api/kitchen/pantry/${form.id}/thaw`, fridges.length > 1 ? { place_id: Number(fridge) } : {}); onDone(); } catch (err) { setError(errorMessage(err, "Couldn't move it. Try again.")); }
  };
  const usedIt = async () => {
    setError('');
    try { await axios.post(`/api/kitchen/pantry/${form.id}/thawed-used`); onDone(); } catch (err) { setError(errorMessage(err, "Couldn't save. Try again.")); }
  };
  const counted = form.quantity !== '' && Number(form.quantity) > 1 && !['lb', 'oz', 'g', 'kg', 'cup', 'l', 'ml', 'tbsp', 'tsp'].includes((form.unit || '').toLowerCase());
  const remove = async () => {
    setError('');
    try { await axios.delete(`/api/kitchen/pantry/${form.id}`); onDone(); } catch (err) { setError(errorMessage(err, "Couldn't delete it. Try again.")); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Name *"><input required autoFocus={!form.id} readOnly={!!form.id} value={form.name} onChange={set('name')} list="food-names" placeholder="e.g. Flour" className={inputClass} /></Field>
      <FoodDatalist id="food-names" names={suggested} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="How much (optional)"><input type="number" min="0" step="any" value={form.quantity} onChange={set('quantity')} className={inputClass} /></Field>
        <Field label="Unit"><input list="pantry-units" value={form.unit} onChange={set('unit')} placeholder="g, lb, cup, can…" className={inputClass} /></Field>
      </div>
      <datalist id="pantry-units">{['g', 'kg', 'oz', 'lb', 'ml', 'l', 'cup', 'tbsp', 'tsp', 'can', 'jar', 'bag', 'box', 'package'].map((u) => <option key={u} value={u} />)}</datalist>
      <Field label="Where">
        <PlacePicker value={form.place_id} places={places} onPlaces={setPlaces} onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Use by"><input type="date" value={form.expires_on} onChange={set('expires_on')} className={inputClass} /></Field>
        <Field label="Low at"><input type="number" min="0" step="any" value={form.low_at} onChange={set('low_at')} className={inputClass} /></Field>
      </div>
      <Field label="Frozen on"><input type="date" value={form.frozen_on} onChange={set('frozen_on')} className={inputClass} /></Field>
      {form.id && form.thawing && (
        <div data-thawing-box className="space-y-2 rounded-lg bg-life-50 p-3 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50">
          <p>{form.thawing.amount} thawing{form.thawing.place ? ` in ${form.thawing.place}` : ''}{form.thawing.expires_on ? `. Use by ${dayWords(form.thawing.expires_on)}.` : '.'}</p>
          <button type="button" onClick={usedIt} className={`${quietButtonClass} min-h-[44px]`}>Used it</button>
        </div>
      )}
      {form.id && form.in_freezer && (
        <div data-thaw-box className="space-y-2 rounded-lg bg-life-50 p-3 dark:bg-life-700">
          {!thawing ? (
            <button type="button" onClick={() => setThawing(true)} className={`${quietButtonClass} min-h-[44px]`}>Move to thaw</button>
          ) : (
            <>
              <p data-thaw-says className="text-sm text-gray-800 dark:text-life-50">
                {counted ? 'One moves to the fridge.' : 'It moves to the fridge.'}{' '}
                {form.thaw_days ? `Use by ${dayWords((() => { const d = new Date(); d.setDate(d.getDate() + form.thaw_days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })())}.` : 'No use-by is set. You can type one after.'}
              </p>
              {fridges.length > 1 && (
                <Field label="Which fridge">
                  <select value={fridge} onChange={(e) => setFridge(e.target.value)} className={`${inputClass} min-h-[44px]`}>
                    <option value="">Pick one</option>
                    {fridges.map((f) => <option key={f.id} value={f.id}>{f.path}</option>)}
                  </select>
                </Field>
              )}
              <div className="flex gap-2">
                <button type="button" disabled={fridges.length > 1 && !fridge} onClick={moveToThaw} className={`${buttonClass} min-h-[44px] disabled:opacity-50`}>Move to the fridge</button>
                <button type="button" onClick={() => setThawing(false)} className={`${quietButtonClass} min-h-[44px]`}>Not now</button>
              </div>
            </>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {form.id ? <button type="button" onClick={remove} className="min-h-[44px] px-2 text-sm text-red-700 hover:underline dark:text-red-300">Delete</button> : <span />}
        <button type="submit" className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

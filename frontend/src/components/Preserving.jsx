import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import PlacePicker from './PlacePicker';
import { useSignInKind } from './signInKind';
import { dateLocale } from '../lang.js';

/**
 * Canning and preserving, part 1. The jars are pantry food; this is the log of what was put up, and the morning question
 * about whether the jars sealed. Life Is gives no processing times and says nothing about how long food lasts.
 */

const toDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (day, n) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + n); return toDay(d); };
const shortDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
const longDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const chip = (on) => `min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm ${on ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`;

/** The log, the seal checks that are due, and the quick use-by buttons. `reload` fetches them again. */
export function usePreserving() {
  const [data, setData] = useState(null);
  const reload = () => axios.get('/api/kitchen/pantry/preserving').then(({ data: d }) => setData(d)).catch(() => setData(false));
  useEffect(() => { reload(); }, []);
  return [data, reload];
}

/** "Did all 7 seal?" for each canned batch from the morning after it was put up. Yes ends it. No asks how many did not. */
export function SealCheck({ seals, onChanged }) {
  const adult = useSignInKind() === 'adult';
  const [asking, setAsking] = useState(null);   // the id of the batch whose "how many" is open
  const [many, setMany] = useState('1');
  const [error, setError] = useState('');
  if (!seals || seals.length === 0) return null;
  const answer = async (id, body) => {
    setError('');
    try { await axios.post(`/api/kitchen/pantry/preserving/${id}/seal`, body); setAsking(null); setMany('1'); onChanged(); } catch (err) { setError(errorMessage(err, "Couldn't save. Try again.")); }
  };
  return (
    <ul data-seal-check className="space-y-2">
      {seals.map((b) => (
        <li key={b.id} className="space-y-2 rounded-lg bg-honey-100 p-3 text-sm text-honey-700">
          <p><span className="font-medium">{b.what}.</span> Did all {b.count} seal?</p>
          {adult && asking !== b.id && (
            <div className="flex gap-2">
              <button type="button" onClick={() => answer(b.id, {})} className={`${buttonClass} min-h-[44px]`}>Yes</button>
              <button type="button" onClick={() => { setAsking(b.id); setMany('1'); }} className={`${quietButtonClass} min-h-[44px] bg-card`}>No</button>
            </div>
          )}
          {adult && asking === b.id && (
            <div className="space-y-2">
              <Field label="How many didn't seal?">
                <input type="number" inputMode="numeric" min="1" max={b.count} step="1" value={many} onChange={(e) => setMany(e.target.value)} className={`${inputClass} min-h-[44px]`} />
              </Field>
              <p className="text-xs">Those go in the fridge as their own pantry line. The rest stay where you put them.</p>
              <div className="flex gap-2">
                <button type="button" disabled={!(Number(many) >= 1 && Number(many) <= b.count)} onClick={() => answer(b.id, { unsealed: Number(many) })} className={`${buttonClass} min-h-[44px]`}>Save</button>
                <button type="button" onClick={() => setAsking(null)} className={`${quietButtonClass} min-h-[44px] bg-card`}>Back</button>
              </div>
            </div>
          )}
        </li>
      ))}
      {error && <li className="text-sm text-red-600" role="alert">{error}</li>}
    </ul>
  );
}

/** The person's things, for the pickers (a canner, jars and lids). Empty until they load. */
function useThings() {
  const [things, setThings] = useState([]);
  useEffect(() => { axios.get('/api/things/items').then(({ data }) => setThings(data)).catch(() => {}); }, []);
  return things;
}

/** The canner, dehydrator or other thing a batch was made in. Shown only when the person keeps kitchen things. */
function GearPick({ value, onChange }) {
  const things = useThings();
  const kitchen = things.filter((t) => /^(cookware|small appliances|kitchen tools)/i.test(t.kind));
  if (kitchen.length === 0 && !value) return null;
  return (
    <Field label="Made in (optional)">
      <select aria-label="Made in" value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} min-w-0`}>
        <option value="">Not said</option>
        {kitchen.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </Field>
  );
}

const BLANK = { what: '', method: '', source: '', made_on: '', count: '', unit: 'jar', size: '', note: '', use_by: '', place_id: '', gear_id: '', used_size: '', jars: '', lids: '', rings: '' };

/** Put up a batch. `start` fills the form (Make again). */
export function PutUpForm({ data, start, onDone }) {
  const [form, setForm] = useState({ ...BLANK, made_on: toDay(new Date()), ...start });
  const [places, setPlaces] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/things/places').then(({ data: d }) => setPlaces(d)).catch(() => {}); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const canning = data.canning.includes(form.method);
  const supply = (data.supplies || []).find((s) => s.size === form.used_size);
  const same = (v) => (v === '' ? form.count : v);
  const quick = (data.quick[form.method] || []).map((days) => ({ days, day: plusDays(form.made_on || toDay(new Date()), days) }));
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.post('/api/kitchen/pantry/preserving', {
        what: form.what, method: form.method, source: canning && form.source ? form.source : null, made_on: form.made_on || null, count: Number(form.count), unit: form.unit,
        size: form.size || null, note: form.note || null, use_by: form.use_by || null, place_id: form.place_id === '' ? null : form.place_id,
        gear_id: form.gear_id === '' ? null : Number(form.gear_id),
        used: supply ? { size: supply.size, jars: supply.jar ? Number(same(form.jars)) : 0, lids: supply.lid ? Number(same(form.lids)) : 0, rings: supply.ring ? Number(same(form.rings)) : 0 } : null,
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save. Try again."));
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-put-up-form>
      <Field label="What *"><input required autoFocus value={form.what} onChange={set('what')} placeholder="e.g. Peaches" className={inputClass} /></Field>
      <Field label="Method *">
        <select required value={form.method} onChange={set('method')} className={`${inputClass} min-w-0`}>
          <option value="">Pick one</option>
          {data.methods.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </Field>
      {canning && (
        <>
          <Field label="Where's the recipe from?">
            <select value={form.source} onChange={set('source')} className={`${inputClass} min-w-0`}>
              <option value="">Pick one</option>
              {data.sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          {form.source === 'My own or family recipe' && <p data-own-recipe className="text-sm text-gray-800 dark:text-life-50">For canning, a tested recipe is what keeps jars safe.</p>}
        </>
      )}
      <Field label="Put up on"><input type="date" value={form.made_on} onChange={set('made_on')} className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="How many *"><input required type="number" inputMode="numeric" min="1" max="500" step="1" value={form.count} onChange={set('count')} className={inputClass} /></Field>
        <Field label="Jars or containers">
          <select value={form.unit} onChange={set('unit')} className={`${inputClass} min-w-0`}>
            <option value="jar">Jars</option>
            <option value="container">Containers</option>
            <option value="bag">Bags</option>
          </select>
        </Field>
      </div>
      <Field label="Size (optional)"><input value={form.size} onChange={set('size')} placeholder="e.g. pint" className={inputClass} /></Field>
      {(data.supplies || []).length > 0 && form.unit === 'jar' && (
        <div className="space-y-3 rounded-lg bg-life-50 p-3 dark:bg-life-700" data-jars-used>
          <Field label="Jars and lids used (optional)">
            <select aria-label="Jar size used" value={form.used_size} onChange={set('used_size')} className={`${inputClass} min-w-0`}>
              <option value="">None</option>
              {data.supplies.map((s) => <option key={s.id} value={s.size}>{s.size}</option>)}
            </select>
          </Field>
          {supply && (
            <>
              <div className="grid grid-cols-3 gap-2">
                {supply.jar && <Field label="Jars"><input type="number" inputMode="numeric" min="0" step="1" aria-label="Empty jars used" value={form.jars} placeholder={form.count} onChange={set('jars')} className={inputClass} /></Field>}
                {supply.lid && <Field label="Lids"><input type="number" inputMode="numeric" min="0" step="1" aria-label="Lids used" value={form.lids} placeholder={form.count} onChange={set('lids')} className={inputClass} /></Field>}
                {supply.ring && <Field label="Rings"><input type="number" inputMode="numeric" min="0" step="1" aria-label="Rings used" value={form.rings} placeholder={form.count} onChange={set('rings')} className={inputClass} /></Field>}
              </div>
              <p className="text-xs text-gray-600 dark:text-life-200">These come out of Things. When a jar is eaten, an empty jar and its ring go back. A lid is used up.</p>
            </>
          )}
        </div>
      )}
      <GearPick value={form.gear_id} onChange={(v) => setForm((f) => ({ ...f, gear_id: v }))} />
      <Field label="Where">
        <PlacePicker value={form.place_id} places={places} onPlaces={setPlaces} onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} />
      </Field>
      <Field label="Use by (optional)"><input type="date" value={form.use_by} onChange={set('use_by')} className={inputClass} /></Field>
      {quick.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Use by days you picked before">
          {quick.map((q) => <button key={q.days} type="button" onClick={() => setForm({ ...form, use_by: q.day })} aria-pressed={form.use_by === q.day} className={chip(form.use_by === q.day)}>{longDate(q.day)}</button>)}
        </div>
      )}
      <Field label="Note (optional)"><input value={form.note} onChange={set('note')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>Save</button></div>
    </form>
  );
}

/** Fix a logged batch. How many is not here: the jars are pantry food, so that is changed on the pantry line. */
function EditForm({ data, batch, onDone }) {
  const [form, setForm] = useState({ what: batch.what, method: batch.method, source: batch.source || '', made_on: batch.made_on, size: batch.size || '', note: batch.note || '', gear_id: batch.gear ? String(batch.gear.id) : '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const canning = data.canning.includes(form.method);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.put(`/api/kitchen/pantry/preserving/${batch.id}`, {
        what: form.what, method: form.method, source: canning && form.source ? form.source : null, made_on: form.made_on || null, size: form.size || null, note: form.note || null,
        gear_id: form.gear_id === '' ? null : Number(form.gear_id),
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save. Try again."));
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-edit-batch-form>
      <Field label="What *"><input required autoFocus value={form.what} onChange={set('what')} className={inputClass} /></Field>
      <Field label="Method *">
        <select required value={form.method} onChange={set('method')} className={`${inputClass} min-w-0`}>
          {data.methods.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </Field>
      {canning && (
        <>
          <Field label="Where's the recipe from?">
            <select value={form.source} onChange={set('source')} className={`${inputClass} min-w-0`}>
              <option value="">Pick one</option>
              {data.sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          {form.source === 'My own or family recipe' && <p data-own-recipe className="text-sm text-gray-800 dark:text-life-50">For canning, a tested recipe is what keeps jars safe.</p>}
        </>
      )}
      <Field label="Put up on"><input type="date" value={form.made_on} onChange={set('made_on')} className={inputClass} /></Field>
      <Field label="Size (optional)"><input value={form.size} onChange={set('size')} placeholder="e.g. pint" className={inputClass} /></Field>
      <Field label="Note (optional)"><input value={form.note} onChange={set('note')} className={inputClass} /></Field>
      <GearPick value={form.gear_id} onChange={(v) => setForm((f) => ({ ...f, gear_id: v }))} />
      <p className="text-xs text-gray-600 dark:text-life-200">To change how many are left, change it in the pantry.</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>Save</button></div>
    </form>
  );
}

function BatchCard({ b, adult, data, onMakeAgain, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState(b.next_year || '');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const save = async () => {
    setError('');
    try { await axios.post(`/api/kitchen/pantry/preserving/${b.id}/next-year`, { note }); setSaved(true); onChanged(); } catch (err) { setError(errorMessage(err, "Couldn't save. Try again.")); }
  };
  const remove = async () => {
    setError('');
    try { await axios.delete(`/api/kitchen/pantry/preserving/${b.id}`); onChanged(); } catch (err) { setSure(false); setError(errorMessage(err, "Couldn't delete it. Try again.")); }
  };
  return (
    <li data-batch-log className="space-y-2 rounded-lg bg-life-50 p-3 dark:bg-life-700">
      <div>
        <p className="font-semibold text-life-800 dark:text-life-50">{b.what}</p>
        <p className="text-xs text-gray-600 dark:text-life-200">{b.method} · {shortDate(b.made_on)}</p>
      </div>
      <p className="text-sm text-gray-800 dark:text-life-50">
        Made {plural(b.count, b.unit)}{b.size ? `, ${b.size}` : ''}. {b.left > 0 ? `${b.left} left.` : b.ended_on ? `None left. Ran out ${shortDate(b.ended_on)}.` : 'None left.'}
        {b.unsealed > 0 ? ` ${b.unsealed} didn't seal.` : ''}
      </p>
      {(b.jars_used > 0 || b.lids_used > 0 || b.rings_used > 0) && (
        <p className="text-xs text-gray-600 dark:text-life-200" data-supplies-used>
          {[b.jars_used > 0 && `${plural(b.jars_used, 'jar')}`, b.lids_used > 0 && `${plural(b.lids_used, 'lid')}`, b.rings_used > 0 && `${plural(b.rings_used, 'ring')}`].filter(Boolean).join(', ')} used{b.supply_size ? ` (${b.supply_size})` : ''}.
          {b.jars_back > 0 ? ` ${plural(b.jars_back, 'empty jar')} back in Things.` : ''}
        </p>
      )}
      {(b.source || b.gear || b.use_by || b.note) && (
        <p className="text-xs text-gray-600 dark:text-life-200">
          {[b.source && `Recipe: ${b.source}`, b.gear && `Made in: ${b.gear.name}`, b.use_by && `Use by ${longDate(b.use_by)}`, b.note].filter(Boolean).join('. ')}
        </p>
      )}
      {adult ? (
        <div className="space-y-2">
          <Field label="Put up more next year">
            <input value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} onBlur={() => { if (note !== (b.next_year || '')) save(); }} placeholder="A note for next time" className={inputClass} />
          </Field>
          {saved && <p className="text-xs text-gray-600 dark:text-life-200">Saved.</p>}
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          {sure ? (
            <div className="space-y-2" data-delete-batch>
              <p className="text-sm text-gray-800 dark:text-life-50">Delete this batch? The jars stay in your pantry. It goes to the trash for 30 days.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">Yes, delete it</button>
                <button type="button" onClick={() => setSure(false)} className={`${quietButtonClass} min-h-[44px]`}>Keep it</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onMakeAgain(b)} className={`${quietButtonClass} min-h-[44px]`}>Make again</button>
              <Link to={`/things/stickers?batch=${b.id}`} className={`${quietButtonClass} inline-flex min-h-[44px] items-center`}>Print labels</Link>
              <button type="button" onClick={() => setEditing(true)} className={`${quietButtonClass} min-h-[44px]`}>Edit</button>
              <button type="button" onClick={() => setSure(true)} className={`${quietButtonClass} min-h-[44px] !text-red-700 dark:!text-red-300`}>Delete</button>
            </div>
          )}
        </div>
      ) : b.next_year && <p className="text-sm text-gray-800 dark:text-life-50">Next year: {b.next_year}</p>}
      {editing && (
        <Modal title="Edit batch" onClose={() => setEditing(false)}>
          <EditForm data={data} batch={b} onDone={() => { setEditing(false); onChanged(); }} />
        </Modal>
      )}
    </li>
  );
}

const ROLES = [['jar', 'Empty jars'], ['lid', 'Lids'], ['ring', 'Rings']];

/** Set up a jar size: for empty jars, lids and rings, pick a thing you keep, make a new one with a count, or leave it out. */
function SizeForm({ onDone, onCancel }) {
  const things = useThings();
  const [size, setSize] = useState('');
  const [pick, setPick] = useState({ jar: 'new', lid: 'new', ring: '' });
  const [count, setCount] = useState({ jar: '', lid: '', ring: '' });
  const [low, setLow] = useState('');
  const [error, setError] = useState('');
  const choice = (role) => {
    if (pick[role] === '') return null;
    if (pick[role] === 'new') return { make: Number(count[role] || 0), low_at: role === 'lid' && low !== '' ? Number(low) : null };
    return { item_id: Number(pick[role]) };
  };
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try { await axios.post('/api/kitchen/pantry/preserving/supplies', { size, jar: choice('jar'), lid: choice('lid'), ring: choice('ring') }); onDone(); } catch (err) { setError(errorMessage(err, "Couldn't save. Try again.")); }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-size-form>
      <Field label="Size *"><input required value={size} onChange={(e) => setSize(e.target.value)} placeholder="e.g. pint" aria-label="Jar size" className={inputClass} /></Field>
      {ROLES.map(([role, label]) => (
        <div key={role} className="space-y-2">
          <Field label={label}>
            <select aria-label={`${label}: which thing`} value={pick[role]} onChange={(e) => setPick({ ...pick, [role]: e.target.value })} className={`${inputClass} min-w-0`}>
              <option value="">Don't count</option>
              <option value="new">Make a new thing</option>
              {things.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          {pick[role] === 'new' && <Field label={`How many ${label.toLowerCase()} do you have?`}><input type="number" inputMode="numeric" min="0" step="1" aria-label={`How many ${label.toLowerCase()} you have`} value={count[role]} onChange={(e) => setCount({ ...count, [role]: e.target.value })} className={inputClass} /></Field>}
          {role === 'lid' && pick.lid === 'new' && <Field label="Running low at (optional)"><input type="number" inputMode="numeric" min="0" step="1" aria-label="Lids running low at" value={low} onChange={(e) => setLow(e.target.value)} className={inputClass} /></Field>}
        </div>
      ))}
      <p className="text-xs text-gray-600 dark:text-life-200">These are things in Things. A new one goes under Kitchen tools and utensils.</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={`${quietButtonClass} min-h-[44px]`}>Cancel</button>
        <button type="submit" className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

/** The jar sizes you count, how many of each are left, and the offer to buy lids when they run low. Nothing shows until you set one up. */
function JarSupplies({ data, adult, onChanged }) {
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const supplies = data.supplies || [];
  const lowLids = supplies.filter((s) => s.lid?.low);
  const addLids = async (s) => {
    setError(''); setSaid('');
    try { await axios.post('/api/kitchen/grocery', { label: s.lid.name }); setSaid(`${s.lid.name} is on the grocery list.`); } catch (err) { setError(errorMessage(err, "Couldn't add it. Try again.")); }
  };
  const remove = async (s) => { try { await axios.delete(`/api/kitchen/pantry/preserving/supplies/${s.id}`); onChanged(); } catch (err) { setError(errorMessage(err, "Couldn't save. Try again.")); } };
  if (supplies.length === 0 && !adding) return adult ? <div><button type="button" onClick={() => setAdding(true)} className={`${quietButtonClass} min-h-[44px]`}>Count jars and lids</button></div> : null;
  const left = (t) => (t.quantity === null ? 'some' : t.quantity);
  return (
    <section className={`${cardClass} space-y-2`} aria-label="Jars and lids" data-jar-supplies>
      <h2 className="font-semibold text-life-800 dark:text-life-50">Jars and lids</h2>
      {supplies.length > 0 && (
        <ul className="space-y-1 text-sm text-gray-800 dark:text-life-50">
          {supplies.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-2" data-supply-size={s.size}>
              <span className="min-w-0 flex-1"><span className="font-medium">{s.size}:</span> {[s.jar && `${left(s.jar)} empty jars`, s.lid && `${left(s.lid)} lids`, s.ring && `${left(s.ring)} rings`].filter(Boolean).join(', ')}</span>
              {adult && <button type="button" onClick={() => remove(s)} aria-label={`Stop counting ${s.size}`} className="min-h-[44px] px-2 text-xs text-red-700 hover:underline dark:text-red-300">Stop counting</button>}
            </li>
          ))}
        </ul>
      )}
      {lowLids.map((s) => (
        <div key={s.id} className="space-y-2 rounded-lg bg-honey-100 p-3 text-sm text-honey-700" data-lids-low>
          <p>{s.size} lids are low: {left(s.lid)} left.</p>
          {adult && <button type="button" onClick={() => addLids(s)} className={`${quietButtonClass} min-h-[44px] bg-card`}>Add lids to the grocery list</button>}
        </div>
      ))}
      {said && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {adult && !adding && <button type="button" onClick={() => setAdding(true)} className={`${quietButtonClass} min-h-[44px]`}>Add a size</button>}
      {adult && adding && <SizeForm onCancel={() => setAdding(false)} onDone={() => { setAdding(false); onChanged(); }} />}
    </section>
  );
}

/** Every batch, grouped by year (newest first). */
export function BatchesView({ data, adult, onMakeAgain, onChanged }) {
  if (!data.batches.length) {
    return (
      <div className="space-y-4">
        <div className={`${cardClass} space-y-2 text-center text-sm text-gray-600 dark:text-life-100`}>
          <p>{adult ? 'Put up a batch to start the log. You will see what you made, how many are left and when they ran out.' : 'Nothing here yet. An adult can put up a batch.'}</p>
        </div>
        <JarSupplies data={data} adult={adult} onChanged={onChanged} />
      </div>
    );
  }
  const years = [...new Set(data.batches.map((b) => b.year))].sort((a, b) => b - a);
  return (
    <div className="space-y-4" data-batches-view>
      <JarSupplies data={data} adult={adult} onChanged={onChanged} />
      {years.map((y) => (
        <section key={y} className={`${cardClass} space-y-2`} aria-label={String(y)}>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{y}</h2>
          <ul className="space-y-2">
            {data.batches.filter((b) => b.year === y).map((b) => <BatchCard key={b.id} b={b} data={data} adult={adult} onMakeAgain={onMakeAgain} onChanged={onChanged} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The form in its sheet. */
export function PutUpSheet({ data, start, onClose, onDone }) {
  return (
    <Modal title="Put up a batch" onClose={onClose}>
      <PutUpForm data={data} start={start} onDone={onDone} />
    </Modal>
  );
}

/** What "Make again" fills in: the same food, method, recipe source, amount, size, place and note, for today. */
export const again = (b) => ({ what: b.what, method: b.method, source: b.source || '', count: String(b.count), unit: b.unit, size: b.size || '', note: b.note || '', place_id: b.place_id ?? '' });

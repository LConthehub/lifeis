import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import PlacePicker from './PlacePicker';
import { useSignInKind } from './signInKind';

/**
 * Canning and preserving, part 1. The jars are pantry food; this is the log of what was put up, and the morning question
 * about whether the jars sealed. Life Is gives no processing times and says nothing about how long food lasts.
 */

const toDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (day, n) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + n); return toDay(d); };
const shortDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const longDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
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

const BLANK = { what: '', method: '', source: '', made_on: '', count: '', unit: 'jar', size: '', note: '', use_by: '', place_id: '' };

/** Put up a batch. `start` fills the form (Make again). */
export function PutUpForm({ data, start, onDone }) {
  const [form, setForm] = useState({ ...BLANK, made_on: toDay(new Date()), ...start });
  const [places, setPlaces] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/things/places').then(({ data: d }) => setPlaces(d)).catch(() => {}); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const canning = data.canning.includes(form.method);
  const quick = (data.quick[form.method] || []).map((days) => ({ days, day: plusDays(form.made_on || toDay(new Date()), days) }));
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.post('/api/kitchen/pantry/preserving', {
        what: form.what, method: form.method, source: canning && form.source ? form.source : null, made_on: form.made_on || null, count: Number(form.count), unit: form.unit,
        size: form.size || null, note: form.note || null, use_by: form.use_by || null, place_id: form.place_id === '' ? null : form.place_id,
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
  const [form, setForm] = useState({ what: batch.what, method: batch.method, source: batch.source || '', made_on: batch.made_on, size: batch.size || '', note: batch.note || '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const canning = data.canning.includes(form.method);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.put(`/api/kitchen/pantry/preserving/${batch.id}`, {
        what: form.what, method: form.method, source: canning && form.source ? form.source : null, made_on: form.made_on || null, size: form.size || null, note: form.note || null,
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
      {(b.source || b.use_by || b.note) && (
        <p className="text-xs text-gray-600 dark:text-life-200">
          {[b.source && `Recipe: ${b.source}`, b.use_by && `Use by ${longDate(b.use_by)}`, b.note].filter(Boolean).join('. ')}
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

/** Every batch, grouped by year (newest first). */
export function BatchesView({ data, adult, onMakeAgain, onChanged }) {
  if (!data.batches.length) {
    return (
      <div className={`${cardClass} space-y-2 text-center text-sm text-gray-600 dark:text-life-100`}>
        <p>{adult ? 'Put up a batch to start the log. You will see what you made, how many are left and when they ran out.' : 'Nothing here yet. An adult can put up a batch.'}</p>
      </div>
    );
  }
  const years = [...new Set(data.batches.map((b) => b.year))].sort((a, b) => b - a);
  return (
    <div className="space-y-4" data-batches-view>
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

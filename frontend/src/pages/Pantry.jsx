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

const BLANK = { name: '', quantity: '', unit: '', place_id: '', expires_on: '', low_at: '' };
const NO_SPOT = 'No spot yet';

/** What's in the house, where, how much, and what's running out or going off. */
export default function Pantry() {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [closeAsks, setCloseAsks] = useState(0);   // the scan sheet's X was pressed; the sheet decides whether to ask first
  // A kid can look at the pantry and not change it, so nothing here asks them to.
  const adult = useSignInKind() === 'adult';
  const load = useCallback(() => { axios.get('/api/kitchen/pantry').then(({ data: d }) => setData(d)).catch(() => setData(false)); }, []);
  useEffect(() => { load(); }, [load]);
  if (data === false) return <p className="text-sm text-gray-600 dark:text-life-200">Your pantry couldn't be loaded. Try again in a moment.</p>;
  if (!data) return null;
  const shown = data.items.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  // By place, the place's full path as the heading; food with no place last.
  const groups = [...new Set(shown.map((p) => p.place || ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  const edit = (p) => setEditing({ ...BLANK, ...p, quantity: p.quantity ?? '', unit: p.unit || '', place_id: p.place_id ?? '',
    expires_on: p.expires_on || '', low_at: p.low_at ?? '' });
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
      {data.items.length > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find something" aria-label="Find in the pantry" className={`${inputClass} max-w-sm`} />}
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
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((path) => {
            const here = shown.filter((p) => (p.place || '') === path);
            return (
              <section key={path || 'none'} className={cardClass}>
                <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{path || NO_SPOT}</h2>
                <ul className="divide-y divide-life-50 dark:divide-life-700">
                  {here.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => edit(p)} className="flex w-full items-center gap-2 py-2 text-left">
                        <span className="flex-1 text-sm text-gray-800 dark:text-life-50">{p.name}</span>
                        {p.low && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">low</span>}
                        {p.days_left != null && p.days_left <= 3 && <span className="rounded bg-red-100 px-1.5 text-[11px] text-red-700">{p.days_left < 0 ? 'past its date' : p.days_left === 0 ? 'today' : `${p.days_left} days`}</span>}
                        <span className="text-sm text-gray-500 dark:text-life-300">{p.amount}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {scanning && (
        <Modal title="Scan to add to the pantry" onClose={() => setCloseAsks((n) => n + 1)}>
          <ScanToPantry onChanged={load} closeAsks={closeAsks} onClose={() => { setScanning(false); setCloseAsks(0); load(); }} />
        </Modal>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : 'Add to the pantry'} onClose={() => setEditing(null)}>
          <PantryForm item={editing} onDone={() => { setEditing(null); load(); }} />
        </Modal>
      )}
    </div>
  );
}

function PantryForm({ item, onDone }) {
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
        place_id: form.place_id === '' ? null : form.place_id, expires_on: form.expires_on || null, low_at: form.low_at === '' ? null : Number(form.low_at) });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save. Try again."));
    }
  };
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
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {form.id ? <button type="button" onClick={remove} className="min-h-[44px] px-2 text-sm text-red-700 hover:underline dark:text-red-300">Delete</button> : <span />}
        <button type="submit" className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Icon from '../components/Icon';
import ScanToPantry from '../components/ScanToPantry';
import AccessNote from '../components/AccessNote';
import UseItUp from '../components/UseItUp';
import { LeftoversSection } from '../components/Leftovers';
import Art from '../components/Art';
import { useSignInKind } from '../components/signInKind';
import PlacePicker from '../components/PlacePicker';
import { FoodDatalist, useFoodSuggestions } from '../components/FoodSuggestions';
import { TagPicker, TagWords, saveTags } from '../components/tags';
import { SnapChoice, SnapTag } from '../components/SnapTag';
import { LabelCheck, LastCheck, useAllergyStatus } from '../components/Allergies';
import FoodNumbers from '../components/FoodNumbers';
import { BatchesView, PutUpSheet, SealCheck, again, usePreserving } from '../components/Preserving';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, HowThisWorks, shortDay } from '../components/ui';
import { dateLocale, plural, t } from '../lang.js';
import { saidAmount } from '../saidThings.js';

const BLANK = { name: '', quantity: '', unit: '', place_id: '', expires_on: '', low_at: '', frozen_on: '' };
const dayWords = shortDay;
const NO_SPOT = 'No spot yet';
const toDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toDay(d); };
const lastPart = (path) => (path ? path.split(' › ').pop() : t('No spot yet'));
const dateChip = (left) => (left < 0 ? t('past its date') : left === 0 ? t('today') : left === 1 ? t('1 day') : t('{n} days', { n: left }));
const SHOW = 5;
const chip = (on) => `min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm ${on ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`;

/** What's in the house, where, how much, and what's running out or going off. */
export default function Pantry() {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);   // the id of the food whose batches are open
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [room, setRoom] = useState(null);         // a room chip, or null for all
  const [unnamed, setUnnamed] = useState(false);   // only the foods saved with a vague name
  const [toggled, setToggled] = useState({});     // spot path -> opened or folded by the person
  const [more, setMore] = useState(new Set());    // spots showing every food, not the first five
  const [closeAsks, setCloseAsks] = useState(0);   // the scan sheet's X was pressed; the sheet decides whether to ask first
  const [view, setView] = useState('food');         // 'food' or 'batches' (the canning and preserving log)
  const [putting, setPutting] = useState(null);     // the form to put up a batch: its starting answers, or null when closed
  const [log, loadLog] = usePreserving();
  // A kid can look at the pantry and not change it, so nothing here asks them to.
  const adult = useSignInKind() === 'adult';
  const load = useCallback(() => { axios.get('/api/kitchen/pantry').then(({ data: d }) => setData(d)).catch(() => setData(false)); }, []);
  useEffect(() => { load(); }, [load]);
  if (data === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("Your pantry couldn't be loaded. Try again in a moment.")}</p>;
  if (!data) return null;
  const word = q.trim().toLowerCase();
  const found = data.items.filter((p) => !word || p.name.toLowerCase().includes(word) || (p.place || '').toLowerCase().includes(word) || p.batches.some((b) => (b.place || '').toLowerCase().includes(word))
    || (p.tag_list || []).some((t) => t.path.toLowerCase().includes(word)));
  const unnamedCount = data.items.filter((p) => p.needs_name).length;
  const shown = unnamed && unnamedCount > 0 ? found.filter((p) => p.needs_name) : found;
  const edit = (p) => setEditing({ ...BLANK, ...p, quantity: p.quantity ?? '', unit: p.unit || '', place_id: p.place_id ?? '',
    expires_on: p.expires_on || '', low_at: p.low_at ?? '', frozen_on: p.frozen_on || '' });
  // Rooms are the first word of a path. Room chips only help once there are two or more.
  const roomOf = (p) => (p.place ? p.place.split(' › ')[0] : null);
  const rooms = [...new Set(shown.map(roomOf).filter(Boolean))].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
  const allRooms = new Set(data.items.map(roomOf).filter(Boolean));
  const inRoom = room && allRooms.has(room) ? shown.filter((p) => roomOf(p) === room) : shown;
  // By spot: its name as the heading and the rooms it is in small under it. Food with no spot comes last.
  const groups = [...new Set(inRoom.map((p) => p.place || ''))].sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.toLowerCase() < y.toLowerCase() ? -1 : 1))
    .map((path) => ({ path, items: inRoom.filter((p) => (p.place || '') === path) }));
  const isOpen = (g) => (g.path in toggled ? toggled[g.path]
    : Boolean(word) || groups.length <= 3 || g.items.some((p) => p.days_left != null && p.days_left <= 3));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Pantry')}</h1>
        <button type="button" onClick={() => { loadLog(); setView(view === 'batches' ? 'food' : 'batches'); }} aria-pressed={view === 'batches'} className={`${quietButtonClass} min-h-[44px]`}>{view === 'batches' ? t('Food') : t('Batches')}</button>
        {adult && log && <button type="button" onClick={() => setPutting({})} className={`${quietButtonClass} min-h-[44px]`}>{t('Put up a batch')}</button>}
        {adult && <button type="button" onClick={() => setScanning(true)} className={`${quietButtonClass} min-h-[44px]`}><Icon of="scan" /> {t('Scan to add')}</button>}
        {adult && <button type="button" onClick={() => setEditing({ ...BLANK })} className={`${buttonClass} min-h-[44px]`}>{t('+ Add')}</button>}
      </div>
      {(data.low.length > 0 || data.expiring.length > 0) && (
        <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">
          {data.low.length > 0 && <>{t('Running low: {foods}.', { foods: data.low.join(', ') })} </>}
          {data.expiring.length > 0 && <>{t('Check the dates: {foods}.', { foods: data.expiring.join(', ') })}</>}
        </p>
      )}
      {log && <SealCheck seals={log.seals} onChanged={() => { loadLog(); load(); }} />}
      {view === 'batches' && <AccessNote show kitchen pathname="batches" />}
      {view === 'batches' && log && <BatchesView data={log} adult={adult} onMakeAgain={(b) => setPutting(again(b))} onChanged={loadLog} />}
      {view === 'food' && <LeftoversSection adult={adult} onChanged={load} />}
      {view === 'food' && <UseItUp key={data.items.map((p) => `${p.id}${p.expires_on}`).join()} />}
      {view === 'batches' ? null : data.items.length === 0 ? (
        <div className={`${cardClass} space-y-2 text-sm text-gray-600 dark:text-life-100`}>
          <Art slot="empty" className="mx-auto block h-12 w-12" />
          {adult ? (
            <>
              <p className="text-center">{t("Add what you have, so you can see what's running low.")}</p>
              <HowThisWorks>
                <p>{t('You can also add food when you check it off your grocery list.')}</p>
                <p>{t("Set a low amount to see when you're running out. Add a use-by date to see it when it's close.")}</p>
                <p>{t("If you have some but don't know how much, leave the amount empty.")}</p>
              </HowThisWorks>
            </>
          ) : <p className="text-center">{t('Nothing here yet. An adult can add food.')}</p>}
        </div>
      ) : (
        <section className={`${cardClass} space-y-2`}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Find food')} aria-label={t('Find in the pantry')} className={`${inputClass} min-h-[44px]`} />
          {unnamedCount > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('Names')}>
              <button type="button" onClick={() => setUnnamed(!unnamed)} aria-pressed={unnamed} className={chip(unnamed)}>{t('Needs a name')} {unnamedCount}</button>
            </div>
          )}
          {allRooms.size >= 2 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('Rooms')}>
              <button type="button" onClick={() => setRoom(null)} aria-pressed={!room} className={chip(!room)}>{t('All')} {found.length}</button>
              {rooms.map((r) => <button key={r} type="button" onClick={() => setRoom(r)} aria-pressed={room === r} className={chip(room === r)}>{r} {found.filter((p) => roomOf(p) === r).length}</button>)}
            </div>
          )}
          {groups.length === 0 && <p className="py-2 text-sm text-gray-500 dark:text-life-300">{t('Nothing matches that.')}</p>}
          <div className="divide-y divide-life-100 dark:divide-life-700">
            {groups.map((g) => {
              const open = isOpen(g);
              const name = g.path ? g.path.split(' › ').pop() : NO_SPOT;
              const shownName = g.path ? name : t('No spot yet');
              const up = g.path.includes(' › ') ? g.path.split(' › ').slice(0, -1).join(' › ') : '';
              const list = open ? (more.has(g.path) ? g.items : g.items.slice(0, SHOW)) : [];
              return (
                <div key={g.path || 'none'} data-spot={name}>
                  <h2>
                    <button type="button" aria-expanded={open} onClick={() => setToggled({ ...toggled, [g.path]: !open })} className="flex min-h-[52px] w-full items-center gap-2 py-1.5 text-left">
                      <span aria-hidden="true" className="w-4 text-center text-xs text-gray-500 dark:text-life-300">{open ? '▾' : '▸'}</span>
                      <span className="flex-1">
                        <span className="block font-semibold text-life-800 dark:text-life-50">{shownName}</span>
                        {up && <span className="block text-xs font-normal text-gray-500 dark:text-life-300">{up}</span>}
                      </span>
                      <span className="text-sm font-normal text-gray-500 dark:text-life-300">{g.items.length}</span>
                    </button>
                  </h2>
                  {open && (
                    <ul>
                      {list.map((p) => (
                        <li key={p.id}>
                          <button type="button" onClick={() => setViewing(p.id)} className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2 py-2 pl-6 text-left">
                            <span className="flex min-w-0 flex-1 flex-col gap-1"><span className="text-sm text-gray-800 dark:text-life-50">{p.name}</span><TagWords tags={p.tag_list} /></span>
                            {data.snap_on && <SnapTag snap={p.snap} />}
                            {p.needs_name && <span data-needs-name className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('needs a name')}</span>}
                            {p.low && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('low')}</span>}
                            {p.days_left != null && p.days_left <= 3 && <span className="rounded bg-red-100 px-1.5 text-[11px] text-red-700">{dateChip(p.days_left)}</span>}
                            <span className="text-sm text-gray-500 dark:text-life-300">{saidAmount(p.amount)}</span>
                            {p.split && <span data-batches className="basis-full text-xs text-gray-600 dark:text-life-200">{spotsWords(p)}</span>}
                            {p.expires_on && p.days_left > 3 && <span data-use-by className="basis-full text-xs text-gray-500 dark:text-life-300">{t('Use by {day}', { day: dayWords(p.expires_on) })}</span>}
                            {p.in_freezer && p.frozen_on && !p.split && <span className="basis-full text-xs text-gray-500 dark:text-life-300">{t('Frozen {day}', { day: dayWords(p.frozen_on) })}</span>}
                          </button>
                        </li>
                      ))}
                      {g.items.length > SHOW && !more.has(g.path) && (
                        <li><button type="button" onClick={() => setMore(new Set([...more, g.path]))} className="min-h-[44px] pl-6 text-sm font-semibold text-life-700 dark:text-life-100">{t('Show {n} more', { n: g.items.length - SHOW })}</button></li>
                      )}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {putting && log && <PutUpSheet data={log} start={putting} onClose={() => setPutting(null)} onDone={() => { setPutting(null); setView('batches'); loadLog(); load(); }} />}
      {scanning && (
        <Modal title={t('Scan to add to the pantry')} onClose={() => setCloseAsks((n) => n + 1)}>
          <ScanToPantry onChanged={load} closeAsks={closeAsks} onClose={() => { setScanning(false); setCloseAsks(0); load(); }} />
        </Modal>
      )}
      {viewing !== null && data.items.find((p) => p.id === viewing) && (
        <Modal title={data.items.find((p) => p.id === viewing).name} onClose={() => setViewing(null)}>
          <FoodView item={data.items.find((p) => p.id === viewing)} fridges={data.fridges || []} adult={adult} onChanged={load}
            onEdit={() => { const p = data.items.find((x) => x.id === viewing); setViewing(null); edit(p); }} />
        </Modal>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : t('Add to the pantry')} onClose={() => setEditing(null)}>
          <PantryForm item={editing} adult={adult} snapOn={Boolean(data.snap_on)} onDone={() => { setEditing(null); load(); }} />
        </Modal>
      )}
    </div>
  );
}

/** "In 2 places", or "2 batches" when they are all in one place. */
function spotsWords(p) {
  const spots = new Set(p.batches.map((b) => b.place || ''));
  return spots.size > 1 ? t('In {n} places', { n: spots.size }) : plural(p.batches.length, '{n} batch', '{n} batches');
}

function PantryForm({ item, adult, snapOn, onDone }) {
  const [form, setForm] = useState(item);
  const [snapFix, setSnapFix] = useState(item.snap_fix || '');
  const [tags, setTags] = useState(item.tag_list || []);
  const [error, setError] = useState('');
  const [places, setPlaces] = useState([]);
  useEffect(() => { axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {}); }, []);
  const suggested = useFoodSuggestions(form.id ? '' : form.name);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      let name = form.name.trim();
      // A food saved to name later: a new name here names the food itself, and clears "needs a name".
      if (item.needs_name && name && name !== item.name) await axios.put(`/api/kitchen/ingredients/${item.ingredient_id}`, { name });
      else name = form.name;
      const { data } = await axios.put('/api/kitchen/pantry', { name, quantity: form.quantity === '' ? null : Number(form.quantity), unit: form.unit || null,
        ...(form.split ? {} : { place_id: form.place_id === '' ? null : form.place_id, expires_on: form.expires_on || null, frozen_on: form.frozen_on || null }),
        low_at: form.low_at === '' ? null : Number(form.low_at) });
      // Tags go on the food itself, so the same food on the grocery list and in recipes carries them too.
      if (adult && (tags.length > 0 || (item.tag_list || []).length > 0)) await saveTags('food', data.ingredient_id, tags);
      if (adult && snapOn && snapFix !== (item.snap_fix || '')) await axios.put(`/api/shopping/snap-food/${data.ingredient_id}`, { fix: snapFix || null });
      onDone();
    } catch (err) {
      setError(errorMessage(err, t("Couldn't save. Try again.")));
    }
  };
  const remove = async () => {
    setError('');
    try { await axios.delete(`/api/kitchen/pantry/${form.id}`); onDone(); } catch (err) { setError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Name *')}><input required autoFocus={!form.id} readOnly={!!form.id && !item.needs_name} value={form.name} onChange={set('name')} list="food-names" placeholder={t('e.g. Flour')} className={inputClass} /></Field>
      <FoodDatalist id="food-names" names={suggested} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('How much (optional)')}><input type="number" min="0" step="any" value={form.quantity} onChange={set('quantity')} className={inputClass} /></Field>
        <Field label={t('Unit')}><input list="pantry-units" value={form.unit} onChange={set('unit')} placeholder={t('g, lb, cup, can…')} className={inputClass} /></Field>
      </div>
      <datalist id="pantry-units">{['g', 'kg', 'oz', 'lb', 'ml', 'l', 'cup', 'tbsp', 'tsp', 'can', 'jar', 'bag', 'box', 'package'].map((u) => <option key={u} value={u} />)}</datalist>
      {form.split ? (
        <p className="rounded-lg bg-life-50 p-3 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50">{t('This food is in {n} batches. Place and dates are set on each batch.', { n: form.batches.length })}</p>
      ) : (
        <>
          <Field label={t('Where')}>
            <PlacePicker value={form.place_id} places={places} onPlaces={setPlaces} onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Use by')}><input type="date" value={form.expires_on} onChange={set('expires_on')} className={inputClass} /></Field>
            <Field label={t('Low at')}><input type="number" min="0" step="any" value={form.low_at} onChange={set('low_at')} className={inputClass} /></Field>
          </div>
          <Field label={t('Frozen on')}><input type="date" value={form.frozen_on} onChange={set('frozen_on')} className={inputClass} /></Field>
        </>
      )}
      {form.split && <Field label={t('Low at')}><input type="number" min="0" step="any" value={form.low_at} onChange={set('low_at')} className={inputClass} /></Field>}
      {adult && <TagPicker value={tags} onChange={setTags} />}
      {adult && snapOn && form.id && <SnapChoice name="pantry-snap-fix" value={snapFix} now={item.snap} onChange={setSnapFix} />}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {form.id ? <button type="button" onClick={remove} className="min-h-[44px] px-2 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete')}</button> : <span />}
        <button type="submit" className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

const smallButton = `${quietButtonClass} min-h-[44px]`;

/** One food, each batch of it and where it is, with Split, Move, Opened and Change for each. */
function FoodView({ item, fridges, adult, onChanged, onEdit }) {
  const [act, setAct] = useState(null);   // { kind: 'split' | 'move' | 'opened' | 'change', batch }
  const [error, setError] = useState('');
  const [allergy, loadAllergy] = useAllergyStatus();
  const [numbers, setNumbers] = useState(false);
  const send = async (path, body) => {
    setError('');
    try { await axios.post(`/api/kitchen/pantry/${item.id}/${path}`, body); setAct(null); onChanged(); } catch (err) { setError(errorMessage(err, t("Couldn't save. Try again."))); }
  };
  if (numbers) return <Sheet title={t('Nutrition')} back={() => setNumbers(false)}><FoodNumbers ingredientId={item.ingredient_id} name={item.name} adult={adult} /></Sheet>;
  if (act) {
    const props = { item, batch: act.batch, fridges, send, error, back: () => { setAct(null); setError(''); } };
    return act.kind === 'split' ? <SplitForm {...props} /> : act.kind === 'move' ? <MoveForm {...props} /> : act.kind === 'opened' ? <OpenedForm {...props} /> : <ChangeForm {...props} />;
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-200">{item.split ? t('{amount} in {n} batches.', { amount: saidAmount(item.amount), n: item.batches.length }) : item.amount === 'some' ? t('You have some.') : `${saidAmount(item.amount)}.`}</p>
      <ul className="space-y-2">
        {item.batches.map((b) => (
          <li key={b.id} data-batch className="space-y-1 rounded-lg bg-life-50 p-3 dark:bg-life-700">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-life-800 dark:text-life-50">{saidAmount(b.amount)}</span>
              <span className="text-sm text-gray-700 dark:text-life-100">{b.place ? t('in {place}', { place: b.place }) : t('No spot yet')}</span>
            </p>
            <p className="text-xs text-gray-600 dark:text-life-200">
              {b.thawed_on ? `${t('Thawing since {day}.', { day: dayWords(b.thawed_on) })} ` : b.in_freezer && b.frozen_on ? `${t('Frozen {day}.', { day: dayWords(b.frozen_on) })} ` : ''}
              {b.opened_on ? `${t('Opened {day}.', { day: dayWords(b.opened_on) })} ` : ''}
              {b.expires_on ? (b.days_left != null && b.days_left <= 3 ? t('Use by {day} ({when}).', { day: dayWords(b.expires_on), when: dateChip(b.days_left) }) : t('Use by {day}.', { day: dayWords(b.expires_on) })) : ''}
            </p>
            {adult && (
              <div className="flex flex-wrap gap-2 pt-1">
                {b.quantity !== null && b.quantity > 1 && <button type="button" onClick={() => setAct({ kind: 'split', batch: b })} className={smallButton}>{t('Split')}</button>}
                <button type="button" onClick={() => setAct({ kind: 'move', batch: b })} className={smallButton}>{t('Move')}</button>
                {!b.opened_on && <button type="button" onClick={() => setAct({ kind: 'opened', batch: b })} className={smallButton}>{t('Opened')}</button>}
                <button type="button" onClick={() => setAct({ kind: 'change', batch: b })} className={smallButton}>{t('Change')}</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {adult ? <LabelCheck ingredientId={item.ingredient_id} status={allergy} onChecked={loadAllergy} /> : <LastCheck check={allergy.foods.find((f) => f.ingredient_id === item.ingredient_id)} />}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setNumbers(true)} className={smallButton} data-food-numbers-open>{t('Nutrition')}</button>
        {adult && <button type="button" onClick={onEdit} className={smallButton}>{t('Edit food')}</button>}
      </div>
    </div>
  );
}

const batchName = (item, batch) => (batch.place ? t('{amount} in {place}', { amount: saidAmount(batch.amount), place: lastPart(batch.place) }) : saidAmount(batch.amount));

function Sheet({ title, sub, back, error, children }) {
  return (
    <div className="space-y-3">
      <button type="button" onClick={back} className="min-h-[44px] text-sm font-semibold text-life-700 dark:text-life-100">‹ {t('Back')}</button>
      <div>
        <h3 className="font-semibold text-life-800 dark:text-life-50">{title}</h3>
        {sub && <p className="text-sm text-gray-600 dark:text-life-200">{sub}</p>}
      </div>
      {children}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}

function HowMany({ batch, value, onChange, label }) {
  if (batch.quantity === null) return null;
  return (
    <Field label={label}>
      <input type="number" inputMode="decimal" min="0" step="any" max={batch.quantity} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} min-h-[44px]`} />
    </Field>
  );
}

function SplitForm({ item, batch, send, error, back }) {
  const [many, setMany] = useState('1');
  return (
    <Sheet title={t('Split')} sub={t('Make a new batch from {what}. It starts with the same place and dates.', { what: batchName(item, batch) })} back={back} error={error}>
      <HowMany batch={batch} value={many} onChange={setMany} label={t('How many in the new batch')} />
      <button type="button" disabled={!(Number(many) > 0 && Number(many) < batch.quantity)} onClick={() => send('split', { batch_id: batch.id, quantity: Number(many) })} className={`${buttonClass} min-h-[44px] disabled:opacity-50`}>{t('Split')}</button>
    </Sheet>
  );
}

function MoveForm({ item, batch, fridges, send, error, back }) {
  const [many, setMany] = useState(batch.quantity !== null ? String(batch.quantity) : '');
  const [place, setPlace] = useState('');
  const [typed, setTyped] = useState(null);   // words typed that fit no one spot yet: Move waits for them
  const [places, setPlaces] = useState([]);
  useEffect(() => { axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {}); }, []);
  const target = places.find((p) => p.id === place);
  const toFridge = batch.in_freezer && target && /fridge|refrigerator/i.test(target.path || target.name);
  const useBy = toFridge && item.thaw_days ? dayWords(inDays(item.thaw_days)) : '';
  return (
    <Sheet title={t('Move')} sub={t('From {what}. The part you move becomes its own batch.', { what: batchName(item, batch) })} back={back} error={error}>
      <HowMany batch={batch} value={many} onChange={setMany} label={t('How many to move')} />
      <Field label={t('To')}>
        <PlacePicker value={place} places={places} onPlaces={setPlaces} onChange={(id) => setPlace(id)} onPending={setTyped} />
      </Field>
      {batch.in_freezer && fridges.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {fridges.map((f) => <button key={f.id} type="button" onClick={() => setPlace(f.id)} aria-pressed={place === f.id} className={chip(place === f.id)}>{f.path.split(' › ').pop()}</button>)}
        </div>
      )}
      {toFridge && <p data-thaw-says className="text-sm text-gray-800 dark:text-life-50">{t('It starts to thaw.')} {useBy ? t('Use by {day}.', { day: useBy }) : t('No use-by is set. You can type one after.')}</p>}
      <button type="button" disabled={typeof place !== 'number' || !!typed || (batch.quantity !== null && !(Number(many) > 0))}
        onClick={() => send('move', { batch_id: batch.id, place_id: place, ...(batch.quantity !== null && Number(many) < batch.quantity ? { quantity: Number(many) } : {}) })}
        className={`${buttonClass} min-h-[44px] disabled:opacity-50`}>{t('Move')}</button>
    </Sheet>
  );
}

function OpenedForm({ item, batch, send, error, back }) {
  // The suggestion: the listed days from today, or the printed day when that comes first.
  const days = item.open_days;
  const printed = batch.expires_on;
  const suggestion = days ? [inDays(days), printed].filter(Boolean).sort()[0] : '';
  const [many, setMany] = useState(batch.quantity !== null && batch.quantity > 1 ? '1' : batch.quantity !== null ? String(batch.quantity) : '');
  const [day, setDay] = useState(suggestion || printed || '');
  return (
    <Sheet title={t('Opened')} sub={`${batchName(item, batch)}.`} back={back} error={error}>
      {batch.quantity !== null && batch.quantity > 1 && <HowMany batch={batch} value={many} onChange={setMany} label={t('How many you opened')} />}
      <Field label={t('Use by')}><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={`${inputClass} min-h-[44px]`} /></Field>
      <p data-suggestion className="text-sm text-gray-600 dark:text-life-200">
        {days ? plural(days, 'Suggested: {n} day after opening. You can change it.', 'Suggested: {n} days after opening. You can change it.', { n: days }) : t('No suggestion for this food. Type a date if you want one.')}
      </p>
      <button type="button" disabled={batch.quantity !== null && batch.quantity > 1 && !(Number(many) > 0 && Number(many) <= batch.quantity)}
        onClick={() => send('opened', { batch_id: batch.id, expires_on: day || null, ...(batch.quantity !== null && Number(many) < batch.quantity ? { quantity: Number(many) } : {}) })}
        className={`${buttonClass} min-h-[44px] disabled:opacity-50`}>{t('Mark opened')}</button>
    </Sheet>
  );
}

function ChangeForm({ item, batch, send, error, back }) {
  const [many, setMany] = useState(batch.quantity !== null ? String(batch.quantity) : '');
  const [day, setDay] = useState(batch.expires_on || '');
  return (
    <Sheet title={t('Change')} sub={t('This batch only: {what}.', { what: batchName(item, batch) })} back={back} error={error}>
      {batch.quantity !== null && (
        <Field label={t('How much')}>
          <input type="number" inputMode="decimal" min="0" step="any" value={many} onChange={(e) => setMany(e.target.value)} className={`${inputClass} min-h-[44px]`} />
        </Field>
      )}
      <Field label={t('Use by')}><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={`${inputClass} min-h-[44px]`} /></Field>
      {batch.quantity !== null && <p className="text-sm text-gray-600 dark:text-life-200">{t('Set the amount to 0 to take this batch off.')}</p>}
      <button type="button" onClick={() => send('batch', { batch_id: batch.id, ...(batch.quantity !== null && many !== '' ? { quantity: Number(many) } : {}), expires_on: day || null })} className={`${buttonClass} min-h-[44px]`}>{t('Save')}</button>
    </Sheet>
  );
}

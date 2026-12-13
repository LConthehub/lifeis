import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon, { Dots, Mark } from '../components/Icon';
import axios from 'axios';
import Modal, { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, MoreTools } from '../components/ui';
import { Long, ScanSticker } from './Places';
import { countWords, placeCounts } from '../placeCounts';
import PlacePicker from '../components/PlacePicker';
import { kindChoices, useProjectKinds } from '../projectKinds';
import { KindPicker } from '../components/ListPicker';
import { AnswerText, SafeForFields, readSafeQuestion, safeToSend, startSafe, unreadableTemp, useInMessage } from '../components/SafeFor';
import { money } from '../components/Records';
import { DonateTag, DonatePile, DonatedList, waitingToDonate } from '../components/DonatePile';
import { BulkBar, PickBox, SelectButton, TagChips, TagFilter, TagPicker, saveTags, useSelecting } from '../components/tags';
import { dateLocale } from '../lang.js';
// The headings kinds sit under come with each kind (its `group`), in the order of the shared list (GET /api/things/catalog).
const OTHER = 'Other';

const TYPES = [['text', 'Text'], ['number', 'A number'], ['choice', 'A choice from a list'], ['yesno', 'Yes or no'], ['date', 'A date'], ['link', 'A link']];
const typeName = (type) => (TYPES.find(([id]) => id === type) || ['', type])[1];
/** How a thing went, in words: "Sold · Mar 1, 2046 · to a neighbor · $50.00". */
const HOW_GONE = { sold: 'Sold', given: 'Given away', thrown: 'Thrown out', stolen: 'Stolen' };
export const goneText = (g) => [HOW_GONE[g.how] ?? g.how, new Date(`${g.on}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
  g.to && `to ${g.to}`, g.cents != null && money(g.cents)].filter(Boolean).join(' · ');
const commaList = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

/** How a field's value reads in a list: "Yes", "45 min", "Flax". */
function shown(field, value) {
  if (value === undefined || value === null || value === '') return '';
  if (field.type === 'yesno') return value ? field.name : `not ${field.name.toLowerCase()}`;
  if (field.type === 'number') return `${value}${field.unit ? ` ${field.unit}` : ''}`;
  return String(value);
}

/** Guns and ammunition other people chose to share with this person: to look at, never to change. */
function SharedWithYou({ shared }) {
  if (shared.length === 0) return null;
  return (
    <section className={cardClass} aria-label="Shared with you" data-shared>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">Shared with you</h2>
      <ul className="divide-y divide-life-50 dark:divide-life-700">
        {shared.map((t) => (
          <li key={t.id}><Link to={`/things/shared/${t.id}`} className="flex min-h-[44px] items-center gap-2 py-2 text-sm text-gray-800 hover:underline dark:text-life-50">
            <span className="flex-1">{t.name}<span className="block text-xs text-gray-500 dark:text-life-300">{t.kind} · from {t.owner}</span></span><span className="text-sm text-gray-500 dark:text-life-300">{t.amount}</span>
          </Link></li>
        ))}
      </ul>
    </section>
  );
}

/** Everything you keep: by kind, found by a word, with where it is and how much is free. */
export default function Things() {
  const [kinds, setKinds] = useState(null);
  const [places, setPlaces] = useState([]);
  const [items, setItems] = useState([]);
  const [order, setOrder] = useState([]);   // the group headings, in the order of the shared list
  const [group, setGroup] = useState(null);
  const [kind, setKind] = useState(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [onlyUnnamed, setOnlyUnnamed] = useState(false);   // only the things saved with a vague name
  const [view, setView] = useState(null);   // null, 'donate' (the To donate list) or 'donated' (the Donated list)
  const [showGone, setShowGone] = useState(false);   // the "No longer have" list: sold, given away, thrown out, stolen
  const [showCollection, setShowCollection] = useState(false);   // the Collection chip: physical discs, records, books and cartridges as rows
  const [collection, setCollection] = useState({ copies: [], total: { copies: 0, worth_cents: 0, price_cents: 0 } });
  const sel = useSelecting();
  const navigate = useNavigate();
  const [shared, setShared] = useState([]);   // guns and ammunition other people chose to share with this person
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => {
    axios.get('/api/things/shared').then(({ data }) => setShared(data)).catch(() => setShared([]));
    axios.get('/api/things/kinds').then(({ data }) => setKinds(data)).catch(() => setKinds([]));
    axios.get('/api/things/catalog').then(({ data }) => setOrder(data.groups.map((g) => g.name))).catch(() => {});
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {});
    axios.get('/api/things/collection').then(({ data }) => setCollection(data)).catch(() => {});
    axios.get('/api/things/items', { params: { tag: tag || undefined, gone: showGone ? 1 : undefined, guarded: 1 } }).then(({ data }) => setItems(data)).catch(() => setItems([]));
  }, [tag, showGone]);
  useEffect(() => { load(); }, [load]);
  if (!kinds) return null;

  // Nothing kept yet: the first step, and why. The add button opens the form with the kind picker.
  if (kinds.every((k) => k.items === 0) && items.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">Things</h1>
          <Link to="/things/kinds" className="inline-flex min-h-11 items-center px-1 text-sm text-life-600 underline dark:text-life-200">Manage kinds</Link>
          <button type="button" onClick={() => setEditing({ kind_id: null })} className={buttonClass}>+ Add</button>
        </div>
        <SharedWithYou shared={shared} />
        <div className={cardClass}>
          <p className="text-sm text-gray-700 dark:text-life-100">Add the first thing you keep. Then you can find it, and say where it is.</p>
        </div>
        <p className="text-sm text-gray-600 dark:text-life-100">Have a list somewhere else? Bring it in under <Link to="/settings/data#homebox-in" className="inline-flex min-h-11 items-center underline">Settings, Your data</Link>.</p>
        {editing && (
          <Modal title="Add a thing" onClose={() => setEditing(null)}>
            <ItemForm item={editing} kinds={kinds} places={places} onPlaces={setPlaces} onDone={(saved) => { setEditing(null); load(); if (saved?.guard === 'firearm') navigate(`/things/${saved.id}`); }} />
          </Modal>
        )}
      </div>
    );
  }

  // Kinds are filed under a few plain headings, worked out here from their names (the database doesn't keep which set a kind came from).
  const groupOf = (k) => k.group ?? OTHER;
  const groupNames = [...order, OTHER].filter((g) => kinds.some((k) => groupOf(k) === g));
  const grouped = groupNames.length > 1;
  const chosenGroup = grouped && groupNames.includes(group) ? group : null;
  const inGroup = kinds.filter((k) => chosenGroup === null || groupOf(k) === chosenGroup);
  const chosenKind = kind !== null && inGroup.some((k) => k.id === kind) ? kind : null;
  const pickGroup = (g) => { setGroup(g); setKind(null); };

  const safeAsk = readSafeQuestion(q);
  const word = q.trim().toLowerCase();
  const matches = (item) => !word || [item.name, item.note, item.place, item.asset_no, ...Object.values(item.values), ...(item.own_fields || []).flatMap((f) => [f.name, f.value])].some((v) => String(v ?? '').toLowerCase().includes(word));
  const shownItems = items.filter((i) => (chosenKind === null || i.kind_id === chosenKind) && inGroup.some((k) => k.id === i.kind_id) && matches(i) && (!onlyUnnamed || i.needs_name));
  const donateCount = items.filter(waitingToDonate).length;
  const unnamedCount = items.filter((i) => i.needs_name && !i.gone).length;
  // The Collection chip: with it on, the physical copies are rows among the things and are counted in the totals. Off: nothing changes.
  const copyRows = collection.copies.filter((c) => !word || [c.title, c.format, c.place, c.type].some((v) => String(v ?? '').toLowerCase().includes(word)));
  const copiesOn = showCollection ? collection.total.copies : 0;
  const copiesShown = showCollection && chosenKind === null && chosenGroup === null ? copyRows : [];
  // "microwave safe" finds only what was answered Yes; "not microwave safe" only what was answered No. Not sure is never either.
  const safeFound = safeAsk ? items.filter((i) => !i.gone && !i.guard && i.safe_for_on && i.safe_for?.some((a) => a.use === safeAsk.use && a.answer === safeAsk.answer)) : [];
  const low = items.filter((i) => i.low && !i.gone).map((i) => i.name);
  const chip = (on) => `min-h-[44px] rounded-full px-4 py-2 text-sm ${on ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`;
  // Kinds are one drop-down, not a row of chips, so they take one line on a phone.
  const kindSelect = (list, label, all, ariaLabel = 'Show') => (
    <select value={chosenKind === null ? '' : String(chosenKind)} aria-label={ariaLabel}
      onChange={(e) => { const k = list.find((x) => String(x.id) === e.target.value); setKind(k ? k.id : null); }}
      className={`${inputClass} min-h-11 !w-auto max-w-full`}>
      <option value="">{all} ({list.reduce((n, k) => n + k.items, 0) + (list === kinds ? copiesOn : 0)})</option>
      {list.filter((k) => k.items > 0 || !k.ready || k.id === chosenKind).map((k) => <option key={k.id} value={String(k.id)}>{k.name} ({k.items})</option>)}
    </select>
  );
  // The cards for the kinds in one list, each under its own heading (one level below the group's, when there is one).
  const cards = (list, Heading) => (
    <div className="grid gap-3 md:grid-cols-2">
      {list.map((k) => {
        const here = shownItems.filter((i) => i.kind_id === k.id);
        if (here.length === 0) return null;
        return (
          <section key={k.id} className={cardClass}>
            <Heading className="mb-1 font-semibold text-life-800 dark:text-life-50">{k.icon && <><Mark of={k.icon} />{' '}</>}{k.name}</Heading>
            {k.guard && <p className="mb-1 text-xs text-gray-500 dark:text-life-300" data-private>Private to you. Only people you pick can see these.</p>}
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {here.map((item) => {
                const details = k.fields.filter((f) => !item.hidden_fields?.includes(f.id)).map((f) => shown(f, item.values[f.id])).filter(Boolean).slice(0, 4);
                return (
                  <li key={item.id} className="flex items-start">
                    <PickBox sel={sel} id={item.id} name={item.name} />
                    <div className="min-w-0 flex-1">
                    <Link to={`/things/${item.id}`} className="flex w-full items-start gap-2 py-2 text-left">
                      <span className="flex-1">
                        <span className="block text-sm text-gray-800 dark:text-life-50">{item.name}</span>
                        {(details.length > 0 || item.place) && (
                          <span className="block text-xs text-gray-500 dark:text-life-300"><Dots parts={[...details, item.place && <><Icon of="place" /> {item.place}</>]} /></span>
                        )}
                        {waitingToDonate(item) && <span className="mt-0.5 block"><DonateTag item={item} /></span>}
                        {item.gone && <span className="block text-xs text-honey-700">{goneText(item.gone)}</span>}
                        {item.set_aside > 0 && <span className="block text-xs text-life-600 dark:text-life-200">{item.set_aside} {item.unit || ''} set aside for projects</span>}
                      </span>
                      {item.needs_name && <span data-needs-name className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">needs a name</span>}
                      {item.low && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">low</span>}
                      <span className="text-sm text-gray-500 dark:text-life-300">{item.amount}</span>
                    </Link>
                    <TagChips tags={item.tag_list} className="pb-2" />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
  const groupsShown = groupNames.filter((g) => chosenGroup === null || g === chosenGroup)
    .map((g) => ({ name: g, kinds: kinds.filter((k) => groupOf(k) === g && (chosenKind === null || k.id === chosenKind)) }))
    .map((g) => ({ ...g, count: shownItems.filter((i) => g.kinds.some((k) => k.id === i.kind_id)).length }))
    .filter((g) => g.count > 0);
  const groupItems = (g) => items.filter((i) => kinds.some((k) => k.id === i.kind_id && groupOf(k) === g)).length;
  const kindsOfChosen = chosenGroup ? kinds.filter((k) => groupOf(k) === chosenGroup) : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">Things</h1>
        <button type="button" onClick={() => setEditing({ kind_id: chosenKind })} className={buttonClass}>+ Add</button>
      </div>
      <SharedWithYou shared={shared} />
      {low.length > 0 && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">Running low: {low.join(', ')}.</p>}
      {grouped ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Part of the house or hobby">
          {/* A heading with nothing in it yet stays out of the list (unless it is the one picked), so a long list of
              interests does not fill it with zeros. Its kinds are still in the Add form. */}
          <select value={chosenGroup ?? ''} onChange={(e) => pickGroup(e.target.value || null)} aria-label="Show" className={`${inputClass} min-h-11 !w-auto max-w-full`}>
            <option value="">Everything ({items.length + copiesOn})</option>
            {groupNames.map((g) => ({ name: g, count: groupItems(g) })).filter((g) => g.count > 0 || g.name === chosenGroup).map((g) => <option key={g.name} value={g.name}>{g.name} ({g.count})</option>)}
          </select>
          {kindsOfChosen.length > 1 && <span role="group" aria-label={`Kind of thing in ${chosenGroup}`}>{kindSelect(kindsOfChosen, `Kind of thing in ${chosenGroup}`, `All ${chosenGroup}`, 'Kind')}</span>}
        </div>
      ) : <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Kind of thing">{kindSelect(kinds, 'Kind of thing', 'Everything')}</div>}
      {/* One row of controls: find, the Collection chip, then More for the now-and-then tools. */}
      <div className="flex flex-wrap items-center gap-2">
        {(items.length > 6 || items.some((i) => i.safe_for_on) || q !== '') && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find something" aria-label="Find a thing" className={`${inputClass} max-w-sm`} />}
        {(unnamedCount > 0 || onlyUnnamed) && (
          <button type="button" onClick={() => setOnlyUnnamed((on) => !on)} aria-pressed={onlyUnnamed} className={chip(onlyUnnamed)}>Needs a name <span className="opacity-80">{unnamedCount}</span></button>
        )}
        {(donateCount > 0 || view === 'donate') && (
          <button type="button" onClick={() => setView((v) => (v === 'donate' ? null : 'donate'))} aria-pressed={view === 'donate'} className={chip(view === 'donate')}>To donate <span className="opacity-80">{donateCount}</span></button>
        )}
        {(collection.total.copies > 0 || showCollection) && (
          <button type="button" onClick={() => setShowCollection((on) => !on)} aria-pressed={showCollection} className={chip(showCollection)}>Collection <span className="opacity-80">{collection.total.copies}</span></button>
        )}
        <MoreTools startOpen={showGone || view === 'donated' || Boolean(tag) || sel.on}>
          <button type="button" onClick={() => setView((v) => (v === 'donated' ? null : 'donated'))} aria-pressed={view === 'donated'} className={chip(view === 'donated')}>Donated</button>
          <button type="button" onClick={() => setShowGone((on) => !on)} aria-pressed={showGone} className={chip(showGone)}>No longer have</button>
          <Link to="/things/licenses" className={`${chip(false)} flex items-center`}>Licenses</Link>
          {items.length > 0 && <Link to="/things/report" className={quietButtonClass}><Icon of="home" /> Home inventory</Link>}
          {kinds.some((k) => k.guard === 'firearm') && <Link to="/things/guns/print" className={quietButtonClass}><Icon of="paper" /> List of guns</Link>}
          <Link to="/things/kinds" className="inline-flex min-h-11 items-center px-1 text-sm text-life-600 underline dark:text-life-200">Manage kinds</Link>
          <TagFilter kind="thing" value={tag} onChange={setTag} />
          {items.length > 0 && <SelectButton sel={sel} />}
        </MoreTools>
      </div>
      <BulkBar sel={sel} kind="thing" list={shownItems.map((i) => i.id)} noun="things" onDone={load} />
      {showCollection && !showGone && (
        <p className="text-sm text-gray-700 dark:text-life-100" data-things-total>
          {items.filter((i) => !i.gone).length + collection.total.copies} things in all, {collection.total.copies} of them from your Collection, worth {money(collection.total.worth_cents)}.
        </p>
      )}
      {view ? (view === 'donate' ? <DonatePile onChanged={load} /> : <DonatedList onChanged={load} />) : safeAsk ? (
        <section className={cardClass} aria-label="Safe for" data-safe-found>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{safeFound.length} marked {safeAsk.answer === 'no' ? 'not ' : ''}{safeAsk.use} safe</h2>
          {safeFound.length === 0 ? (
            <div className="space-y-1 text-sm text-gray-700 dark:text-life-100">
              <p>Nothing is marked {safeAsk.answer === 'no' ? 'not ' : ''}{safeAsk.use} safe.</p>
              <p className="text-xs text-gray-600 dark:text-life-200">Things marked Not sure aren't shown.</p>
            </div>
          ) : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {safeFound.map((i) => {
                const said = i.safe_for.find((a) => a.use === safeAsk.use);
                return (
                  <li key={i.id}><Link to={`/things/${i.id}`} className="block min-h-[44px] py-2 text-sm text-gray-800 hover:underline dark:text-life-50">
                    <span className="block">{i.name}</span>
                    <span className="block"><AnswerText a={said} /></span>
                  </Link></li>
                );
              })}
            </ul>
          )}
        </section>
      ) : shownItems.length === 0 && copiesShown.length === 0 ? (
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{showGone && items.length === 0 ? 'Nothing is marked as gone. Open a thing and choose "No longer have it" when you sell it, give it away, throw it out, or it is stolen.'
          : items.length === 0 && !tag ? 'Nothing here yet. Add the first thing you keep.' : 'Nothing matches.'}</div>
      ) : grouped ? (
        <div className="space-y-6">
          {groupsShown.map((g) => (
            <section key={g.name} aria-labelledby={`group-${g.name.replace(/\W+/g, '-')}`} className="space-y-2">
              <h2 id={`group-${g.name.replace(/\W+/g, '-')}`} className="text-lg font-semibold text-life-800 dark:text-life-50">
                {g.name} <span className="text-sm font-normal text-gray-500 dark:text-life-300">{g.count} {g.count === 1 ? 'thing' : 'things'}</span>
              </h2>
              {cards(g.kinds, 'h3')}
            </section>
          ))}
        </div>
      ) : cards(inGroup, 'h2')}
      {copiesShown.length > 0 && (
        <section className={cardClass} aria-label="Collection" data-collection-things>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">Collection <span className="text-sm font-normal text-gray-500 dark:text-life-300">{copiesShown.length} {copiesShown.length === 1 ? 'copy' : 'copies'}</span></h2>
          <p className="mb-1 text-xs text-gray-500 dark:text-life-300">Discs, records, printed books and cartridges. They stay in your Collection: open one to change it there.</p>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {copiesShown.map((c) => (
              <li key={c.copy_id}>
                <Link to={`/media/${c.media_id}`} className="flex min-h-[44px] w-full items-start gap-2 py-2 text-left">
                  <span className="flex-1">
                    <span className="block text-sm text-gray-800 dark:text-life-50">{c.title}{c.year ? ` (${c.year})` : ''}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300"><Dots parts={[c.format, c.place && <><Icon of="place" /> {c.place}</>]} /></span>
                  </span>
                  {c.worth_cents > 0 && <span className="text-sm text-gray-500 dark:text-life-300">{money(c.worth_cents)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : 'Add a thing'} onClose={() => setEditing(null)}>
          <ItemForm item={editing} kinds={kinds} places={places} onPlaces={setPlaces} onDone={(saved) => { setEditing(null); load(); if (saved?.guard === 'firearm' && !editing.id) navigate(`/things/${saved.id}`); }} />
        </Modal>
      )}
    </div>
  );
}

/** One input for a field, of the right sort for what the field is. */
function ValueInput({ field, value, onChange }) {
  if (field.type === 'choice') {
    return (
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">-</option>
        {field.choices.map((c) => <option key={c} value={c}>{c}</option>)}
        {value && !field.choices.includes(value) && <option value={value}>{value}</option>}
      </select>
    );
  }
  if (field.type === 'yesno') {
    return (
      <select value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(e) => onChange(e.target.value === '' ? '' : e.target.value === 'yes')} className={inputClass}>
        <option value="">-</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    );
  }
  if (field.type === 'number') return <input type="number" step="any" value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={inputClass} />;
  if (field.type === 'date') return <input type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={inputClass} />;
  return <input type={field.type === 'link' ? 'url' : 'text'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={field.type === 'link' ? 'https://' : ''} className={inputClass} />;
}

/** The details that do not apply to a thing right now (the same rule as core's hiddenFieldsOf). A condition that can't be worked out hides nothing. */
const keyOf = (name) => String(name).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
function hiddenIds(fields, values) {
  const hidden = new Set();
  for (const field of fields) {
    const need = field.shown_for;
    if (!need) continue;
    const other = fields.find((f) => f.id !== field.id && keyOf(f.name) === keyOf(need.field));
    if (!other || other.type !== 'choice') continue;
    const wanted = need.is.map(keyOf);
    if (!other.choices.some((c) => wanted.includes(keyOf(c)))) continue;
    const have = values[other.id];
    if (typeof have !== 'string' || !wanted.includes(keyOf(have))) hidden.add(field.id);
  }
  return hidden;
}

export function ItemForm({ item, kinds, places, onPlaces, onDone }) {
  const [form, setForm] = useState({
    kind_id: item.kind_id ?? '', name: item.name || '', quantity: item.quantity ?? '', unit: item.unit || '', place_id: item.place_id ?? '',
    low_at: item.low_at ?? '', note: item.note || '', values: { ...(item.values || {}) },
    activities: (item.activities || []).join(', '), barcode: item.barcode || '',
    insured: Boolean(item.insured), own: (item.own_fields || []).map((f) => ({ ...f })),
    model: item.records?.model || '', serial: item.records?.serial || '', bought_on: item.records?.bought_on || '', bought_at: item.records?.bought_at || '',
    price: item.records?.price_cents != null ? (item.records.price_cents / 100).toFixed(2) : '',
  });
  const [tags, setTags] = useState(item.tag_list || []);
  const [error, setError] = useState('');
  // The kinds this form knows: the person's, and any made just now from the picker.
  const [madeNow, setMadeNow] = useState([]);
  const all = [...kinds, ...madeNow.filter((m) => !kinds.some((k) => k.id === m.id))];
  const kind = all.find((k) => k.id === Number(form.kind_id)) || null;
  // "Safe for": what the thing came with, and which uses were changed here. Only those are sent.
  const [safe, setSafe] = useState(() => startSafe(item));
  const [changed, setChanged] = useState([]);
  const hidden = kind ? hiddenIds(kind.fields, form.values) : new Set();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pickKind = (picked) => {
    setMadeNow((list) => (list.some((k) => k.id === picked.id) ? list : [...list, picked]));
    if (picked.id !== Number(form.kind_id)) {
      // Another kind has other details: what was typed for the first kind does not carry over (as before).
      setForm((f) => ({ ...f, kind_id: picked.id, values: {} }));
      setSafe(startSafe(null));
      setChanged([]);
    }
  };
  const setUse = (use, patch) => {
    setChanged((list) => (list.includes(use) ? list : [...list, use]));
    setSafe((all_) => {
      let next = { ...all_[use], ...patch };
      if (patch.answer === 'unsure') next = { answer: 'unsure', temp: '', stoves: [], note: '' };
      else if (patch.answer === 'no') next = { ...next, temp: '', stoves: [] };
      return { ...all_, [use]: next };
    });
  };
  const askedAbout = kind?.safe_for && error ? useInMessage(error, safe, changed) : null;
  const submit = async (e) => {
    e.preventDefault();
    if (!kind) { setError('Choose a kind of thing first.'); return; }
    const badTemp = kind.safe_for ? unreadableTemp(safe, changed) : null;
    if (badTemp) { setError(`Type only the number for the ${badTemp}, like 450. Nothing was saved yet.`); return; }
    const values = {};
    // Every detail with a value is sent, hidden ones too: a detail that does not apply right now is kept, never erased.
    for (const f of kind.fields) {
      const v = form.values[f.id];
      if (v !== undefined && v !== '' && v !== null) values[f.id] = f.type === 'number' ? Number(v) : v;
    }
    const body = { name: form.name, quantity: form.quantity === '' ? null : Number(form.quantity), unit: form.unit || null,
      place_id: form.place_id === '' ? null : Number(form.place_id), low_at: form.low_at === '' ? null : Number(form.low_at), note: form.note || null, values,
      activities: commaList(form.activities), barcode: form.barcode || null,
      insured: form.insured, own_fields: form.own.filter((f) => f.name.trim() || f.value.trim()) };
    if (kind.safe_for && changed.length > 0) body.safe_for = safeToSend(safe, changed);
    if (kind.guard === 'firearm') {
      const price = form.price.trim() === '' ? null : Math.round(Number(form.price.replace(/[^0-9.]/g, '')) * 100);
      if (Number.isNaN(price)) { setError('The price is a number, like 649.00'); return; }
      // A serial number kept but not sent with the list this form came from is left as it is.
      body.records = { model: form.model || null, bought_on: form.bought_on || null, bought_at: form.bought_at || null, price_cents: price,
        ...(item.serial_kept && !item.records?.serial ? {} : { serial: form.serial || null }) };
    }
    try {
      const { data } = item.id ? await axios.put(`/api/things/items/${item.id}`, body) : await axios.post('/api/things/items', { ...body, kind_id: kind.id });
      await saveTags('thing', data.id, tags);
      onDone(data);
    } catch (err) {
      setError(errorMessage(err, "Couldn't save"));
    }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${item.name}? Projects that used it keep its name.`)) return;
    await axios.delete(`/api/things/items/${item.id}`).catch(() => {});
    onDone();
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      {!item.id && (
        <Field label="Kind of thing"><KindPicker value={form.kind_id} kinds={all} onChange={pickKind} /></Field>
      )}
      <Field label="What *"><input required autoFocus={!item.id} value={form.name} onChange={set('name')} placeholder="e.g. Blue linen" className={inputClass} /></Field>
      {!item.id && <p className="-mt-1 text-xs text-gray-500 dark:text-life-300">Only the name is needed. Add details later.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="How much (empty: some)"><input type="number" min="0" step="any" value={form.quantity} onChange={set('quantity')} className={inputClass} /></Field>
        <Field label="Unit"><input list="thing-units" value={form.unit} onChange={set('unit')} placeholder={kind?.unit || 'yd, m, skein, box…'} className={inputClass} /></Field>
      </div>
      <datalist id="thing-units">{['yd', 'm', 'cm', 'in', 'ft', 'g', 'kg', 'oz', 'lb', 'ml', 'l', 'skein', 'spool', 'packet', 'box', 'piece'].map((u) => <option key={u} value={u} />)}</datalist>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Where it is">
          <PlacePicker value={form.place_id} places={places} onPlaces={onPlaces} onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} />
        </Field>
        <Field label="Running low at"><input type="number" min="0" step="any" value={form.low_at} onChange={set('low_at')} className={inputClass} /></Field>
      </div>
      {kind && kind.fields.some((f) => !hidden.has(f.id)) && (
        <div className="grid grid-cols-2 gap-3 border-t border-life-100 pt-3 dark:border-life-700" data-kind-fields>
          {kind.fields.filter((f) => !hidden.has(f.id)).map((f) => (
            <Field key={f.id} label={`${f.name}${f.unit ? ` (${f.unit})` : ''}`}>
              <ValueInput field={f} value={form.values[f.id]} onChange={(v) => setForm({ ...form, values: { ...form.values, [f.id]: v } })} />
            </Field>
          ))}
        </div>
      )}
      {kind?.safe_for && <SafeForFields safe={safe} setUse={setUse} errorFor={(use) => (askedAbout === use ? error : null)} />}
      {kind?.guard === 'firearm' && (
        <fieldset className="grid grid-cols-2 gap-3 border-t border-life-100 pt-3 dark:border-life-700" data-gun-records>
          <legend className="text-xs font-medium text-gray-600 dark:text-life-200">The gun's records (private to you)</legend>
          <Field label="Model"><input value={form.model} onChange={set('model')} className={inputClass} /></Field>
          <Field label="Serial number"><input value={form.serial} onChange={set('serial')} autoComplete="off" className={inputClass} /></Field>
          <Field label="Bought on"><input type="date" value={form.bought_on} onChange={set('bought_on')} className={inputClass} /></Field>
          <Field label="Bought from"><input value={form.bought_at} onChange={set('bought_at')} placeholder="The store, or who from" className={inputClass} /></Field>
          <Field label="What it cost"><input inputMode="decimal" value={form.price} onChange={set('price')} placeholder="0.00" className={inputClass} /></Field>
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="What it's for (with commas between)"><input value={form.activities} onChange={set('activities')} placeholder={!item.id && kind?.activity ? `${kind.activity}, from its kind` : 'Sewing, Camping'} className={inputClass} /></Field>
        <Field label="Barcode on it or its box"><input inputMode="numeric" value={form.barcode} onChange={set('barcode')} className={inputClass} /></Field>
      </div>
      <Field label="Notes"><textarea rows={2} value={form.note} onChange={set('note')} className={inputClass} /></Field>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={form.insured} onChange={(e) => setForm({ ...form, insured: e.target.checked })} className="h-5 w-5 accent-life-600" /> Insured
      </label>
      <fieldset className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700">
        <legend className="text-xs font-medium text-gray-600 dark:text-life-200">Your own fields on this one</legend>
        {form.own.map((f, n) => (
          <div key={n} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
            <input aria-label="Name of your field" value={f.name} placeholder="Name" onChange={(e) => setForm({ ...form, own: form.own.map((x, i) => (i === n ? { ...x, name: e.target.value } : x)) })} className={`${inputClass} min-h-[44px]`} />
            <input aria-label="Value of your field" value={f.value} placeholder="Value" onChange={(e) => setForm({ ...form, own: form.own.map((x, i) => (i === n ? { ...x, value: e.target.value } : x)) })} className={`${inputClass} min-h-[44px]`} />
            <button type="button" onClick={() => setForm({ ...form, own: form.own.filter((_, i) => i !== n) })} aria-label={`Take away the field ${f.name || n + 1}`} className="min-h-[44px] min-w-[44px] text-gray-500 hover:text-red-600">✕</button>
          </div>
        ))}
        <button type="button" onClick={() => setForm({ ...form, own: [...form.own, { name: '', value: '' }] })} className="min-h-[44px] text-sm text-life-600 underline dark:text-life-200">+ Add a field of your own</button>
      </fieldset>
      <TagPicker value={tags} onChange={setTags} />
      {item.set_aside > 0 && <p className="text-xs text-life-600 dark:text-life-200">{item.set_aside} {item.unit || ''} is set aside for projects, leaving {item.free} free.</p>}
      {error && !askedAbout && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {item.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">Remove</button>
          : <Link to="/things/kinds" className="inline-flex min-h-11 items-center text-xs text-life-600 underline dark:text-life-200">Change this kind's fields</Link>}
        <button type="submit" className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

// ==================== KINDS ====================

/** The kinds of things you keep, and the fields each one has. All of it is yours to change. */
export function KindsPage() {
  const [kinds, setKinds] = useState(null);
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get('/api/things/kinds').then(({ data }) => setKinds(data)).catch(() => setKinds([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (!kinds) return null;
  const done = (data) => { setKinds(data); setModal(null); setError(''); };
  const removeKind = async (k) => {
    if (!window.confirm(`Remove the kind "${k.name}" and its fields?`)) return;
    try { done((await axios.delete(`/api/things/kinds/${k.id}`)).data); } catch (err) { setError(errorMessage(err, "Couldn't remove it")); }
  };
  const removeField = async (f) => {
    if (!window.confirm(`Remove the field "${f.name}"? What was typed into it on every thing goes too.`)) return;
    try { done((await axios.delete(`/api/things/fields/${f.id}`)).data); } catch (err) { setError(errorMessage(err, "Couldn't remove it")); }
  };
  return (
    <div className="space-y-4">
      <Link to="/things" className="inline-flex min-h-11 items-center text-sm text-life-600 underline dark:text-life-200">← Things</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">Kinds of things</h1>
        <button type="button" onClick={() => setModal({ kind: {} })} className={buttonClass}>+ New kind</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-200">A kind is whatever you say it is, with the fields you care about. Rename anything, add fields, take them away.</p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {kinds.map((k) => (
          <section key={k.id} className={cardClass}>
            <div className="flex items-center gap-2">
              <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{k.icon && <><Mark of={k.icon} />{' '}</>}{k.name}
                <span className="ml-2 text-xs font-normal text-gray-500 dark:text-life-300">{k.items} {k.items === 1 ? 'thing' : 'things'}{k.unit ? ` · counted in ${k.unit}` : ''}{k.activity ? ` · for ${k.activity}` : ''}{k.safe_for ? ' · says what it is safe for' : ''}</span></h2>
              <button type="button" onClick={() => setModal({ kind: k })} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">Edit</button>
              {k.items === 0 && <button type="button" onClick={() => removeKind(k)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600">Remove</button>}
            </div>
            <ul className="mt-2 divide-y divide-life-50 dark:divide-life-700">
              {k.fields.map((f) => (
                <li key={f.id} className="flex items-center gap-2 py-1.5 text-sm">
                  <button type="button" onClick={() => setModal({ field: f })} className="min-h-11 flex-1 text-left text-gray-800 hover:underline dark:text-life-50">{f.name}{f.shown_for && <span className="block text-xs text-gray-600 dark:text-life-200">Shows only when {f.shown_for.field} is {f.shown_for.is.join(' or ')}</span>}</button>
                  <span className="text-xs text-gray-500 dark:text-life-300">{f.type === 'choice' ? f.choices.join(', ') : typeName(f.type)}{f.unit ? ` (${f.unit})` : ''}</span>
                  <button type="button" onClick={() => removeField(f)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={`Remove the field ${f.name}`}>✕</button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setModal({ field: { kind_id: k.id } })} className="inline-flex min-h-11 items-center mt-2 text-sm text-life-600 hover:underline dark:text-life-200">+ Add a field</button>
          </section>
        ))}
      </div>
      {modal?.kind && <Modal title={modal.kind.id ? modal.kind.name : 'A new kind of thing'} onClose={() => setModal(null)}><KindForm kind={modal.kind} onDone={done} onKinds={setKinds} /></Modal>}
      {modal?.field && <Modal title={modal.field.id ? modal.field.name : 'A new field'} onClose={() => setModal(null)}><FieldForm field={modal.field} onDone={done} /></Modal>}
    </div>
  );
}

function KindForm({ kind, onDone, onKinds }) {
  const offered = useProjectKinds();
  const [form, setForm] = useState({ name: kind.name || '', icon: kind.icon || '', unit: kind.unit || '', activity: kind.activity || '', safe_for: Boolean(kind.safe_for) });
  const [error, setError] = useState('');
  const [mine, setMine] = useState([]);        // the activities already in use
  const [lacking, setLacking] = useState(0);   // how many of this kind's things don't have the kind's activity yet
  const [applied, setApplied] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const countLacking = useCallback(() => {
    if (!kind.id || !kind.activity) { setLacking(0); return; }
    const want = kind.activity.trim().toLowerCase();
    axios.get('/api/things/items').then(({ data }) => setLacking(data.filter((i) => i.kind_id === kind.id && !(i.activities || []).some((a) => a.toLowerCase() === want)).length)).catch(() => setLacking(0));
  }, [kind.id, kind.activity]);
  useEffect(() => {
    axios.get('/api/things/activities').then(({ data }) => setMine(data.map((a) => a.name))).catch(() => {});
    countLacking();
  }, [countLacking]);
  const addToThings = async () => {
    try {
      const { data } = await axios.post(`/api/things/kinds/${kind.id}/activity`);
      setApplied(`Added ${kind.activity} to ${data.added} ${data.added === 1 ? 'thing' : 'things'}.`);
      setLacking(0);
      setError('');
      onKinds((await axios.get('/api/things/kinds')).data);
    } catch (err) { setError(errorMessage(err, "Couldn't add it")); }
  };
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: form.name, icon: form.icon || null, unit: form.unit || null, activity: form.activity.trim() || null, safe_for: form.safe_for };
    try { onDone((kind.id ? await axios.put(`/api/things/kinds/${kind.id}`, body) : await axios.post('/api/things/kinds', body)).data); } catch (err) { setError(errorMessage(err, "Couldn't save")); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="What it's called *"><input required autoFocus value={form.name} onChange={set('name')} placeholder="e.g. Board games" className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="A picture (an emoji)"><input value={form.icon} onChange={set('icon')} placeholder="🎲" className={inputClass} /></Field>
        <Field label="Usually counted in"><input value={form.unit} onChange={set('unit')} placeholder="yd, skein, box… or nothing" className={inputClass} /></Field>
      </div>
      <Field label="What its things are usually for"><input list="kind-activities" value={form.activity} onChange={set('activity')} placeholder="Sewing, Woodworking, Home repair… or nothing" className={inputClass} /></Field>
      <datalist id="kind-activities">{kindChoices(mine, offered).map((a) => <option key={a} value={a} />)}</datalist>
      <p className="text-xs text-gray-500 dark:text-life-300">A new thing of this kind starts out for it, so it shows up as gear on a project of that kind.</p>
      <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={form.safe_for} onChange={(e) => setForm({ ...form, safe_for: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
        <span>Say what it's safe for<span className="block text-xs text-gray-600 dark:text-life-200">Adds oven, microwave and the rest to each thing of this kind.</span></span>
      </label>
      {kind.id && kind.activity && lacking > 0 && (
        <button type="button" onClick={addToThings} className={`${quietButtonClass} min-h-[44px]`}>Add this to the {lacking} {lacking === 1 ? 'thing' : 'things'} of this kind that {lacking === 1 ? "doesn't" : "don't"} have it</button>
      )}
      {applied && <p className="text-sm text-life-700 dark:text-life-100" role="status">{applied}</p>}
      {!kind.id && <p className="text-xs text-gray-500 dark:text-life-300">Add its fields after saving.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>Save</button></div>
    </form>
  );
}

function FieldForm({ field, onDone }) {
  const [form, setForm] = useState({ name: field.name || '', type: field.type || 'text', unit: field.unit || '', choices: (field.choices || []).join(', ') });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: form.name, type: form.type, unit: form.type === 'number' ? form.unit || null : null, choices: form.type === 'choice' ? commaList(form.choices) : [] };
    try {
      onDone((field.id ? await axios.put(`/api/things/fields/${field.id}`, body) : await axios.post(`/api/things/kinds/${field.kind_id}/fields`, body)).data);
    } catch (err) { setError(errorMessage(err, "Couldn't save")); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="What it's called *"><input required autoFocus value={form.name} onChange={set('name')} placeholder="e.g. Color" className={inputClass} /></Field>
      <Field label="What goes in it">
        <select value={form.type} onChange={set('type')} disabled={!!field.id} className={inputClass}>{TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      </Field>
      {field.id && <p className="text-xs text-gray-500 dark:text-life-300">What goes in a field can't change once it's made: what's already typed in wouldn't fit.</p>}
      {form.type === 'number' && <Field label="Measured in (optional)"><input value={form.unit} onChange={set('unit')} placeholder="in, cm, gsm, min…" className={inputClass} /></Field>}
      {form.type === 'choice' && <Field label="The choices, with commas between *"><input required value={form.choices} onChange={set('choices')} placeholder="Woven, Knit, Other" className={inputClass} /></Field>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>Save</button></div>
    </form>
  );
}

// ==================== PLACES ====================

/** Where things are: rooms, the shelves in them, the bins on the shelves. */
export function PlacesPage() {
  const [places, setPlaces] = useState(null);
  const [editing, setEditing] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [food, setFood] = useState([]);
  const [find, setFind] = useState('');
  const load = useCallback(() => {
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => setPlaces([]));
    axios.get('/api/kitchen/pantry', { params: { look: 1 } }).then(({ data }) => setFood(data.items)).catch(() => setFood([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!places) return null;
  // The rooms, each with what is kept in it and in everything inside it; typing finds a spot at any depth.
  const counts = placeCounts(places, food);
  const word = find.trim().toLowerCase();
  const shown = (word ? places.filter((p) => p.path.toLowerCase().includes(word)) : places.filter((p) => p.parent_id === null)).sort((x, y) => x.path.localeCompare(y.path));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">Places</h1>
        {places.length > 0 && <button type="button" onClick={() => setScanning(true)} className={quietButtonClass}><Icon of="scan" /> Scan a sticker</button>}
        <Link to="/things/packing" className={quietButtonClass}><Icon of="thing" /> Packing</Link>
        <MoreTools>
          {places.length > 0 && <Link to="/things/places/stickers" className={quietButtonClass}>Print stickers</Link>}
          <Link to="/things/stickers?blank=40" className={quietButtonClass}>Blank stickers for things</Link>
        </MoreTools>
        <button type="button" onClick={() => setEditing({})} className={buttonClass}>+ New place</button>
      </div>
      {places.length === 0 ? (
        <div className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>
          <p>Add a room, then its shelves and bins, so you can find what's in each one.</p>
          <HowThisWorks>
            <p>Go as far down as helps you find things.</p>
            <p>Put things and collection items in a place, and its page lists them.</p>
            <p>Print a sticker for a place and scan it to see what's inside. Only you can open your stickers, once you're signed in.</p>
          </HowThisWorks>
        </div>
      ) : (
        <section className={`${cardClass} space-y-2`}>
          {<input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a place" placeholder="Find a place" className={`${inputClass} min-h-[44px]`} />}
          {shown.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">Nothing matches that.</p>}
          <ul className="divide-y divide-life-100 dark:divide-life-700">
            <Long items={shown}>{(p) => (
              <li key={p.id} className="flex items-center gap-2">
                <Link to={`/things/places/${p.id}`} className="flex min-h-[52px] flex-1 items-center gap-2 py-1 text-left hover:underline">
                  <span className="flex-1 text-sm text-gray-800 dark:text-life-50">{p.name}{p.note && <span className="ml-2 text-xs text-gray-500 dark:text-life-300">{p.note}</span>}
                    {word && p.path !== p.name && <span className="block text-xs text-gray-500 dark:text-life-300">{p.path.split(' › ').slice(0, -1).join(' › ')}</span>}</span>
                  <span className="text-xs text-gray-500 dark:text-life-300">{countWords(counts.get(p.id))}</span>
                  <span aria-hidden="true" className="text-gray-500 dark:text-life-300">›</span>
                </Link>
                <button type="button" onClick={() => setEditing(p)} aria-label={`Change ${p.name}`} className="min-h-[44px] px-1 text-xs text-life-600 hover:underline dark:text-life-200">Change</button>
              </li>
            )}</Long>
          </ul>
        </section>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : 'A new place'} onClose={() => setEditing(null)}>
          <PlaceForm place={editing} places={places} onDone={(data) => { setPlaces(data); setEditing(null); }} />
        </Modal>
      )}
      {scanning && <Modal title="Scan a sticker" onClose={() => setScanning(false)}><ScanSticker /></Modal>}
    </div>
  );
}

function PlaceForm({ place, places, onDone }) {
  const [form, setForm] = useState({ name: place.name || '', parent_id: place.parent_id ?? '', note: place.note || '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  // A place can't go inside itself or anything inside it.
  const allowed = places.filter((p) => !place.id || (p.id !== place.id && !p.path.startsWith(`${place.path} › `)));
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: form.name, parent_id: form.parent_id === '' ? null : Number(form.parent_id), note: form.note || null };
    try { onDone((place.id ? await axios.put(`/api/things/places/${place.id}`, body) : await axios.post('/api/things/places', body)).data); } catch (err) { setError(errorMessage(err, "That didn't save. Try again.")); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${place.name}? What's in it stays yours, with no place.`)) return;
    try { onDone((await axios.delete(`/api/things/places/${place.id}`)).data); } catch (err) { setError(errorMessage(err, "It wasn't removed. Try again.")); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Name *"><input required autoFocus value={form.name} onChange={set('name')} placeholder="Sewing room, Shelf 2, Bin A" className={inputClass} /></Field>
      <Field label="Inside">
        <select value={form.parent_id} onChange={set('parent_id')} className={inputClass}>
          <option value="">Nothing: a room or place of its own</option>
          {allowed.map((p) => <option key={p.id} value={p.id}>{p.path}</option>)}
        </select>
      </Field>
      <Field label="Note"><input value={form.note} onChange={set('note')} placeholder="clear lid, top shelf…" className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-between">
        {place.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">Remove</button> : <span />}
        <button type="submit" className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon, { Dots, Mark } from '../components/Icon';
import axios from 'axios';
import Modal, { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, MoreTools } from '../components/ui';
import { Long, ScanSticker } from './Places';
import { countWords, placeCounts } from '../placeCounts';
import PlacePicker from '../components/PlacePicker';
import { matchPlace } from '../placeMatch.js';
import { kindChoices, useProjectKinds } from '../projectKinds';
import { KindPicker } from '../components/ListPicker';
import { AnswerText, SafeForFields, readSafeQuestion, safeToSend, startSafe, unreadableTemp, useInMessage } from '../components/SafeFor';
import { money } from '../components/Records';
import { BatteriesView } from '../components/Batteries';
import { DonateTag, DonatePile, DonatedList, waitingToDonate } from '../components/DonatePile';
import { BulkBar, PickBox, SelectButton, TagChips, TagFilter, TagPicker, saveTags, useSelecting } from '../components/tags';
import { rich } from '../components/Rich';
import AskMyApp from '../components/AskMyApp';
import { useAi } from '../components/useAi';
import { dateLocale, plural, t } from '../lang.js';
import { saidAmount, saidChoice, saidChoices, saidFormat, saidGroup, saidStarter } from '../saidThings.js';
// The headings kinds sit under come with each kind (its `group`), in the order of the shared list (GET /api/things/catalog).
const OTHER = 'Other';

const TYPES = [['text', 'Text'], ['number', 'A number'], ['choice', 'A choice from a list'], ['yesno', 'Yes or no'], ['date', 'A date'], ['link', 'A link']];
const typeName = (type) => t((TYPES.find(([id]) => id === type) || ['', type])[1]);
/** How a thing went, in words: "Sold · Mar 1, 2046 · to a neighbor · $50.00". */
const HOW_GONE = { sold: 'Sold', given: 'Given away', thrown: 'Thrown out', stolen: 'Stolen' };
export const goneText = (g) => [t(HOW_GONE[g.how] ?? g.how), new Date(`${g.on}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
  g.to && t('to {who}', { who: g.to }), g.cents != null && money(g.cents)].filter(Boolean).join(' · ');
const commaList = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

/** How a field's value reads in a list: "Yes", "45 min", "Flax". */
function shown(field, value) {
  if (value === undefined || value === null || value === '') return '';
  if (field.type === 'yesno') return value ? saidStarter(field.name) : t('not {name}', { name: saidStarter(field.name).toLowerCase() });
  if (field.type === 'number') return `${value}${field.unit ? ` ${field.unit}` : ''}`;
  return field.type === 'choice' ? saidChoice(String(value)) : String(value);
}

/** Guns and ammunition other people chose to share with this person: to look at, never to change. */
function SharedWithYou({ shared }) {
  if (shared.length === 0) return null;
  return (
    <section className={cardClass} aria-label={t('Shared with you')} data-shared>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Shared with you')}</h2>
      <ul className="divide-y divide-life-50 dark:divide-life-700">
        {shared.map((s) => (
          <li key={s.id}><Link to={`/things/shared/${s.id}`} className="flex min-h-[44px] items-center gap-2 py-2 text-sm text-gray-800 hover:underline dark:text-life-50">
            <span className="flex-1">{s.name}<span className="block text-xs text-gray-500 dark:text-life-300">{saidStarter(s.kind)} · {t('from {owner}', { owner: s.owner })}</span></span><span className="text-sm text-gray-500 dark:text-life-300">{saidAmount(s.amount)}</span>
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
  const ai = useAi();
  const [fromApp, setFromApp] = useState(false);   // listing what is on a shelf with the person's own AI app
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
  const appButton = ai.canShow && <button type="button" onClick={() => setFromApp(true)} className={quietButtonClass} data-shelf-from-app>{t("List what's on a shelf")}</button>;
  const appSheet = fromApp && ai.canShow && <AskMyApp kind="shelf" onClose={() => { setFromApp(false); load(); }} />;

  // Nothing kept yet: the first step, and why. The add button opens the form with the kind picker.
  if (kinds.every((k) => k.items === 0) && items.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Things')}</h1>
          <Link to="/things/wishlist" className={quietButtonClass}>{t('House wishlist')}</Link>
          <Link to="/things/kinds" className="inline-flex min-h-11 items-center px-1 text-sm text-life-600 underline dark:text-life-200">{t('Manage kinds')}</Link>
          <button type="button" onClick={() => setEditing({ kind_id: null })} className={buttonClass}>{t('+ Add')}</button>
        </div>
        <SharedWithYou shared={shared} />
        <div className={cardClass}>
          <p className="text-sm text-gray-700 dark:text-life-100">{t('Add the first thing you keep. Then you can find it, and say where it is.')}</p>
          {appButton && <div className="mt-3">{appButton}</div>}
        </div>
        {appSheet}
        <p className="text-sm text-gray-600 dark:text-life-100">{rich(t('Have a list somewhere else? Bring it in under {link}.'), { link: <Link to="/settings/data#homebox-in" className="inline-flex min-h-11 items-center underline">{t('Settings, Your data')}</Link> })}</p>
        {editing && (
          <Modal title={t('Add a thing')} onClose={() => setEditing(null)}>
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
  const batteryCount = items.filter((i) => i.batteries && !i.gone).length;
  const unnamedCount = items.filter((i) => i.needs_name && !i.gone).length;
  // The Collection chip: with it on, the physical copies are rows among the things and are counted in the totals. Off: nothing changes.
  const copyRows = collection.copies.filter((c) => !word || [c.title, c.format, c.place, c.type].some((v) => String(v ?? '').toLowerCase().includes(word)));
  const copiesOn = showCollection ? collection.total.copies : 0;
  const copiesShown = showCollection && chosenKind === null && chosenGroup === null ? copyRows : [];
  // "microwave safe" finds only what was answered Yes; "not microwave safe" only what was answered No. Not sure is never either.
  const safeFound = safeAsk ? items.filter((i) => !i.gone && !i.guard && i.safe_for_on && i.safe_for?.some((a) => a.use === safeAsk.use && a.answer === safeAsk.answer)) : [];
  const low = items.filter((i) => i.low && !i.gone).map((i) => i.name);
  const chip = (on) => `min-h-[44px] rounded-full px-4 py-2 text-sm ${on ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`;
  const batteryChip = <button type="button" onClick={() => setView((v) => (v === 'batteries' ? null : 'batteries'))} aria-pressed={view === 'batteries'} className={chip(view === 'batteries')} data-batteries-chip>{t('Batteries')}{batteryCount > 0 && <> <span className="opacity-80">{batteryCount}</span></>}</button>;
  // Kinds are one drop-down, not a row of chips, so they take one line on a phone.
  const kindSelect = (list, label, all, ariaLabel = t('Show')) => (
    <select value={chosenKind === null ? '' : String(chosenKind)} aria-label={ariaLabel}
      onChange={(e) => { const k = list.find((x) => String(x.id) === e.target.value); setKind(k ? k.id : null); }}
      className={`${inputClass} min-h-11 !w-auto max-w-full`}>
      <option value="">{all} ({list.reduce((n, k) => n + k.items, 0) + (list === kinds ? copiesOn : 0)})</option>
      {list.filter((k) => k.items > 0 || !k.ready || k.id === chosenKind).map((k) => <option key={k.id} value={String(k.id)}>{saidStarter(k.name)} ({k.items})</option>)}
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
            <Heading className="mb-1 font-semibold text-life-800 dark:text-life-50">{k.icon && <><Mark of={k.icon} />{' '}</>}{saidStarter(k.name)}</Heading>
            {k.guard && <p className="mb-1 text-xs text-gray-500 dark:text-life-300" data-private>{t('Private to you. Only people you pick can see these.')}</p>}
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
                        {item.set_aside > 0 && <span className="block text-xs text-life-600 dark:text-life-200">{t('{n} {unit} set aside for projects', { n: item.set_aside, unit: item.unit || '' })}</span>}
                      </span>
                      {item.needs_name && <span data-needs-name className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('needs a name')}</span>}
                      {item.low && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('low')}</span>}
                      <span className="text-sm text-gray-500 dark:text-life-300">{saidAmount(item.amount)}</span>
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
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Things')}</h1>
        <Link to="/things/wishlist" className={quietButtonClass}>{t('House wishlist')}</Link>
        <button type="button" onClick={() => setEditing({ kind_id: chosenKind })} className={buttonClass}>{t('+ Add')}</button>
      </div>
      <SharedWithYou shared={shared} />
      {low.length > 0 && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('Running low: {foods}.', { foods: low.join(', ') })}</p>}
      {grouped ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Part of the house or hobby')}>
          {/* A heading with nothing in it yet stays out of the list (unless it is the one picked), so a long list of
              interests does not fill it with zeros. Its kinds are still in the Add form. */}
          <select value={chosenGroup ?? ''} onChange={(e) => pickGroup(e.target.value || null)} aria-label={t('Show')} className={`${inputClass} min-h-11 !w-auto max-w-full`}>
            <option value="">{t('Everything ({n})', { n: items.length + copiesOn })}</option>
            {groupNames.map((g) => ({ name: g, count: groupItems(g) })).filter((g) => g.count > 0 || g.name === chosenGroup).map((g) => <option key={g.name} value={g.name}>{saidGroup(g.name)} ({g.count})</option>)}
          </select>
          {kindsOfChosen.length > 1 && <span role="group" aria-label={t('Kind of thing in {group}', { group: saidGroup(chosenGroup) })}>{kindSelect(kindsOfChosen, t('Kind of thing in {group}', { group: saidGroup(chosenGroup) }), t('All {group}', { group: saidGroup(chosenGroup) }), t('Kind'))}</span>}
        </div>
      ) : <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Kind of thing')}>{kindSelect(kinds, t('Kind of thing'), t('Everything'))}</div>}
      {/* One row of controls: find, the Collection chip, then More for the now-and-then tools. */}
      <div className="flex flex-wrap items-center gap-2">
        {(items.length > 6 || items.some((i) => i.safe_for_on) || q !== '') && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Find something')} aria-label={t('Find a thing')} className={`${inputClass} max-w-sm`} />}
        {(unnamedCount > 0 || onlyUnnamed) && (
          <button type="button" onClick={() => setOnlyUnnamed((on) => !on)} aria-pressed={onlyUnnamed} className={chip(onlyUnnamed)}>{t('Needs a name')} <span className="opacity-80">{unnamedCount}</span></button>
        )}
        {(donateCount > 0 || view === 'donate') && (
          <button type="button" onClick={() => setView((v) => (v === 'donate' ? null : 'donate'))} aria-pressed={view === 'donate'} className={chip(view === 'donate')}>{t('To donate')} <span className="opacity-80">{donateCount}</span></button>
        )}
        {(batteryCount > 0 || view === 'batteries') && batteryChip}
        {(collection.total.copies > 0 || showCollection) && (
          <button type="button" onClick={() => setShowCollection((on) => !on)} aria-pressed={showCollection} className={chip(showCollection)}>{t('Collection')} <span className="opacity-80">{collection.total.copies}</span></button>
        )}
        <MoreTools startOpen={showGone || view === 'donated' || view === 'batteries' || Boolean(tag) || sel.on}>
          {appButton}
          {batteryCount === 0 && view !== 'batteries' && batteryChip}
          <button type="button" onClick={() => setView((v) => (v === 'donated' ? null : 'donated'))} aria-pressed={view === 'donated'} className={chip(view === 'donated')}>{t('Donated')}</button>
          <button type="button" onClick={() => setShowGone((on) => !on)} aria-pressed={showGone} className={chip(showGone)}>{t('No longer have')}</button>
          <Link to="/things/licenses" className={`${chip(false)} flex items-center`}>{t('Licenses')}</Link>
          {items.length > 0 && <Link to="/things/report" className={quietButtonClass}><Icon of="home" /> {t('Home inventory')}</Link>}
          {kinds.some((k) => k.guard === 'firearm') && <Link to="/things/guns/print" className={quietButtonClass}><Icon of="paper" /> {t('List of guns')}</Link>}
          <Link to="/things/kinds" className="inline-flex min-h-11 items-center px-1 text-sm text-life-600 underline dark:text-life-200">{t('Manage kinds')}</Link>
          <TagFilter kind="thing" value={tag} onChange={setTag} />
          {items.length > 0 && <SelectButton sel={sel} />}
        </MoreTools>
      </div>
      <BulkBar sel={sel} kind="thing" list={shownItems.map((i) => i.id)} noun="things" onDone={load} />
      {showCollection && !showGone && (
        <p className="text-sm text-gray-700 dark:text-life-100" data-things-total>
          {t('{n} things in all, {copies} of them from your Collection, worth {worth}.', { n: items.filter((i) => !i.gone).length + collection.total.copies, copies: collection.total.copies, worth: money(collection.total.worth_cents) })}
        </p>
      )}
      {view ? (view === 'batteries' ? <BatteriesView items={items} /> : view === 'donate' ? <DonatePile onChanged={load} /> : <DonatedList onChanged={load} />) : safeAsk ? (
        <section className={cardClass} aria-label={t('Safe for')} data-safe-found>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{safeAsk.answer === 'no' ? t('{n} marked not {use} safe', { n: safeFound.length, use: t(safeAsk.use) }) : t('{n} marked {use} safe', { n: safeFound.length, use: t(safeAsk.use) })}</h2>
          {safeFound.length === 0 ? (
            <div className="space-y-1 text-sm text-gray-700 dark:text-life-100">
              <p>{safeAsk.answer === 'no' ? t('Nothing is marked not {use} safe.', { use: t(safeAsk.use) }) : t('Nothing is marked {use} safe.', { use: t(safeAsk.use) })}</p>
              <p className="text-xs text-gray-600 dark:text-life-200">{t("Things marked Not sure aren't shown.")}</p>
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
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{showGone && items.length === 0 ? t('Nothing is marked as gone. Open a thing and choose "No longer have it" when you sell it, give it away, throw it out, or it is stolen.')
          : items.length === 0 && !tag ? t('Nothing here yet. Add the first thing you keep.') : t('Nothing matches.')}</div>
      ) : grouped ? (
        <div className="space-y-6">
          {groupsShown.map((g) => (
            <section key={g.name} aria-labelledby={`group-${g.name.replace(/\W+/g, '-')}`} className="space-y-2">
              <h2 id={`group-${g.name.replace(/\W+/g, '-')}`} className="text-lg font-semibold text-life-800 dark:text-life-50">
                {saidGroup(g.name)} <span className="text-sm font-normal text-gray-500 dark:text-life-300">{plural(g.count, '{n} thing', '{n} things')}</span>
              </h2>
              {cards(g.kinds, 'h3')}
            </section>
          ))}
        </div>
      ) : cards(inGroup, 'h2')}
      {copiesShown.length > 0 && (
        <section className={cardClass} aria-label={t('Collection')} data-collection-things>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Collection')} <span className="text-sm font-normal text-gray-500 dark:text-life-300">{plural(copiesShown.length, '{n} copy', '{n} copies')}</span></h2>
          <p className="mb-1 text-xs text-gray-500 dark:text-life-300">{t('Discs, records, printed books and cartridges. They stay in your Collection: open one to change it there.')}</p>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {copiesShown.map((c) => (
              <li key={c.copy_id}>
                <Link to={`/media/${c.media_id}`} className="flex min-h-[44px] w-full items-start gap-2 py-2 text-left">
                  <span className="flex-1">
                    <span className="block text-sm text-gray-800 dark:text-life-50">{c.title}{c.year ? ` (${c.year})` : ''}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300"><Dots parts={[saidFormat(c.format), c.place && <><Icon of="place" /> {c.place}</>]} /></span>
                  </span>
                  {c.worth_cents > 0 && <span className="text-sm text-gray-500 dark:text-life-300">{money(c.worth_cents)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {appSheet}
      {editing && (
        <Modal title={editing.id ? editing.name : t('Add a thing')} onClose={() => setEditing(null)}>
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
        {field.choices.map((c) => <option key={c} value={c}>{saidChoice(c)}</option>)}
        {value && !field.choices.includes(value) && <option value={value}>{value}</option>}
      </select>
    );
  }
  if (field.type === 'yesno') {
    return (
      <select value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(e) => onChange(e.target.value === '' ? '' : e.target.value === 'yes')} className={inputClass}>
        <option value="">-</option><option value="yes">{t('Yes')}</option><option value="no">{t('No')}</option>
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

/**
 * A thing's details when its kind changes: a detail the new kind also has (same name, same sort) goes along; any other detail
 * that had a value is not thrown away but listed, to be kept as one of the thing's own fields.
 */
export function carryDetails(from, to, values) {
  const out = {};
  const left = [];
  for (const f of from?.fields || []) {
    const had = values[f.id];
    if (had === undefined || had === null || had === '') continue;
    const same = (to?.fields || []).find((g) => keyOf(g.name) === keyOf(f.name) && g.type === f.type
      && (f.type !== 'choice' || g.choices.some((c) => keyOf(c) === keyOf(String(had)))));
    if (same) out[same.id] = f.type === 'choice' ? same.choices.find((c) => keyOf(c) === keyOf(String(had))) : had;
    else left.push({ name: f.name, value: f.type === 'yesno' ? (had ? t('Yes') : t('No')) : String(had) });
  }
  return { values: out, left };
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
  const [spotTyped, setSpotTyped] = useState(null);   // words typed under "Where it is" that fit no one spot yet
  const [carried, setCarried] = useState([]);          // details the new kind does not have: kept as this thing's own fields
  // The kinds this form knows: the person's, and any made just now from the picker.
  const [madeNow, setMadeNow] = useState([]);
  const all = [...kinds, ...madeNow.filter((m) => !kinds.some((k) => k.id === m.id))];
  const kind = all.find((k) => k.id === Number(form.kind_id)) || null;
  const picked = kind;
  // "Safe for": what the thing came with, and which uses were changed here. Only those are sent.
  const [safe, setSafe] = useState(() => startSafe(item));
  const [changed, setChanged] = useState([]);
  const hidden = kind ? hiddenIds(kind.fields, form.values) : new Set();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pickKind = (picked) => {
    setMadeNow((list) => (list.some((k) => k.id === picked.id) ? list : [...list, picked]));
    if (picked.id !== Number(form.kind_id) && !item.id) {
      // Another kind has other details: what was typed for the first kind does not carry over (as before).
      setForm((f) => ({ ...f, kind_id: picked.id, values: {} }));
      setSafe(startSafe(null));
      setChanged([]);
    } else if (picked.id !== Number(form.kind_id)) {
      // A saved thing changing kind: the details both kinds have go along, and the rest are kept as its own fields, never dropped.
      const back = picked.id === item.kind_id;
      const next = back ? { values: { ...(item.values || {}) }, left: [] } : carryDetails(kind, picked, form.values);
      const own = (back ? (item.own_fields || []) : form.own).map((o) => ({ ...o }));
      const added = [];
      for (const l of next.left) {
        if (own.some((o) => keyOf(o.name) === keyOf(l.name) && o.value === l.value)) continue;
        const entry = { name: own.some((o) => keyOf(o.name) === keyOf(l.name)) ? `${l.name} (${kind?.name || ''})`.trim() : l.name, value: l.value };
        own.push(entry); added.push(entry.name);
      }
      setCarried(added);
      setForm((f) => ({ ...f, kind_id: picked.id, values: next.values, own }));
      setSafe(startSafe(back ? item : null));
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
  const otherKind = async () => {
    const same = (k) => String(k.name).trim().toLowerCase() === 'other';
    const have = all.find(same);
    if (have) return have;
    const { data } = await axios.post('/api/things/kinds', { name: 'Other' });
    const made = data.filter(same).sort((x, y) => y.id - x.id)[0];
    if (!made) throw new Error('missing');
    return made;
  };
  const askedAbout = kind?.safe_for && error ? useInMessage(error, safe, changed) : null;
  // The message sits under the whole form: bring it into view so a newcomer who taps Save sees why nothing happened.
  const errorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, [error]);
  const submit = async (e) => {
    e.preventDefault();
    // A new place typed under "Where it is" is made now, so Save works in one tap. Only words that fit more than one spot still need a choice.
    let placeId = form.place_id;
    if (spotTyped) {
      const found = matchPlace(places, spotTyped);
      if (found.several) { setError(t('More than one spot fits "{name}". Choose the one you mean from the list.', { name: spotTyped })); return; }
      try {
        if (found.spot) placeId = found.spot.id;
        else {
          let list = places; let at = null;
          for (const name of spotTyped.split(/\s*(?:›|>|\/)\s*/).map((n) => n.trim()).filter(Boolean)) {
            const same = (p) => p.parent_id === at && p.name.toLowerCase() === name.toLowerCase();
            let spot = list.find(same);
            if (!spot) { list = (await axios.post('/api/things/places', { name, parent_id: at })).data; spot = list.filter(same).sort((a, b) => b.id - a.id)[0]; }
            at = spot.id;
          }
          onPlaces(list);
          placeId = at;
        }
      } catch (err) { setError(errorMessage(err, t("Couldn't make that place"))); return; }
    }
    // A name alone saves: with no kind chosen, it goes under "Other" (made the first time it is needed).
    let kind = picked;
    if (!kind) {
      try { kind = await otherKind(); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); return; }
    }
    const badTemp = kind.safe_for ? unreadableTemp(safe, changed) : null;
    if (badTemp) { setError(t('Type only the number for the {temp}, like 450. Nothing was saved yet.', { temp: badTemp })); return; }
    const values = {};
    // Every detail with a value is sent, hidden ones too: a detail that does not apply right now is kept, never erased.
    for (const f of kind.fields) {
      const v = form.values[f.id];
      if (v !== undefined && v !== '' && v !== null) values[f.id] = f.type === 'number' ? Number(v) : v;
    }
    const body = { name: form.name, quantity: form.quantity === '' ? null : Number(form.quantity), unit: form.unit || null,
      place_id: placeId === '' ? null : Number(placeId), low_at: form.low_at === '' ? null : Number(form.low_at), note: form.note || null, values,
      activities: commaList(form.activities), barcode: form.barcode || null,
      insured: form.insured, own_fields: form.own.filter((f) => f.name.trim() || f.value.trim()) };
    if (kind.safe_for && changed.length > 0) body.safe_for = safeToSend(safe, changed);
    if (kind.guard === 'firearm') {
      const price = form.price.trim() === '' ? null : Math.round(Number(form.price.replace(/[^0-9.]/g, '')) * 100);
      if (Number.isNaN(price)) { setError(t('The price is a number, like 649.00')); return; }
      // A serial number kept but not sent with the list this form came from is left as it is.
      body.records = { model: form.model || null, bought_on: form.bought_on || null, bought_at: form.bought_at || null, price_cents: price,
        ...(item.serial_kept && !item.records?.serial ? {} : { serial: form.serial || null }) };
    }
    try {
      const { data } = item.id ? await axios.put(`/api/things/items/${item.id}`, kind.id === item.kind_id ? body : { ...body, kind_id: kind.id }) : await axios.post('/api/things/items', { ...body, kind_id: kind.id });
      await saveTags('thing', data.id, tags);
      onDone(data);
    } catch (err) {
      setError(errorMessage(err, t("Couldn't save")));
    }
  };
  const remove = async () => {
    if (!window.confirm(t('Remove {name}? Projects that used it keep its name.', { name: item.name }))) return;
    await axios.delete(`/api/things/items/${item.id}`).catch(() => {});
    onDone();
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      {(!item.id || !item.guard) && (
        <Field label={t('Kind of thing')}><KindPicker value={form.kind_id} kinds={item.id ? all.filter((k) => !k.guard) : all} onChange={pickKind} /></Field>
      )}
      {carried.length > 0 && (
        <p className="-mt-1 text-xs text-gray-700 dark:text-life-100" data-carried>
          {t('{kind} does not have: {names}. They are kept under "Your own fields on this one".', { kind: saidStarter(kind?.name || ''), names: carried.join(', ') })}
        </p>
      )}
      <Field label={t('What *')}><input required autoFocus={!item.id} value={form.name} onChange={set('name')} placeholder={t('e.g. Blue linen')} className={inputClass} /></Field>
      {!item.id && <p className="-mt-1 text-xs text-gray-500 dark:text-life-300">{t('Only the name is needed. Add details later.')}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('How much (empty: some)')}><input type="number" min="0" step="any" value={form.quantity} onChange={set('quantity')} className={inputClass} /></Field>
        <Field label={t('Unit')}><input list="thing-units" value={form.unit} onChange={set('unit')} placeholder={kind?.unit || t('yd, m, skein, box…')} className={inputClass} /></Field>
      </div>
      <datalist id="thing-units">{['yd', 'm', 'cm', 'in', 'ft', 'g', 'kg', 'oz', 'lb', 'ml', 'l', 'skein', 'spool', 'packet', 'box', 'piece'].map((u) => <option key={u} value={u} />)}</datalist>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Where it is')}>
          <PlacePicker value={form.place_id} places={places} onPlaces={onPlaces} onPending={setSpotTyped} saveAdds onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} />
        </Field>
        <Field label={t('Running low at')}><input type="number" min="0" step="any" value={form.low_at} onChange={set('low_at')} className={inputClass} /></Field>
      </div>
      {kind && kind.fields.some((f) => !hidden.has(f.id)) && (
        <div className="grid grid-cols-2 gap-3 border-t border-life-100 pt-3 dark:border-life-700" data-kind-fields>
          {kind.fields.filter((f) => !hidden.has(f.id)).map((f) => (
            <Field key={f.id} label={`${saidStarter(f.name)}${f.unit ? ` (${f.unit})` : ''}`}>
              <ValueInput field={f} value={form.values[f.id]} onChange={(v) => setForm({ ...form, values: { ...form.values, [f.id]: v } })} />
            </Field>
          ))}
        </div>
      )}
      {kind?.safe_for && <SafeForFields safe={safe} setUse={setUse} errorFor={(use) => (askedAbout === use ? error : null)} />}
      {kind?.guard === 'firearm' && (
        <fieldset className="grid grid-cols-2 gap-3 border-t border-life-100 pt-3 dark:border-life-700" data-gun-records>
          <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t("The gun's records (private to you)")}</legend>
          <Field label={t('Model')}><input value={form.model} onChange={set('model')} className={inputClass} /></Field>
          <Field label={t('Serial number')}><input value={form.serial} onChange={set('serial')} autoComplete="off" className={inputClass} /></Field>
          <Field label={t('Bought on')}><input type="date" value={form.bought_on} onChange={set('bought_on')} className={inputClass} /></Field>
          <Field label={t('Bought from')}><input value={form.bought_at} onChange={set('bought_at')} placeholder={t('The store, or who from')} className={inputClass} /></Field>
          <Field label={t('What it cost')}><input inputMode="decimal" value={form.price} onChange={set('price')} placeholder="0.00" className={inputClass} /></Field>
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("What it's for (with commas between)")}><input value={form.activities} onChange={set('activities')} placeholder={!item.id && kind?.activity ? t('{activity}, from its kind', { activity: kind.activity }) : t('Sewing, Camping')} className={inputClass} /></Field>
        <Field label={t('Barcode on it or its box')}><input inputMode="numeric" value={form.barcode} onChange={set('barcode')} className={inputClass} /></Field>
      </div>
      <Field label={t('Notes')}><textarea rows={2} value={form.note} onChange={set('note')} className={inputClass} /></Field>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={form.insured} onChange={(e) => setForm({ ...form, insured: e.target.checked })} className="h-5 w-5 accent-life-600" /> {t('Insured')}
      </label>
      <fieldset className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700">
        <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Your own fields on this one')}</legend>
        {form.own.map((f, n) => (
          <div key={n} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
            <input aria-label={t('Name of your field')} value={f.name} placeholder={t('Name')} onChange={(e) => setForm({ ...form, own: form.own.map((x, i) => (i === n ? { ...x, name: e.target.value } : x)) })} className={`${inputClass} min-h-[44px]`} />
            <input aria-label={t('Value of your field')} value={f.value} placeholder={t('Value')} onChange={(e) => setForm({ ...form, own: form.own.map((x, i) => (i === n ? { ...x, value: e.target.value } : x)) })} className={`${inputClass} min-h-[44px]`} />
            <button type="button" onClick={() => setForm({ ...form, own: form.own.filter((_, i) => i !== n) })} aria-label={t('Take away the field {name}', { name: f.name || n + 1 })} className="min-h-[44px] min-w-[44px] text-gray-500 hover:text-red-600">✕</button>
          </div>
        ))}
        <button type="button" onClick={() => setForm({ ...form, own: [...form.own, { name: '', value: '' }] })} className="min-h-[44px] text-sm text-life-600 underline dark:text-life-200">{t('+ Add a field of your own')}</button>
      </fieldset>
      <TagPicker value={tags} onChange={setTags} />
      {item.set_aside > 0 && <p className="text-xs text-life-600 dark:text-life-200">{t('{n} {unit} is set aside for projects, leaving {free} free.', { n: item.set_aside, unit: item.unit || '', free: item.free })}</p>}
      {error && !askedAbout && <p ref={errorRef} className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {item.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">{t('Remove')}</button>
          : <Link to="/things/kinds" className="inline-flex min-h-11 items-center text-xs text-life-600 underline dark:text-life-200">{t("Change this kind's fields")}</Link>}
        <button type="submit" className={buttonClass}>{t('Save')}</button>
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
    if (!window.confirm(t('Remove the kind "{name}" and its fields?', { name: k.name }))) return;
    try { done((await axios.delete(`/api/things/kinds/${k.id}`)).data); } catch (err) { setError(errorMessage(err, t("Couldn't remove it"))); }
  };
  const removeField = async (f) => {
    if (!window.confirm(t('Remove the field "{name}"? What was typed into it on every thing goes too.', { name: f.name }))) return;
    try { done((await axios.delete(`/api/things/fields/${f.id}`)).data); } catch (err) { setError(errorMessage(err, t("Couldn't remove it"))); }
  };
  return (
    <div className="space-y-4">
      <Link to="/things" className="inline-flex min-h-11 items-center text-sm text-life-600 underline dark:text-life-200">← {t('Things')}</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Kinds of things')}</h1>
        <button type="button" onClick={() => setModal({ kind: {} })} className={buttonClass}>{t('+ New kind')}</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-200">{t('A kind is whatever you say it is, with the fields you care about. Rename anything, add fields, take them away.')}</p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {kinds.map((k) => (
          <section key={k.id} className={cardClass}>
            <div className="flex items-center gap-2">
              <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{k.icon && <><Mark of={k.icon} />{' '}</>}{saidStarter(k.name)}
                <span className="ml-2 text-xs font-normal text-gray-500 dark:text-life-300">{[plural(k.items, '{n} thing', '{n} things'), k.unit && t('counted in {unit}', { unit: k.unit }), k.activity && t('for {activity}', { activity: saidStarter(k.activity) }), k.safe_for && t('says what it is safe for')].filter(Boolean).join(' · ')}</span></h2>
              <button type="button" onClick={() => setModal({ kind: k })} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('Edit')}</button>
              {k.items === 0 && <button type="button" onClick={() => removeKind(k)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600">{t('Remove')}</button>}
            </div>
            <ul className="mt-2 divide-y divide-life-50 dark:divide-life-700">
              {k.fields.map((f) => (
                <li key={f.id} className="flex items-center gap-2 py-1.5 text-sm">
                  <button type="button" onClick={() => setModal({ field: f })} className="min-h-11 flex-1 text-left text-gray-800 hover:underline dark:text-life-50">{saidStarter(f.name)}{f.shown_for && <span className="block text-xs text-gray-600 dark:text-life-200">{t('Shows only when {field} is {values}', { field: saidStarter(f.shown_for.field), values: f.shown_for.is.map(saidChoice).join(` ${t('or')} `) })}</span>}</button>
                  <span className="text-xs text-gray-500 dark:text-life-300">{f.type === 'choice' ? saidChoices(f.choices) : typeName(f.type)}{f.unit ? ` (${f.unit})` : ''}</span>
                  <button type="button" onClick={() => removeField(f)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Remove the field {name}', { name: saidStarter(f.name) })}>✕</button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setModal({ field: { kind_id: k.id } })} className="inline-flex min-h-11 items-center mt-2 text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add a field')}</button>
          </section>
        ))}
      </div>
      {modal?.kind && <Modal title={modal.kind.id ? modal.kind.name : t('A new kind of thing')} onClose={() => setModal(null)}><KindForm kind={modal.kind} onDone={done} onKinds={setKinds} /></Modal>}
      {modal?.field && <Modal title={modal.field.id ? modal.field.name : t('A new field')} onClose={() => setModal(null)}><FieldForm field={modal.field} onDone={done} /></Modal>}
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
      setApplied(plural(data.added, 'Added {activity} to {n} thing.', 'Added {activity} to {n} things.', { activity: kind.activity }));
      setLacking(0);
      setError('');
      onKinds((await axios.get('/api/things/kinds')).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't add it"))); }
  };
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: form.name, icon: form.icon || null, unit: form.unit || null, activity: form.activity.trim() || null, safe_for: form.safe_for };
    try { onDone((kind.id ? await axios.put(`/api/things/kinds/${kind.id}`, body) : await axios.post('/api/things/kinds', body)).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t("What it's called *")}><input required autoFocus value={form.name} onChange={set('name')} placeholder={t('e.g. Board games')} className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('A picture (an emoji)')}><input value={form.icon} onChange={set('icon')} placeholder="🎲" className={inputClass} /></Field>
        <Field label={t('Usually counted in')}><input value={form.unit} onChange={set('unit')} placeholder={t('yd, skein, box… or nothing')} className={inputClass} /></Field>
      </div>
      <Field label={t('What its things are usually for')}><input list="kind-activities" value={form.activity} onChange={set('activity')} placeholder={t('Sewing, Woodworking, Home repair… or nothing')} className={inputClass} /></Field>
      <datalist id="kind-activities">{kindChoices(mine, offered).map((a) => <option key={a} value={a} />)}</datalist>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('A new thing of this kind starts out for it, so it shows up as gear on a project of that kind.')}</p>
      <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={form.safe_for} onChange={(e) => setForm({ ...form, safe_for: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
        <span>{t("Say what it's safe for")}<span className="block text-xs text-gray-600 dark:text-life-200">{t('Adds oven, microwave and the rest to each thing of this kind.')}</span></span>
      </label>
      {kind.id && kind.activity && lacking > 0 && (
        <button type="button" onClick={addToThings} className={`${quietButtonClass} min-h-[44px]`}>{plural(lacking, "Add this to the {n} thing of this kind that doesn't have it", "Add this to the {n} things of this kind that don't have it")}</button>
      )}
      {applied && <p className="text-sm text-life-700 dark:text-life-100" role="status">{applied}</p>}
      {!kind.id && <p className="text-xs text-gray-500 dark:text-life-300">{t('Add its fields after saving.')}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>{t('Save')}</button></div>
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
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t("What it's called *")}><input required autoFocus value={form.name} onChange={set('name')} placeholder={t('e.g. Color')} className={inputClass} /></Field>
      <Field label={t('What goes in it')}>
        <select value={form.type} onChange={set('type')} disabled={!!field.id} className={inputClass}>{TYPES.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}</select>
      </Field>
      {field.id && <p className="text-xs text-gray-500 dark:text-life-300">{t("What goes in a field can't change once it's made: what's already typed in wouldn't fit.")}</p>}
      {form.type === 'number' && <Field label={t('Measured in (optional)')}><input value={form.unit} onChange={set('unit')} placeholder={t('in, cm, gsm, min…')} className={inputClass} /></Field>}
      {form.type === 'choice' && <Field label={t('The choices, with commas between *')}><input required value={form.choices} onChange={set('choices')} placeholder={t('Woven, Knit, Other')} className={inputClass} /></Field>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>{t('Save')}</button></div>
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
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Places')}</h1>
        {places.length > 0 && <button type="button" onClick={() => setScanning(true)} className={quietButtonClass}><Icon of="scan" /> {t('Scan a sticker')}</button>}
        <Link to="/things/packing" className={quietButtonClass}><Icon of="thing" /> {t('Packing')}</Link>
        <MoreTools>
          {places.length > 0 && <Link to="/things/places/stickers" className={quietButtonClass}>{t('Print stickers')}</Link>}
          <Link to="/things/stickers?blank=40" className={quietButtonClass}>{t('Blank stickers for things')}</Link>
          <Link to="/things/stickers/maker" className={quietButtonClass}>{t('Sticker maker')}</Link>
        </MoreTools>
        <button type="button" onClick={() => setEditing({})} className={buttonClass}>{t('+ New place')}</button>
      </div>
      {places.length === 0 ? (
        <div className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>
          <p>{t("Add a room, then its shelves and bins, so you can find what's in each one.")}</p>
          <HowThisWorks>
            <p>{t('Go as far down as helps you find things.')}</p>
            <p>{t('Put things and collection items in a place, and its page lists them.')}</p>
            <p>{t("Print a sticker for a place and scan it to see what's inside. Only you can open your stickers, once you're signed in.")}</p>
          </HowThisWorks>
        </div>
      ) : (
        <section className={`${cardClass} space-y-2`}>
          {<input value={find} onChange={(e) => setFind(e.target.value)} aria-label={t('Find a place')} placeholder={t('Find a place')} className={`${inputClass} min-h-[44px]`} />}
          {shown.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing matches that.')}</p>}
          <ul className="divide-y divide-life-100 dark:divide-life-700">
            <Long items={shown}>{(p) => (
              <li key={p.id} className="flex items-center gap-2">
                <Link to={`/things/places/${p.id}`} className="flex min-h-[52px] flex-1 items-center gap-2 py-1 text-left hover:underline">
                  <span className="flex-1 text-sm text-gray-800 dark:text-life-50">{p.name}{p.note && <span className="ml-2 text-xs text-gray-500 dark:text-life-300">{p.note}</span>}
                    {word && p.path !== p.name && <span className="block text-xs text-gray-500 dark:text-life-300">{p.path.split(' › ').slice(0, -1).join(' › ')}</span>}</span>
                  <span className="text-xs text-gray-500 dark:text-life-300">{countWords(counts.get(p.id))}</span>
                  <span aria-hidden="true" className="text-gray-500 dark:text-life-300">›</span>
                </Link>
                <button type="button" onClick={() => setEditing(p)} aria-label={t('Change {name}', { name: p.name })} className="min-h-[44px] px-1 text-xs text-life-600 hover:underline dark:text-life-200">{t('Change')}</button>
              </li>
            )}</Long>
          </ul>
        </section>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : t('A new place')} onClose={() => setEditing(null)}>
          <PlaceForm place={editing} places={places} onDone={(data) => { setPlaces(data); setEditing(null); }} />
        </Modal>
      )}
      {scanning && <Modal title={t('Scan a sticker')} onClose={() => setScanning(false)}><ScanSticker /></Modal>}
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
    try { onDone((place.id ? await axios.put(`/api/things/places/${place.id}`, body) : await axios.post('/api/things/places', body)).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  const remove = async () => {
    if (!window.confirm(t("Remove {name}? What's in it stays yours, with no place.", { name: place.name }))) return;
    try { onDone((await axios.delete(`/api/things/places/${place.id}`)).data); } catch (err) { setError(errorMessage(err, t("It wasn't removed. Try again."))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Name *')}><input required autoFocus value={form.name} onChange={set('name')} placeholder={t('Sewing room, Shelf 2, Bin A')} className={inputClass} /></Field>
      <Field label={t('Inside')}>
        <select value={form.parent_id} onChange={set('parent_id')} className={inputClass}>
          <option value="">{t('Nothing: a room or place of its own')}</option>
          {allowed.map((p) => <option key={p.id} value={p.id}>{p.path}</option>)}
        </select>
      </Field>
      <Field label={t('Note')}><input value={form.note} onChange={set('note')} placeholder={t('clear lid, top shelf…')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center justify-between">
        {place.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">{t('Remove')}</button> : <span />}
        <button type="submit" className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

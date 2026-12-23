import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon, { Dots, Mark } from '../components/Icon';
import axios from 'axios';
import Picture from '../components/Picture';
import PlacePicker from '../components/PlacePicker';
import { shrink } from '../components/shrink';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput } from '../components/ui';
import { ItemForm, goneText } from './Things';
import { DonateForm, DropOff, waitingToDonate } from '../components/DonatePile';
import { SafeForSection } from '../components/SafeFor';
import { DueBadge } from './Upkeep';
import Records from '../components/Records';
import Batteries from '../components/Batteries';
import { ThingRecalls } from '../components/Recalls';
import ThingPieces from '../components/ThingPieces';
import ThingLinks from '../components/ThingLinks';
import { lastUsedText, todayHere } from '../ago';
import { rich } from '../components/Rich';
import { dateLocale, t } from '../lang.js';
import { saidAmount, saidChoice, saidStarter } from '../saidThings.js';
import NoteText from '../components/NoteText';

const dayText = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

/** Who has a thing that is lent out: the value of a field called "Lent to" on its kind, when it has one filled in. */
function lentOut(item, kinds) {
  const field = kinds.find((k) => k.id === item.kind_id)?.fields?.find((f) => /^lent to$/i.test(f.name.trim()));
  const who = field ? item.values?.[field.id] : null;
  return field && who ? { field, who: String(who) } : null;
}

/** One line of a thing's (or a copy's) history, in words. */
export function historyLine(h) {
  if (h.what === 'added') return h.to_place ? t('Added, in {place}', { place: h.to_place }) : t('Added');
  if (h.what === 'moved') {
    if (!h.to_place) return t('Taken out of {place}', { place: h.from_place });
    return h.from_place ? t('Moved from {from} to {to}', { from: h.from_place, to: h.to_place }) : t('Put in {place}', { place: h.to_place });
  }
  const what = [h.project && t('for {project}', { project: h.project }), h.activity && !h.project?.includes(h.activity) && `(${saidStarter(h.activity)})`].filter(Boolean).join(' ');
  return what ? t('Used {what}', { what }) : t('Used');
}
/** Where an unfinished project is at, in the same words as the Projects page. */
const PROJECT_STATUS = { idea: t('An idea'), planned: t('Planned'), active: t('Working on it'), paused: t('Paused') };
const HISTORY_ICONS = { added: 'plan', moved: 'moved', used: 'session' };

export function HistoryList({ history }) {
  if (!history.length) return <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing yet.')}</p>;
  return (
    <ol className="space-y-2" aria-label={t('History')}>
      {history.map((h) => (
        <li key={h.id} className="flex gap-2 text-sm">
          <span aria-hidden="true" className="w-5 text-center"><Icon of={HISTORY_ICONS[h.what]} size={16} /></span>
          <span className="flex-1 text-gray-800 dark:text-life-50">
            {h.what === 'used' && h.project_id ? <>{rich(t('Used for {project}'), { project: <Link to={`/projects/${h.project_id}`} className="underline">{h.project}</Link> })}</>
              : h.what === 'used' && h.job ? <>{rich(t('Used for {job}'), { job: h.job_id ? <Link to={`/things/upkeep/${h.job_id}`} className="underline">{h.job}</Link> : h.job })}</>
                : historyLine(h)}
            {h.note && <span className="block text-xs text-gray-500 dark:text-life-300"><NoteText of={h.note} /></span>}
          </span>
          <span className="whitespace-nowrap text-xs text-gray-500 dark:text-life-300">{dayText(h.day)}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * One thing: its photo, where it is (and moving it), what it's for, its sticker, and its history: where it
 * has been, and every time it was used.
 */
export default function Thing() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [item, setItem] = useState(undefined);
  const [history, setHistory] = useState([]);
  const [kinds, setKinds] = useState([]);
  const [places, setPlaces] = useState([]);
  const [modal, setModal] = useState(null);       // 'edit', 'use' or 'gone'
  const [jobs, setJobs] = useState([]);
  const [routines, setRoutines] = useState([]);
  const [onProjects, setOnProjects] = useState([]);   // the unfinished projects it is on
  const [error, setError] = useState('');
  const [quick, setQuick] = useState(null);       // { rec, details }: the use the last tap recorded, while it can still be taken back
  const [offer, setOffer] = useState(0);          // goes up when the check of its pieces should be offered (a lent thing came back)
  const picker = useRef(null);

  const load = useCallback(() => {
    axios.get(`/api/things/items/${id}`).then(({ data }) => setItem(data)).catch(() => setItem(null));
    axios.get(`/api/things/items/${id}/history`).then(({ data }) => setHistory(data)).catch(() => setHistory([]));
  }, [id]);
  const loadJobs = useCallback(() => {
    axios.get('/api/things/upkeep').then(({ data }) => setJobs(data.filter((j) => j.item?.id === id || j.tools.some((x) => x.id === id) || j.supplies.some((x) => x.item_id === id)))).catch(() => {});
  }, [id]);
  useEffect(() => {
    load();
    axios.get('/api/things/kinds').then(({ data }) => setKinds(data)).catch(() => {});
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {});
    axios.get(`/api/routines/for-thing/${id}`).then(({ data }) => setRoutines(data)).catch(() => setRoutines([]));
    axios.get(`/api/things/items/${id}/projects`).then(({ data }) => setOnProjects(data)).catch(() => setOnProjects([]));
    loadJobs();
  }, [load, loadJobs, id]);

  if (item === undefined) return null;
  if (item === null) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That thing isn't here anymore. It may have been deleted.")} <Link to="/things" className="underline">{t('All things')}</Link></p>;

  const move = async (placeId) => {
    setError('');
    try { setItem((await axios.post(`/api/things/items/${id}/move`, { place_id: placeId === '' ? null : placeId })).data); load(); } catch (err) { setError(errorMessage(err, t("Couldn't move it"))); }
  };
  const photo = async (file) => {
    if (!file) return;
    setError('');
    try { setItem((await axios.put(`/api/things/items/${id}/photo`, { data: await shrink(file) })).data); } catch (err) { setError(errorMessage(err, t("The photo couldn't be kept"))); }
  };
  const takeBack = async () => {
    setError('');
    try { setItem((await axios.delete(`/api/things/items/${id}/gone`)).data); load(); } catch (err) { setError(errorMessage(err, t("Couldn't undo that"))); }
  };
  const takeOffDonate = async () => {
    setError('');
    try { setItem((await axios.delete(`/api/things/items/${id}/donate`)).data); load(); } catch (err) { setError(errorMessage(err, t("Couldn't take that off"))); }
  };
  const usedIt = async () => {
    setError('');
    try { const { data } = await axios.post(`/api/things/items/${id}/uses`, {}); setHistory(data); setQuick({ rec: Math.max(...data.map((h) => h.id)), details: false }); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  const undoUsed = async () => {
    setError('');
    try { setHistory((await axios.delete(`/api/things/uses/${quick.rec}`)).data); setQuick(null); } catch (err) { setError(errorMessage(err, t("Couldn't undo that"))); }
  };
  const lastUsed = history.filter((h) => h.what === 'used').map((h) => h.day).sort().pop() ?? null;
  const removePhoto = async () => { setItem((await axios.delete(`/api/things/items/${id}/photo`)).data); };
  const lent = lentOut(item, kinds);
  // The details of its kind that have something in them and apply to it (the ones that do not apply come in `hidden_fields`).
  const details = (kinds.find((k) => k.id === item.kind_id)?.fields ?? []).filter((f) => !item.hidden_fields?.includes(f.id) && item.values?.[f.id] !== undefined && item.values[f.id] !== null && item.values[f.id] !== '');
  const detailText = (f) => { const v = item.values[f.id]; return f.type === 'yesno' ? (v ? t('Yes') : t('No')) : `${f.type === 'choice' ? saidChoice(v) : v}${f.type === 'number' && f.unit ? ` ${f.unit}` : ''}`; };
  // It came back: the "Lent to" field is emptied, and the check of its pieces is offered.
  const cameBack = async () => {
    setError('');
    const values = { ...item.values };
    delete values[lent.field.id];
    try {
      setItem((await axios.put(`/api/things/items/${id}`, { name: item.name, quantity: item.quantity, unit: item.unit, place_id: item.place_id, low_at: item.low_at, note: item.note, values })).data);
      setOffer((n) => n + 1);
    } catch (err) { setError(errorMessage(err, t("Couldn't change that"))); }
  };

  return (
    <div className="space-y-4">
      <Link to="/things" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Things')}</Link>
      <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className={`${cardClass} space-y-3`}>
          {item.photo ? (
            <Picture src={`/api/things/items/${id}/photo?v=${encodeURIComponent(item.updated_at)}${history.length}`} alt={item.name} className="max-h-80 w-full rounded-xl object-contain" />
          ) : (
            <button type="button" onClick={() => picker.current?.click()} className="flex h-36 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed md:aspect-[4/3] md:h-auto border-life-200 text-sm text-life-600 dark:border-life-700 dark:text-life-200">
              {item.icon ? <span className="text-3xl"><Mark of={item.icon} size={32} /></span> : <Icon of="scan" size={32} />}{t('Add a photo')}
            </button>
          )}
          <input ref={picker} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => photo(e.target.files?.[0])} />
          {item.photo && (
            <div className="flex gap-2 text-xs">
              <button type="button" onClick={() => picker.current?.click()} className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Another photo')}</button>
              <button type="button" onClick={removePhoto} className="text-gray-500 hover:underline dark:text-life-300">{t('Remove it')}</button>
            </div>
          )}
        </section>

        <section className={`${cardClass} space-y-3`}>
          <div className="flex flex-wrap items-start gap-2">
            <div className="mr-auto">
              <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{item.name}</h1>
              <p className="text-xs text-gray-500 dark:text-life-300"><Dots parts={[<span key="kind">{item.icon && <><Mark of={item.icon} />{' '}</>}{saidStarter(item.kind)}</span>, item.amount !== 'some' && saidAmount(item.amount)]} /></p>
            </div>
            {!item.gone && <button type="button" onClick={usedIt} className={buttonClass}><Icon of="session" /> {t('I used it')}</button>}
            <button type="button" onClick={() => setModal('edit')} className={quietButtonClass}>{t('Change')}</button>
          </div>
          {!item.gone && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0 text-sm" data-did>
              {quick ? (
                <>
                  <span role="status" className="text-gray-700 dark:text-life-100">{t('Used it today')}</span>
                  <button type="button" onClick={undoUsed} className="inline-flex min-h-[44px] items-center text-life-600 underline dark:text-life-200">{t('Undo')}</button>
                  {!quick.details && <button type="button" onClick={() => setModal('use')} className="inline-flex min-h-[44px] items-center text-life-600 underline dark:text-life-200">{t('Add details')}</button>}
                </>
              ) : (
                <span className="text-xs text-gray-500 dark:text-life-300" data-last-done>{lastUsedText(lastUsed, todayHere())}</span>
              )}
            </div>
          )}
          {item.gone && (
            <div className="space-y-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-gone>
              <p>{t('No longer have it: {how}', { how: goneText(item.gone) })}</p>
              <button type="button" onClick={takeBack} className="min-h-[44px] rounded-xl border border-honey-700 px-3 text-sm">{t('I have it again')}</button>
            </div>
          )}
          {waitingToDonate(item) && (
            <div className="space-y-2 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-700 dark:bg-life-700 dark:text-life-100" role="status" data-donate>
              <p>{t('To donate: {place}', { place: item.donate.place })}{item.donate.note ? <>. <NoteText of={item.donate.note} /></> : ''}</p>
              <div className="flex flex-wrap items-center gap-2">
                <DropOff item={item} onDone={(saved) => { setItem(saved); load(); }} onError={setError} />
                <button type="button" onClick={() => setModal('donate')} className={quietButtonClass}>{t('Change place')}</button>
                <button type="button" onClick={takeOffDonate} className={quietButtonClass}>{t('Take the mark off')}</button>
              </div>
            </div>
          )}
          {item.safe_for_on && item.safe_for && <SafeForSection answers={item.safe_for} />}
          <Field label={t('Where it is')}>
            <PlacePicker value={item.place_id ?? ''} places={places} onPlaces={setPlaces} onChange={move} asks />
          </Field>
          <div className="text-sm">
            <span className="text-xs font-medium text-gray-600 dark:text-life-200">{t("What it's for")}</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {item.activities.length ? item.activities.map((a) => <Link key={a} to={`/things/activities?name=${encodeURIComponent(a)}`} className="rounded-full bg-life-50 px-2.5 py-0.5 text-life-700 hover:bg-life-100 dark:bg-life-700 dark:text-life-100">{saidStarter(a)}</Link>)
                : <button type="button" onClick={() => setModal('edit')} className="inline-flex min-h-11 items-center text-xs text-life-600 underline dark:text-life-200">{t("Say what it's for")}</button>}
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-life-300">
            {[t('Asset {n}', { n: item.asset_no }), item.insured && t('Insured'), item.barcode && t('Barcode {code}', { code: item.barcode }), item.code ? t('Has its Life Is sticker') : null].filter(Boolean).join(' · ')}
            {' '}<Link to={`/things/stickers?ids=${id}`} className="text-life-600 underline dark:text-life-200">{item.code ? t('Print its sticker again') : t('Print a sticker for it')}</Link>
          </p>
          {details.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm" aria-label={t('Details')} data-details-list>
              {details.map((f) => (
                <div key={f.id} className="contents"><dt className="text-xs font-medium text-gray-600 dark:text-life-200">{saidStarter(f.name)}</dt><dd className="break-words text-gray-800 dark:text-life-50">{detailText(f)}</dd></div>
              ))}
            </dl>
          )}
          {item.own_fields.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm" aria-label={t('Your own fields')}>
              {item.own_fields.map((f) => (
                <div key={f.name} className="contents"><dt className="text-xs font-medium text-gray-600 dark:text-life-200">{f.name}</dt><dd className="break-words text-gray-800 dark:text-life-50">{f.value}</dd></div>
              ))}
            </dl>
          )}
          {item.note && <p className="whitespace-pre-line text-sm text-gray-700 dark:text-life-100"><NoteText of={item.note} /></p>}
          {!item.gone && (
            <div className="flex flex-wrap gap-2">
              {!item.guard && !waitingToDonate(item) && <button type="button" onClick={() => setModal('donate')} className={`${quietButtonClass} min-h-[44px]`} data-donate-button>{t('Donate')}</button>}
              <button type="button" onClick={() => setModal('gone')} className={`${quietButtonClass} min-h-[44px]`}>{t('No longer have it')}</button>
            </div>
          )}
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        </section>
      </div>

      <ThingRecalls itemId={id} key={`${id}-${item.updated_at}`} />

      <Records item={item} onChanged={(saved) => (saved ? setItem(saved) : load())} />

      {/* Power: the batteries it takes, what it powers and what charges it, in one card. */}
      <section className={`${cardClass} space-y-3`} aria-label={t('Power')} data-power>
        <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Power')}</h2>
        <Batteries item={item} key={`batteries-${item.id}-${item.updated_at}`} onChanged={(saved) => (saved ? setItem(saved) : load())} />
        {!item.guard && <ThingLinks item={item} key={`links-${item.id}`} />}
      </section>

      {!item.guard && <ThingPieces item={item} lent={lent?.who ?? null} onBack={cameBack} offer={offer} onChanged={loadJobs} />}

      {item.guard && <Sharing item={item} />}

      {jobs.length > 0 && (
        <section className={cardClass} aria-label={t('Upkeep')}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Upkeep')}</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {jobs.map((j) => (
              <li key={j.id} className="flex items-center gap-2 py-1.5 text-sm">
                <Link to={`/things/upkeep/${j.id}`} className="flex-1 text-gray-800 hover:underline dark:text-life-50">{j.name}
                  <span className="text-xs text-gray-500 dark:text-life-300"> · {j.item?.id === id ? t('for this') : t('needs this')}</span></Link>
                <DueBadge job={j} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {onProjects.length > 0 && (
        <section className={cardClass} aria-label={t('Projects')} data-section="on-projects">
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Projects')}</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {onProjects.map((p) => (
              <li key={p.id}><Link to={`/projects/${p.id}`} className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 hover:underline dark:text-life-50">
                <span className="min-w-0 flex-1">{p.name}</span>
                <span className="text-xs text-gray-500 dark:text-life-300">{PROJECT_STATUS[p.status]}</span></Link></li>
            ))}
          </ul>
        </section>
      )}

      {routines.length > 0 && (
        <section className={cardClass} aria-label={t('Used in')} data-section="used-in">
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Used in')}</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {routines.map((r) => (
              <li key={`${r.routine_id}-${r.time}`}><Link to="/routines" className="flex min-h-[44px] items-center text-sm text-gray-800 hover:underline dark:text-life-50">{r.title}</Link></li>
            ))}
          </ul>
        </section>
      )}

      <section className={cardClass}>
        <h2 className="mb-2 font-semibold text-life-800 dark:text-life-50">{t('Its history')}</h2>
        <HistoryList history={history} />
      </section>

      {modal === 'edit' && (
        <Modal title={t('Change {name}', { name: item.name })} onClose={() => setModal(null)}>
          <ItemForm item={item} kinds={kinds} places={places} onPlaces={setPlaces} onDone={() => { setModal(null); axios.get(`/api/things/items/${id}`).then(({ data }) => { if (lent && !lentOut(data, kinds)) setOffer((n) => n + 1); setItem(data); load(); }).catch(() => navigate('/things')); }} />
        </Modal>
      )}
      {modal === 'donate' && (
        <Modal title={t('Donate {name}', { name: item.name })} onClose={() => setModal(null)}>
          <DonateForm item={item} onDone={(saved) => { setItem(saved); setModal(null); load(); }} />
        </Modal>
      )}
      {modal === 'gone' && (
        <Modal title={t('No longer have {name}', { name: item.name })} onClose={() => setModal(null)}>
          <GoneForm item={item} onDone={(saved) => { setItem(saved); setModal(null); load(); }} />
        </Modal>
      )}
      {modal === 'use' && (
        <Modal title={t('Using {name}', { name: item.name })} onClose={() => setModal(null)}>
          <UseForm item={item} replace={quick?.rec ?? null} onDone={(h) => { setHistory(h); setQuick(quick ? { rec: Math.max(...h.map((e) => e.id)), details: true } : null); setModal(null); }} />
        </Modal>
      )}
    </div>
  );
}

/** Who can see a gun or ammunition: only the person who keeps it, and the people picked here. Each pick is kept as it is made. */
function Sharing({ item }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { axios.get(`/api/things/items/${item.id}/sharing`).then(({ data }) => setState(data)).catch(() => setState(false)); }, [item.id]);
  if (state === null || state === false) return null;
  const toggle = async (id) => {
    setError('');
    const people = state.people.includes(id) ? state.people.filter((p) => p !== id) : [...state.people, id];
    try { setState({ ...state, ...(await axios.put(`/api/things/items/${item.id}/sharing`, { people })).data }); } catch (err) { setError(errorMessage(err, t("Couldn't change who sees it"))); }
  };
  return (
    <section className={`${cardClass} space-y-1`} aria-label={t('Who can see this')} data-sharing>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Who can see this')}</h2>
      <p className="text-sm text-gray-600 dark:text-life-100">
        {state.people.length === 0 ? t('Only you. It is kept out of search, the Home page and every report, and nobody else in the house can see it.')
          : t('You, and the people checked below. They can look at it, with its photo and serial number, but not change it.')}
      </p>
      {state.choices.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Nobody else has signed in here.')}</p> : (
        <ul>
          {state.choices.map((c) => (
            <li key={c.id}><label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50">
              <input type="checkbox" checked={state.people.includes(c.id)} onChange={() => toggle(c.id)} className="h-5 w-5 flex-none accent-life-600" /> {c.name}
            </label></li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}

/** Dollars as typed ("1,200", "$50.5") to whole cents; null when nothing is typed, NaN when it is not an amount. */
const centsOf = (text) => {
  const t = String(text).replace(/[$,\s]/g, '');
  if (t === '') return null;
  return /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
};

/** "No longer have it": how it went, on which day, to whom (in your own words) and for how much. It stays on file and can be undone. */
function GoneForm({ item, onDone }) {
  const [form, setForm] = useState({ how: 'sold', day: toDateInput(new Date()), to: '', price: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const cents = form.how === 'sold' ? centsOf(form.price) : null;
    if (Number.isNaN(cents)) { setError(t('An amount is a number, like 250 or 79.99')); return; }
    try { onDone((await axios.post(`/api/things/items/${item.id}/gone`, { how: form.how, day: form.day, to: form.to || null, price_cents: cents })).data); } catch (err) { setError(errorMessage(err, t("Couldn't keep that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-200">{t('It leaves your lists and totals, but the record is kept. You can undo this from its page.')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('What happened')}>
          <select value={form.how} onChange={set('how')} className={`${inputClass} min-h-[44px]`}>
            <option value="sold">{t('Sold')}</option><option value="given">{t('Given away')}</option>{!item.guard && <option value="thrown">{t('Thrown out')}</option>}<option value="stolen">{t('Stolen')}</option>
          </select>
        </Field>
        <Field label={t('Which day')}><input type="date" required value={form.day} onChange={set('day')} className={`${inputClass} min-h-[44px]`} /></Field>
      </div>
      <Field label={item.guard ? t('Who to, or a note (a name, a report number)') : t('Who to (if you want to say)')}><input value={form.to} onChange={set('to')} maxLength={200} placeholder={item.guard ? t('a name, a report number…') : t('a neighbor, the thrift store…')} className={`${inputClass} min-h-[44px]`} /></Field>
      {form.how === 'sold' && <Field label={t('Sold for (dollars)')}><input inputMode="decimal" value={form.price} onChange={set('price')} placeholder="50" className={`${inputClass} min-h-[44px]`} /></Field>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Keep it')}</button></div>
    </form>
  );
}

/** A time it was used: the day, the project (whose activity comes with it) or just an activity, and a note. */
function UseForm({ item, onDone, replace = null }) {
  const [projects, setProjects] = useState([]);
  const [form, setForm] = useState({ day: toDateInput(new Date()), project_id: '', activity: item.activities.length === 1 ? item.activities[0] : '', note: '' });
  const [error, setError] = useState('');
  const cleared = useRef(false);
  useEffect(() => { axios.get('/api/projects').then(({ data }) => setProjects(data.filter((p) => !['done', 'dropped'].includes(p.status)))).catch(() => {}); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      // Filling in a one-tap use replaces it: take the quick one back first, so there is one record for one use.
      if (replace && !cleared.current) { await axios.delete(`/api/things/uses/${replace}`); cleared.current = true; }
      onDone((await axios.post(`/api/things/items/${item.id}/uses`, { day: form.day, project_id: form.project_id === '' ? null : Number(form.project_id), activity: form.activity || null, note: form.note || null })).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't keep that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('When')}><input type="date" required value={form.day} onChange={set('day')} className={inputClass} /></Field>
        <Field label={t('For a project')}>
          <select value={form.project_id} onChange={set('project_id')} className={inputClass}>
            <option value="">{t('No project')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.activity ? ` (${saidStarter(p.activity)})` : ''}</option>)}
          </select>
        </Field>
      </div>
      {form.project_id === '' && (
        <Field label={t('For an activity')}>
          <input list="use-activities" value={form.activity} onChange={set('activity')} placeholder={t('Gardening, Repairs…')} className={inputClass} />
          <datalist id="use-activities">{item.activities.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
      )}
      <Field label={t('A note')}><input value={form.note} onChange={set('note')} placeholder={t('what it was for, how it went')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Keep it')}</button></div>
    </form>
  );
}

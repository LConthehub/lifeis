import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon, { Mark, hasIcon } from '../components/Icon';
import axios from 'axios';
import Scanner from '../components/Scanner';
import PlacePicker from '../components/PlacePicker';
import { KindPicker } from '../components/ListPicker';
import { shrink } from '../components/shrink';
import NameNowChoice from '../components/NameNowChoice';
import { isVagueName } from '../components/vagueName';
import { inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from '../components/ui';
import { rich } from '../components/Rich';
import { t } from '../lang.js';
import { saidStarter } from '../saidThings.js';

const iconFor = (type) => (hasIcon(type) ? type : 'other');
// What a copy is on when the look-up didn't say.
const USUAL_FORMAT = { film: 'DVD', show: 'DVD', music: 'CD', game: 'Game', other: 'Other' };
const SAME_SCAN_MS = 3000;

/**
 * Filling one place: scan, or type, one thing after another, and each goes here. Something you already have
 * is moved here (its history remembers where from); something new is looked up where it can be and added;
 * a place's sticker switches to that place. Nothing is asked between scans unless a name is needed.
 */
export default function FillPlace() {
  const navigate = useNavigate();
  const placeId = Number(useParams().id);
  const [places, setPlaces] = useState(null);
  const [kinds, setKinds] = useState(null);
  const [kindId, setKindId] = useState('');
  const [bookFormat, setBookFormat] = useState('Paperback');
  const [can, setCan] = useState(null);
  const [log, setLog] = useState([]);              // newest first: { key, icon, text, note, tone, item_id, media_id, ask }
  const [typed, setTyped] = useState('');
  const [vagueTyped, setVagueTyped] = useState(false);   // the typed name is vague: ask before it is saved
  const typedBox = useRef(null);
  const [round, setRound] = useState(0);
  const last = useRef({ code: '', at: 0 });
  const camera = useRef(null);
  const gallery = useRef(null);
  const busy = useRef(Promise.resolve());

  const loadKinds = useCallback(() => axios.get('/api/things/kinds').then(({ data }) => {
    setKinds(data);
    setKindId((now) => now || (data.find((k) => /household|stuff|things/i.test(k.name)) ?? data[0])?.id || '');
  }), []);
  useEffect(() => {
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => setPlaces([]));
    loadKinds().catch(() => setKinds([]));
    axios.get('/api/lookups').then(({ data }) => setCan(data)).catch(() => setCan({}));
  }, [loadKinds]);

  const place = places?.find((p) => p.id === placeId);
  const note = (entry) => {
    const key = `${Date.now()}-${Math.random()}`;
    setLog((list) => [{ key, ...entry }, ...list].slice(0, 200));
    return key;
  };
  const change = (key, patch) => setLog((list) => list.map((e) => (e.key === key ? { ...e, ...patch } : e)));

  /** A new thing, here. */
  const addThing = async (name, extra = {}) => (await axios.post('/api/things/items', { kind_id: Number(kindId), name, place_id: placeId, ...extra })).data;
  /** A new title with its copy, here. */
  const addTitle = async (start, format, barcode) => (await axios.post('/api/media', { ...start, copy: { format, place_id: placeId, barcode } })).data;

  /** What a new barcode is, from outside, when looking that kind of thing up is turned on. */
  const lookUp = async (barcode, isbn) => {
    if (isbn && can?.books) {
      const { data: { book } } = await axios.get('/api/lookups/book', { params: { code: barcode } });
      return book ? { type: 'book', title: book.title, creator: book.creator || null, genres: book.genres || [] } : null;
    }
    if (!isbn && can?.titles) {
      const { data: { title } } = await axios.get('/api/lookups/title', { params: { code: barcode } });
      return title ? { type: title.type, title: title.title, creator: title.creator, year: title.year, format: title.format } : null;
    }
    return null;
  };

  const handle = async (code) => {
    const { data } = await axios.get('/api/things/scan', { params: { code } });
    if (data.kind === 'place') {
      note({ icon: 'place', text: t('Now filling {place}', { place: data.place.path }), tone: 'quiet' });
      navigate(`/things/places/${data.place.id}/fill`, { replace: true });
      return;
    }
    if (data.kind === 'thing') {
      const it = data.item;
      if (it.place_id === placeId) { note({ icon: it.icon || 'thing', text: it.name, note: t('already here'), tone: 'quiet', item_id: it.id }); return; }
      await axios.post(`/api/things/items/${it.id}/move`, { place_id: placeId });
      note({ icon: it.icon || 'thing', text: it.name, note: it.place ? t('moved here from {place}', { place: it.place }) : t('put here'), tone: 'moved', item_id: it.id });
      return;
    }
    if (data.kind === 'copies') {
      const away = data.copies.find((c) => c.place_id !== placeId);
      const shown = data.copies[0];
      if (!away) { note({ icon: iconFor(shown.type), text: shown.title, note: t('already here'), tone: 'quiet', media_id: shown.media_id }); return; }
      await axios.post(`/api/media/copies/${away.copy_id}/move`, { place_id: placeId });
      note({ icon: iconFor(away.type), text: away.title, note: away.place ? t('moved here from {place}', { place: away.place }) : t('put here'), tone: 'moved', media_id: away.media_id });
      return;
    }
    if (data.kind === 'new-sticker') {
      note({ icon: 'tag', text: t('A new sticker'), note: t('what is it on?'), tone: 'ask', ask: { code: data.code } });
      return;
    }
    // Not yours yet: looked up if that's turned on, else a name is asked for, keeping the barcode.
    // A look-up can take a while, so the scan shows at once and its line is filled in when the answer comes.
    const looking = (data.isbn ? can?.books : can?.titles) && true;
    const line = looking ? note({ icon: 'search', text: t('Barcode {code}', { code: data.barcode }), note: t('looking it up…'), tone: 'quiet' }) : null;
    const say = (entry) => (line ? change(line, entry) : note(entry));
    let found = null;
    let trouble = null;
    try { found = await lookUp(data.barcode, data.isbn); } catch (err) { trouble = errorMessage(err, t("It couldn't be looked up just now")); }
    try {
      if (found && found.type !== 'other') {
        const format = found.type === 'book' ? bookFormat : (found.format || USUAL_FORMAT[found.type]);
        const { format: _f, ...start } = found;
        const made = await addTitle(start, format, data.barcode);
        say({ icon: iconFor(found.type), text: found.title, note: t('added · {format}', { format: format ? t(format) : format }), tone: 'added', media_id: made.id });
        return;
      }
      if (found) {
        // A look-up name like "Green box" is kept, flagged, and the line asks for a better one.
        const vague = isVagueName(found.title);
        const made = await addThing(found.title, { barcode: data.barcode, ...(vague ? { needs_name: true } : {}) });
        say({ icon: made.icon || 'thing', text: made.name, note: vague ? t('added, needs a name') : t('added'), tone: 'added', item_id: made.id, photo: true, ...(vague ? { thing: made, naming: true } : {}) });
        return;
      }
    } catch (err) {
      say({ icon: 'warning', text: t('Barcode {code}', { code: data.barcode }), note: errorMessage(err, t("Couldn't put that here")), tone: 'trouble' });
      return;
    }
    // Not looked up is not the same as not known: say which, and ask its name either way.
    say({ icon: 'unknown', text: t('Barcode {code}', { code: data.barcode }), note: trouble ? t('{trouble}. What is it?', { trouble: trouble.replace(/\.$/, '') }) : t('not known: what is it?'), tone: 'ask', ask: { barcode: data.barcode, isbn: data.isbn } });
  };

  // One at a time, in the order they were scanned, and the same code twice in a moment only once.
  const take = useCallback((code) => {
    const now = Date.now();
    const same = code === last.current.code && now - last.current.at < SAME_SCAN_MS;
    last.current = { code, at: now };
    setTimeout(() => setRound((r) => r + 1), 900);
    if (same) return;
    busy.current = busy.current.then(() => handle(code)).catch((err) => note({ icon: 'warning', text: code, note: errorMessage(err, t("Couldn't put that here")), tone: 'trouble' }));
  }, [placeId, kindId, bookFormat, can]); // eslint-disable-line react-hooks/exhaustive-deps

  const typedIn = (e, later = false) => {
    e.preventDefault();
    const name = typed.trim();
    if (!name) return;
    if (!later && isVagueName(name)) { setVagueTyped(true); return; }
    setTyped('');
    setVagueTyped(false);
    busy.current = busy.current.then(async () => {
      // A name you already have is that thing: it moves here, and is not added a second time.
      // A name like "Box", left to be named later, could be anything: it never moves something else.
      const { data: same } = later ? { data: [] } : await axios.get('/api/things/same-name', { params: { name } });
      if (same.length === 1) { await moveOwned(same[0]); return; }
      if (same.length > 1) {
        note({ icon: 'thing', text: name, note: t('You have {n} of these. Which one is it?', { n: same.length }), tone: 'ask', pick: { name, matches: same, later } });
        return;
      }
      const made = await addThing(name, later ? { needs_name: true } : {});
      note({ icon: made.icon || 'thing', text: made.name, note: later ? t('added, needs a name') : t('added as {kind}', { kind: saidStarter(made.kind) }), tone: 'added', item_id: made.id, photo: true });
    }).catch((err) => note({ icon: 'warning', text: name, note: errorMessage(err, t("Couldn't add that")), tone: 'trouble' }));
  };

  /** A thing you already have, brought here: said plainly, so it is never mistaken for a new one. */
  const moveOwned = async (it, key = null) => {
    const say = (entry) => (key ? change(key, { ask: null, pick: null, ...entry }) : note(entry));
    if (it.place_id === placeId) { say({ icon: it.icon || 'thing', text: t('{name} is already here.', { name: it.name }), tone: 'quiet', item_id: it.id }); return; }
    await axios.post(`/api/things/items/${it.id}/move`, { place_id: placeId });
    say({ icon: it.icon || 'thing', text: t('Moved {name} here.', { name: it.name }), note: it.place ? t('It was in {place}.', { place: it.place }) : null, tone: 'moved', item_id: it.id });
  };

  /**
   * Snap photos fast: each photo becomes a thing here at once, named "New thing" until the person names it (or
   * leaves it for later). The photo is shrunk on the phone and kept in Life Is; it is sent nowhere else.
   */
  const snap = (files) => {
    for (const file of Array.from(files ?? [])) {
      busy.current = busy.current.then(async () => {
        const made = await addThing('New thing', { needs_name: true });
        await axios.put(`/api/things/items/${made.id}/photo`, { data: await shrink(file) });
        note({ icon: made.icon || 'thing', text: made.name, note: t('added with its photo'), tone: 'added', item_id: made.id, thing: made, naming: true });
      }).catch((err) => note({ icon: 'warning', text: t('A photo'), note: errorMessage(err, t("Couldn't put that here")), tone: 'trouble' }));
    }
    if (camera.current) camera.current.value = '';
    if (gallery.current) gallery.current.value = '';
  };

  const turnOnLookups = async () => {
    const { data } = await axios.put('/api/lookups', { books: true, ...(can.title_services ? { titles: true } : {}) });
    setCan(data);
  };

  if (!places || !kinds) return null;
  if (!place) return <p className="text-sm text-gray-500 dark:text-life-300">{t("That place isn't here anymore. It may have been deleted.")} <Link to="/things/places" className="underline">{t('All places')}</Link></p>;
  const lookupsOff = can?.available && (!can.books || (can.title_services && !can.titles));
  const kind = kinds.find((k) => k.id === Number(kindId));

  return (
    <div className="space-y-4">
      <Link to={`/things/places/${placeId}`} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {place.name}</Link>
      <div>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Filling {place}', { place: place.name })}</h1>
        {place.path !== place.name && <p className="text-xs text-gray-500 dark:text-life-300">{place.path}</p>}
        <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
          {t("Scan each thing here, or type its name. What you already have is moved here; what's new is added. Scan another place's sticker to move on to it.")}
          {' '}{rich(t('{walk} to add photos, values and serial numbers.'), { walk: <Link to={`/things/places/${placeId}/walk`} className="underline">{t("Walk through what's here")}</Link> })}
        </p>
      </div>

      <section className={`${cardClass} grid gap-3 sm:grid-cols-3`} aria-label={t('How new things go in')}>
        <label className="block space-y-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('Filling')}
          <PlacePicker value={placeId} places={places} onPlaces={setPlaces} onChange={(id) => id && navigate(`/things/places/${id}/fill`, { replace: true })} />
        </label>
        <label className="block space-y-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('New things are')}
          <KindPicker id="fill-kind" value={kindId} kinds={kinds} onChange={(k) => { setKinds((list) => (list.some((x) => x.id === k.id) ? list : [...list, k])); setKindId(k.id); }} />
        </label>
        <label className="block space-y-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('Books here are')}
          <select value={bookFormat} onChange={(e) => setBookFormat(e.target.value)} className={inputClass}>
            {['Paperback', 'Hardcover', 'Board book', 'Comic', 'Magazine'].map((f) => <option key={f} value={f}>{t(f)}</option>)}
          </select>
        </label>
      </section>

      {lookupsOff && (
        <div className="space-y-2 rounded-xl border border-life-200 p-3 text-sm text-gray-700 dark:border-life-700 dark:text-life-100">
          {/* The phone app keeping everything on the phone looks up books only, so it has no title_services. */}
          <p>{rich(can.title_services
            ? t('Turn on look-ups and scanned books, films, music and games fill themselves in. {sent} only the number under each new barcode, to {services}. No account, no key.')
            : t('Turn on look-ups and scanned books fill themselves in. {sent} only the number under each new barcode, to {services}. No account, no key.'), { sent: <span className="font-medium">{t("What's sent:")}</span>, services: [can.books ? null : can.service?.name, can.titles || !can.title_services ? null : can.title_services.name].filter(Boolean).join(` ${t('and')} `) })}</p>
          <button type="button" onClick={turnOnLookups} className={quietButtonClass}>{t('Turn look-ups on')}</button>
        </div>
      )}

      {!kind && <p className="text-sm text-gray-700 dark:text-life-100">{t('Choose what new things are. Then scanning starts.')}</p>}
      {kind && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className={cardClass}><Scanner key={round} onCode={take} label={t('Point the camera at a barcode or a sticker')} /></div>
            <div className={`${cardClass} space-y-2`} aria-label={t('Snap photos')}>
              <p className="text-sm text-gray-700 dark:text-life-100">{t('Snap a photo of each thing. Each one is added here at once; name it now or later.')}</p>
              <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label={t('Photo from the camera')} onChange={(e) => snap(e.target.files)} />
              <input ref={gallery} type="file" accept="image/*" multiple className="hidden" aria-label={t('Photos from the phone')} onChange={(e) => snap(e.target.files)} />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => camera.current?.click()} className={`${buttonClass} min-h-11`}><Icon of="scan" /> {t('Snap a photo')}</button>
                <button type="button" onClick={() => gallery.current?.click()} className={`${quietButtonClass} min-h-11`}>{t('Pick photos')}</button>
              </div>
            </div>
            <form onSubmit={typedIn} className="flex gap-2">
              <input ref={typedBox} value={typed} onChange={(e) => { setTyped(e.target.value); setVagueTyped(false); }} aria-label={t('Something with no barcode')}
                placeholder={t('No barcode? Type it and press Enter: a new {kind}', { kind: kind ? saidStarter(kind.name).toLowerCase() : t('thing') })} className={inputClass} />
              <button type="submit" disabled={!typed.trim()} className={buttonClass}>{t('Add')}</button>
            </form>
            <p className="text-sm text-gray-700 dark:text-life-100" data-new-kind>
              {rich(t('Each new thing is added as {kind}.'), { kind: <b className="font-semibold">{saidStarter(kind.name)}</b> })}{' '}
              <button type="button" onClick={() => document.getElementById('fill-kind')?.click()} className="inline-flex min-h-11 items-center px-1 text-life-700 underline dark:text-life-200">{t('Change kind')}</button>
            </p>
            {vagueTyped && <NameNowChoice name={typed.trim()} onNameNow={() => { setVagueTyped(false); typedBox.current?.focus(); typedBox.current?.select(); }} onLater={(e) => typedIn(e, true)} />}
          </div>
          <section className={cardClass} aria-label={t('What happened')}>
            <h2 className="mb-2 font-semibold text-life-800 dark:text-life-50">{t('This time')} <span className="text-sm font-normal text-gray-500 dark:text-life-300">{log.filter((e) => e.tone === 'added' || e.tone === 'moved').length || ''}</span></h2>
            {log.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing yet. Each scan shows up here.')}</p> : (
              <ul className="divide-y divide-life-50 dark:divide-life-700">
                {log.map((e) => <Row key={e.key} entry={e} onChange={(patch) => change(e.key, patch)} addThing={addThing} addTitle={addTitle} moveOwned={(it) => moveOwned(it, e.key)} bookFormat={bookFormat} />)}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

const TONES = { added: 'text-life-700 dark:text-life-200', moved: 'text-honey-700 dark:text-honey-400', quiet: 'text-gray-500 dark:text-life-300', ask: 'text-life-700 dark:text-life-100', trouble: 'text-red-600' };

/** One scan's line: what it was and what was done, a photo for a new thing, and a name where one is needed. */
function Row({ entry, onChange, addThing, addTitle, moveOwned, bookFormat }) {
  const [name, setName] = useState('');
  const [as, setAs] = useState(entry.ask?.isbn ? 'book' : 'thing');
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);   // a vague name: name it now, or save and rename later
  const nameBox = useRef(null);
  const picker = useRef(null);

  const give = async (e, later = false) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (as === 'thing' && !later && isVagueName(name)) { setAsking(true); return; }
    setError(''); setAsking(false);
    try {
      if (as === 'thing') {
        const made = await addThing(name.trim(), { ...(entry.ask.code ? { code: entry.ask.code } : { barcode: entry.ask.barcode }), ...(later ? { needs_name: true } : {}) });
        onChange({ icon: made.icon || 'thing', text: made.name, note: later ? t('added, needs a name') : t('added'), tone: 'added', item_id: made.id, ask: null, photo: true });
      } else {
        const format = as === 'book' ? bookFormat : USUAL_FORMAT[as];
        const made = await addTitle({ type: as, title: name.trim() }, format, entry.ask.barcode ?? null);
        onChange({ icon: iconFor(as), text: made.title, note: t('added · {format}', { format: format ? t(format) : format }), tone: 'added', media_id: made.id, ask: null });
      }
    } catch (err) { setError(errorMessage(err, t("Couldn't add that"))); }
  };
  const photo = async (file) => {
    if (!file) return;
    try { await axios.put(`/api/things/items/${entry.item_id}/photo`, { data: await shrink(file) }); onChange({ photo: 'kept' }); } catch (err) { setError(errorMessage(err, t("The photo couldn't be kept"))); }
  };

  const rename = async (e) => {
    e.preventDefault();
    const text = name.trim();
    if (!text) { onChange({ naming: false }); return; }
    setError('');
    try {
      const thing = entry.thing;
      await axios.put(`/api/things/items/${entry.item_id}`, { name: text, quantity: thing.quantity, unit: thing.unit, place_id: thing.place_id, low_at: thing.low_at, note: thing.note, values: thing.values });
      onChange({ text, naming: false, note: t('added, named') });
    } catch (err) { setError(errorMessage(err, t("Couldn't keep the name"))); }
  };

  const link = entry.item_id ? `/things/${entry.item_id}` : entry.media_id ? `/media/${entry.media_id}` : null;
  return (
    <li className="space-y-1.5 py-2 text-sm" data-tone={entry.tone}>
      <div className="flex items-baseline gap-2">
        <Mark of={entry.icon} />
        <span className="flex-1 text-gray-800 dark:text-life-50">{link ? <Link to={link} className="hover:underline">{entry.text}</Link> : entry.text}
          {entry.note && <span className={`ml-1.5 text-xs ${TONES[entry.tone] ?? ''}`}>{entry.note}</span>}
        </span>
        {entry.item_id && entry.photo && (
          <>
            <input ref={picker} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => photo(e.target.files?.[0])} />
            <button type="button" onClick={() => picker.current?.click()} aria-label={t('A photo of {name}', { name: entry.text })} className="flex min-h-11 min-w-11 items-center justify-center rounded px-1.5 text-base"><Icon of={entry.photo === 'kept' ? 'photo' : 'scan'} size={22} /></button>
          </>
        )}
      </div>
      {entry.ask && (
        <form onSubmit={give} className="flex flex-wrap gap-2">
          {!entry.ask.code && (
            <select value={as} onChange={(e) => setAs(e.target.value)} aria-label={t('What it is')} className="rounded-lg border border-life-200 bg-card px-2 py-1.5 text-sm dark:border-life-700 dark:bg-life-800 dark:text-life-50">
              <option value="thing">{t('A thing')}</option><option value="book">{t('A book')}</option><option value="film">{t('A film')}</option><option value="music">{t('Music')}</option><option value="game">{t('A game')}</option>
            </select>
          )}
          <input ref={nameBox} autoFocus value={name} onChange={(e) => { setName(e.target.value); setAsking(false); }} aria-label={t('Its name')} placeholder={t('Its name')} className={`${inputClass} min-w-0 flex-1`} />
          <button type="submit" disabled={!name.trim()} className={quietButtonClass}>{t('Add')}</button>
        </form>
      )}
      {entry.pick && (
        <div className="flex flex-wrap gap-2">
          {entry.pick.matches.map((m) => (
            <button key={m.id} type="button" onClick={() => moveOwned(m).catch((err) => setError(errorMessage(err, t("Couldn't put that here"))))} className={quietButtonClass}>
              {m.place ? t('Move the one in {place}', { place: m.place }) : t('Move the one with no place')}
            </button>
          ))}
          <button type="button" onClick={async () => {
            try {
              const made = await addThing(entry.pick.name, entry.pick.later ? { needs_name: true } : {});
              onChange({ icon: made.icon || 'thing', text: made.name, note: t('added as a new one'), tone: 'added', item_id: made.id, pick: null, photo: true });
            } catch (err) { setError(errorMessage(err, t("Couldn't add that"))); }
          }} className={quietButtonClass}>{t('Add a new one')}</button>
        </div>
      )}
      {entry.naming && (
        <form onSubmit={rename} className="flex flex-wrap gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('Name this thing')} placeholder={t('Name it, or add details later')} className={`${inputClass} min-w-0 flex-1`} />
          <button type="submit" className={quietButtonClass}>{name.trim() ? t('Save name') : t('Later')}</button>
        </form>
      )}
      {asking && <NameNowChoice name={name.trim()} onNameNow={() => { setAsking(false); nameBox.current?.focus(); nameBox.current?.select(); }} onLater={(e) => give(e, true)} />}
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
    </li>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import Icon, { Mark } from '../components/Icon';
import axios from 'axios';
import Scanner from '../components/Scanner';
import { HowThisWorks, MoreTools, buttonClass, quietButtonClass, cardClass, inputClass, errorMessage } from '../components/ui';
import { countWords, placeCounts, withInside } from '../placeCounts';
import { offersInOut } from '../inOut';
import { serverOrigin } from '../where';
import { PrintInk, PrintStyleChoice } from '../print/PrintFrame';
import { searchNow } from '../browserDemo.js';
import { t } from '../lang.js';
import { saidAmount, saidStarter } from '../saidThings.js';
import NoteText from '../components/NoteText';

/** The code out of a scanned sticker: the code itself, or an address ending in /p/ and the code. */
export const stickerCode = (read) => (/(?:^|\/p\/)([2-9A-HJ-NP-Za-hj-np-z]{10})\/?$/.exec(String(read).trim()) || [])[1]?.toUpperCase() || null;
const stickerAddress = (code) => `${serverOrigin()}/p/${code}`;

const LONG = 10;
const above = (path) => path.split(' › ').slice(0, -1).join(' › ');

/** Tabs in the shape of chips; each says how many are in it. */
function Chips({ tabs, tab, onTab }) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label={t('What is here')}>
      {tabs.map(([key, label, n]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab(key)}
          className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-4 text-sm ${tab === key ? 'bg-life-700 text-white dark:bg-life-500' : 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50'}`}>{t(label)} {n}</button>
      ))}
    </div>
  );
}

/** A list that shows its first ten and then "Show all N". */
export function Long({ items, children }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {items.slice(0, all ? items.length : LONG).map(children)}
      {items.length > LONG && !all && <li><button type="button" onClick={() => setAll(true)} className="min-h-[44px] text-sm font-semibold text-life-700 dark:text-life-100">{t('Show all {n}', { n: items.length })}</button></li>}
    </>
  );
}

/** One place: where it is (each room a link), what is inside it, and everything kept there, found with one box. */
export function PlacePage() {
  const id = Number(useParams().id);
  const [places, setPlaces] = useState(null);
  const [things, setThings] = useState([]);
  const [titles, setTitles] = useState([]);
  const [food, setFood] = useState([]);
  const [find, setFind] = useState('');
  const [tab, setTab] = useState('spots');
  const [making, setMaking] = useState(null);   // null, or the words of a spot being made inside this one
  const [problem, setProblem] = useState('');
  const load = useCallback(() => {
    axios.get('/api/kitchen/pantry', { params: { look: 1 } }).then(({ data }) => setFood(data.items)).catch(() => setFood([]));
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => setPlaces([]));
    axios.get('/api/things/items', { params: { place_id: id } }).then(({ data }) => setThings(data)).catch(() => setThings([]));
    axios.get('/api/media', { params: { place_id: id } }).then(({ data }) => setTitles(data)).catch(() => setTitles([]));
  }, [id]);
  useEffect(() => { setFind(''); setTab('spots'); setMaking(null); load(); }, [load]);
  if (!places) return null;
  const place = places.find((p) => p.id === id);
  if (!place) return <p className="text-sm text-gray-500 dark:text-life-300">{t("That place isn't here anymore. It may have been deleted.")} <Link to="/things/places" className="underline">{t('All places')}</Link></p>;
  const word = find.trim().toLowerCase();
  const has = (...texts) => !word || texts.some((t) => (t || '').toLowerCase().includes(word));
  const counts = placeCounts(places, food);
  const under = withInside(places, id);
  const inside = places.filter((p) => p.parent_id === id && has(p.name, p.path)).sort((x, y) => x.name.localeCompare(y.name));
  const kept = food.filter((f) => f.place_id !== null && under.has(f.place_id) && has(f.name, f.place));
  const things2 = things.filter((t) => has(t.name, t.kind));
  const shownTitles = titles.filter((m) => has(m.title));
  const crumbs = [];
  for (let at = place, n = 0; at && n < 12; n += 1, at = at.parent_id === null ? null : places.find((p) => p.id === at.parent_id)) crumbs.unshift(at);
  // Something kept in a place inside this one says which.
  const deeper = (path) => (path && path !== place.path ? path.slice(place.path.length + 3) : null);
  const tabs = [['spots', 'Spots inside', inside.length], ['things', 'Things', things2.length], ['food', 'Food', kept.length], ['collection', 'Collection', shownTitles.length]].filter(([, , n]) => n > 0);
  const here = tabs.some(([key]) => key === tab) ? tab : tabs[0]?.[0];
  const make = async (e) => {
    e.preventDefault();
    setProblem('');
    try { await axios.post('/api/things/places', { name: making.trim(), parent_id: id }); setMaking(null); load(); setTab('spots'); } catch (err) { setProblem(errorMessage(err, t("Couldn't make that spot. Try again."))); }
  };
  const quiet = 'text-sm text-gray-500 dark:text-life-300';
  return (
    <div className="space-y-4">
      <section className="space-y-3">
        <nav aria-label={t('Where this is')} className="text-sm text-life-700 dark:text-life-100">
          <Link to="/things/places" className="underline">{t('All places')}</Link>
          {crumbs.map((c, n) => (
            <span key={c.id}> › {n === crumbs.length - 1 ? <span aria-current="page">{c.name}</span> : <Link to={`/things/places/${c.id}`} className="underline">{c.name}</Link>}</span>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h1 className="text-xl font-semibold text-life-800 dark:text-life-50"><Icon of="place" /> {place.name}</h1>
            {place.note && <p className="text-sm text-gray-600 dark:text-life-100"><NoteText of={place.note} /></p>}
          </div>
          {offersInOut(place, food, under) && <Link to={`/things/places/${id}/in-out?mode=in`} className={`${buttonClass} min-h-[44px] leading-[28px]`}>{t('Putting in')}</Link>}
          {offersInOut(place, food, under) && <Link to={`/things/places/${id}/in-out?mode=out`} className={`${buttonClass} min-h-[44px] leading-[28px]`}>{t('Taking out')}</Link>}
          <Link to={`/things/places/${id}/fill`} className={`${buttonClass} min-h-[44px] leading-[28px]`}><Icon of="scan" /> {t('Fill this place')}</Link>
          {(place.parent_id === null || inside.length > 0 || things.length > 0) && <Link to={`/things/places/${id}/map`} className={`${quietButtonClass} min-h-[44px] leading-[28px]`}>{t('Map')}</Link>}
          <Link to={`/things/places/${id}/walk`} className={`${quietButtonClass} min-h-[44px] leading-[28px]`}>{t('Walk through this room')}</Link>
          <MoreTools>
            {!offersInOut(place, food, under) && <Link to={`/things/places/${id}/in-out`} className={`${quietButtonClass} min-h-[44px] leading-[28px]`}>{t('Put in or take out')}</Link>}
            <Link to={`/things/places/stickers?only=${id}`} className={`${quietButtonClass} min-h-[44px] leading-[28px]`}>{t('Print its sticker')}</Link>
            {things.length > 0 && <Link to={`/things/stickers?place=${id}`} className={`${quietButtonClass} min-h-[44px] leading-[28px]`}>{t("Stickers for what's here")}</Link>}
          </MoreTools>
        </div>
        <input value={find} onChange={(e) => setFind(e.target.value)} aria-label={t('Find in the {place}', { place: place.name.toLowerCase() })} placeholder={t('Find in the {place}', { place: place.name.toLowerCase() })} className={`${inputClass} min-h-[44px]`} />
        {tabs.length > 0 ? <Chips tabs={tabs} tab={here} onTab={setTab} /> : <p className={quiet}>{word ? t('Nothing here matches that.') : t('Nothing is kept here yet.')}</p>}
        <div role="tabpanel">
          {here === 'spots' && (
            <ul className="divide-y divide-life-100 dark:divide-life-700">
              <Long items={inside}>{(p) => (
                <li key={p.id}>
                  <Link to={`/things/places/${p.id}`} className="flex min-h-[52px] items-center gap-2 py-1 text-life-800 dark:text-life-50">
                    <span className="flex-1">{p.name}{word && above(p.path) ? <span className="block text-xs text-gray-500 dark:text-life-300">{above(p.path)}</span> : null}</span>
                    <span className={quiet}>{countWords(counts.get(p.id))}</span>
                    <span aria-hidden="true" className={quiet}>›</span>
                  </Link>
                </li>
              )}</Long>
            </ul>
          )}
          {here === 'things' && (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              <Long items={things2}>{(t) => (
                <li key={t.id} className="flex min-h-[44px] items-baseline gap-2 py-2 text-sm">
                  <Mark of={t.icon} />
                  <span className="flex-1 text-gray-800 dark:text-life-50"><Link to={`/things/${t.id}`} className="hover:underline">{t.name}</Link> <span className="text-xs text-gray-500 dark:text-life-300">{[saidStarter(t.kind), deeper(t.place)].filter(Boolean).join(' · ')}</span></span>
                  <span className="text-gray-500 dark:text-life-300">{saidAmount(t.amount)}</span>
                </li>
              )}</Long>
            </ul>
          )}
          {here === 'food' && (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              <Long items={kept}>{(f) => (
                <li key={f.id} className="flex min-h-[44px] items-baseline gap-2 py-2 text-sm">
                  <span className="flex-1 text-gray-800 dark:text-life-50"><Link to="/pantry" className="hover:underline">{f.name}</Link> <span className="text-xs text-gray-500 dark:text-life-300">{deeper(f.place)}</span></span>
                  <span className="text-gray-500 dark:text-life-300">{saidAmount(f.amount)}</span>
                </li>
              )}</Long>
            </ul>
          )}
          {here === 'collection' && (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              <Long items={shownTitles}>{(m) => (
                <li key={m.id}>
                  <Link to={`/media/${m.id}`} className="flex min-h-[44px] items-baseline gap-2 py-2 text-sm hover:underline">
                    <Icon of={m.type} />
                    <span className="flex-1 text-gray-800 dark:text-life-50">{m.title}{m.year ? <span className="text-gray-500 dark:text-life-300"> ({m.year})</span> : null}</span>
                    <span className="text-xs text-gray-500 dark:text-life-300">{m.formats.join(', ')}</span>
                  </Link>
                </li>
              )}</Long>
            </ul>
          )}
        </div>
        {making === null ? (
          <button type="button" onClick={() => setMaking('')} className="min-h-[44px] text-sm font-semibold text-life-700 dark:text-life-100">{t('+ Add a spot inside')}</button>
        ) : (
          <form onSubmit={make} className="space-y-1">
            <p className={quiet}>{t('Inside {place}', { place: place.path })}</p>
            <div className="flex gap-1.5">
              <input autoFocus value={making} onChange={(e) => setMaking(e.target.value)} aria-label={t('The new spot')} placeholder={t('Bottom right')} className={`${inputClass} min-h-[44px]`} />
              <button type="submit" disabled={!making.trim()} className={`${quietButtonClass} min-h-[44px]`}>{t('Add')}</button>
              <button type="button" onClick={() => setMaking(null)} className={`${quietButtonClass} min-h-[44px]`}>{t('Cancel')}</button>
            </div>
            {problem && <p className="text-xs text-red-600" role="alert">{problem}</p>}
          </form>
        )}
      </section>
    </div>
  );
}

/** Where a sticker's address lands: straight on to the place it belongs to. */
export function StickerLanding() {
  const { code } = useParams();
  const [place, setPlace] = useState(null);
  const [goes, setGoes] = useState(null);     // where to go: the in and out page for a fridge, freezer or cupboard, else the place
  useEffect(() => {
    axios.get('/api/things/places/sticker', { params: { code } }).then(async ({ data }) => {
      const [all, pantry] = await Promise.all([axios.get('/api/things/places').then((r) => r.data).catch(() => []), axios.get('/api/kitchen/pantry', { params: { look: 1 } }).then((r) => r.data.items).catch(() => [])]);
      const there = all.find((p) => p.id === data.id) || data;
      setGoes(offersInOut(there, pantry, withInside(all, data.id)) ? `/things/places/${data.id}/in-out` : `/things/places/${data.id}`);
      setPlace(data);
    }).catch(() => setPlace(false));
  }, [code]);
  if (place === null || (place && goes === null)) return null;
  if (place === false) return <p className="text-sm text-gray-700 dark:text-life-100">{t("That sticker isn't for one of your places.")} <Link to="/things/places" className="underline">{t('Your places')}</Link></p>;
  return <Navigate to={goes} replace />;
}

/** Scan a sticker (or a barcode on something you have) with the camera and go to its place or thing. */
export function ScanSticker() {
  const [round, setRound] = useState(0);
  const [problem, setProblem] = useState('');
  const navigate = useNavigate();
  const look = useCallback(async (read) => {
    try {
      const { data } = await axios.get('/api/things/scan', { params: { code: read } });
      if (data.kind === 'place') navigate(`/things/places/${data.place.id}`);
      else if (data.kind === 'thing') navigate(`/things/${data.item.id}`);
      else if (data.kind === 'copies') navigate(`/media/${data.copies[0].media_id}`);
      else if (data.kind === 'new-sticker') setProblem(t("This sticker isn't on anything yet. Open its place, choose Fill this place, and scan it there."));
      else setProblem(stickerCode(read) ? t("That sticker isn't for one of your places.") : t("That isn't on anything you have yet. To add it, open its place and choose Fill this place."));
    } catch (err) { setProblem(errorMessage(err, t("That scan didn't work. Try again."))); }
  }, [navigate]);
  if (problem) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-800 dark:text-life-50">{problem}</p>
        <button type="button" onClick={() => { setProblem(''); setRound(round + 1); }} className={quietButtonClass}>{t('Scan another')}</button>
      </div>
    );
  }
  return <Scanner key={round} onCode={look} label={t('Point the camera at the sticker')} />;
}

const SIZES = { small: ['Small, 4 across', 'grid-cols-4', 'text-[9px]'], medium: ['Medium, 3 across', 'grid-cols-3', 'text-[11px]'], large: ['Large, 2 across', 'grid-cols-2', 'text-sm'] };

/** A sheet of stickers to print: one for each place you check, each a code your camera reads to show what's inside. */
export function StickersPage() {
  const only = new URLSearchParams(searchNow()).get('only');
  const boxesOnly = new URLSearchParams(searchNow()).get('boxes');
  const [stickers, setStickers] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [pictures, setPictures] = useState({});
  const [size, setSize] = useState('medium');
  useEffect(() => {
    axios.get('/api/things/places/stickers').then(async ({ data }) => {
      setStickers(data);
      // Asked for the boxes alone (from Packing): only those still to be moved are checked.
      const boxes = boxesOnly ? new Set((await axios.get('/api/things/packing').catch(() => ({ data: { boxes: [] } }))).data.boxes.filter((b) => b.state !== 'unpacked').map((b) => b.id)) : null;
      setChosen(boxes ? data.filter((s) => boxes.has(s.id)).map((s) => s.id) : only ? data.filter((s) => String(s.id) === only).map((s) => s.id) : data.map((s) => s.id));
      // The drawing is done here, in the browser: nothing about your places goes to a code-making website.
      const { qrPicture } = await import('../qr.js');
      const made = {};
      for (const s of data) made[s.id] = await qrPicture(stickerAddress(s.code), 480, { heart: true });
      setPictures(made);
    }).catch(() => setStickers([]));
  }, [only]);
  if (!stickers) return null;
  const toggle = (id) => setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const printing = stickers.filter((s) => chosen.includes(s.id));
  return (
    <div className="space-y-4">
      <div className="space-y-4 print:hidden">
        <Link to="/things/places" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Places')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Stickers for your places')}</h1>
          <select aria-label={t('Sticker size')} value={size} onChange={(e) => setSize(e.target.value)} className="min-h-11 rounded-lg border border-life-200 bg-card px-3 py-1.5 text-sm text-gray-800 dark:border-life-700 dark:bg-life-800 dark:text-life-50">
            {Object.entries(SIZES).map(([key, [label]]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
          <button type="button" disabled={printing.length === 0} onClick={() => window.print()} className={buttonClass}>{t('Print')} {printing.length || ''}</button>
        </div>
        <PrintStyleChoice />
        <div className="text-sm text-gray-600 dark:text-life-100">
          <p>{t("Print these, then scan one to see what's inside.")}</p>
          <p>{t("Only you can see inside, once you're signed in.")}</p>
          <HowThisWorks>
            <p>{t('Print on sticker paper, or on plain paper and tape. Put each on its shelf, box or bin.')}</p>
            <p>{t("Point a phone's camera at one to open its place.")}</p>
            <p>{t("To anyone not signed in, a sticker is just an address that asks them to sign in. Someone else who signs in can't open yours either.")}</p>
          </HowThisWorks>
        </div>
        {stickers.length === 0 ? <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('No places yet. Add a room, a shelf or a bin first.')}</div> : (
          <div className={`${cardClass} space-y-1`}>
            <div className="mb-1 flex gap-3 text-xs">
              <button type="button" onClick={() => setChosen(stickers.map((s) => s.id))} className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Check all')}</button>
              <button type="button" onClick={() => setChosen([])} className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Uncheck all')}</button>
            </div>
            {stickers.map((s) => (
              <label key={s.id} className="min-h-11 flex cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                <input type="checkbox" checked={chosen.includes(s.id)} onChange={() => toggle(s.id)} className="accent-life-600" /> {s.path}
              </label>
            ))}
          </div>
        )}
      </div>
      {/* The sheet itself: black on white whatever the page's colors, and the only thing that prints. */}
      <PrintInk as="ul" className={`sticker-sheet grid gap-3 rounded-xl bg-card print:bg-white p-3 text-black ${SIZES[size][1]}`} aria-label={t('The stickers that will print')}>
        {printing.map((s) => (
          <li key={s.id} className="flex break-inside-avoid flex-col items-center rounded-lg border border-dashed border-gray-400 p-2 text-center">
            {pictures[s.id] ? <img src={pictures[s.id]} alt={t('Sticker for {name}', { name: s.path })} data-code={s.code} className="w-full" /> : <span className="aspect-square w-full" />}
            <span className={`mt-1 font-semibold leading-tight ${SIZES[size][2]}`}>{s.name}</span>
            {s.path !== s.name && <span className={`leading-tight text-gray-600 ${SIZES[size][2]}`}>{s.path.slice(0, s.path.length - s.name.length - 3)}</span>}
          </li>
        ))}
      </PrintInk>
    </div>
  );
}

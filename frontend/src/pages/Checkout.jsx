import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import Scanner from '../components/Scanner';
import Modal, { errorMessage, inputClass, shortDay, toDateInput } from '../components/ui';
import { useSignInKind } from '../components/signInKind';
import { CheckOutTo } from './Media';
import { t, plural } from '../lang.js';

/*
 * Checking out: what is out now, checking out a stack by scanning, and who had what before. The colors of the headings
 * are in index.css (co-title, co-head). What a kid sees and may do is decided in core/ media.ts, not here.
 */

const title = 'co-title text-[28px] font-extrabold leading-tight break-words';
const heading = (i) => `co-head ${i % 2 ? 'co-plum' : 'co-green'} mb-0.5 text-xl font-bold leading-snug break-words`;
const box = 'rounded-[1.25rem] bg-cream px-3.5 py-2.5 shadow-sm dark:bg-life-800';
const link = 'inline-flex min-h-11 items-center text-sm text-life-600 underline underline-offset-2 dark:text-life-100';
const big = 'flex min-h-12 w-full items-center justify-center rounded-full bg-life-600 px-4 text-base font-bold text-white hover:bg-life-700 dark:ring-1 dark:ring-life-400';
const small = 'inline-flex min-h-11 items-center justify-center rounded-full bg-life-600 px-4 text-sm font-bold text-white disabled:opacity-50 dark:ring-1 dark:ring-life-400';
const chip = (on) => `inline-flex min-h-12 max-w-full items-center justify-center break-words rounded-full px-5 text-base font-bold ${on ? 'bg-life-600 text-white dark:ring-2 dark:ring-life-100' : 'bg-cream text-life-800 ring-1 ring-life-400 dark:bg-life-800 dark:text-life-50 dark:ring-life-500'}`;
const main = 'block break-words text-[15px] font-bold text-life-900 dark:text-life-50';
const under = 'block break-words text-xs text-gray-600 dark:text-life-200';
const empty = `${box} text-sm text-gray-600 dark:text-life-200`;
const oops = 'text-sm text-red-600';

const dueWords = (due) => (due < toDateInput(new Date()) ? t('was due {day}', { day: shortDay(due) }) : t('due back {day}', { day: shortDay(due) }));
/** The days of one finished turn: "Nov 20 to Dec 11". */
const span = (turn) => (turn.to_day ? (turn.from_day ? t('{from} to {to}', { from: shortDay(turn.from_day), to: shortDay(turn.to_day) }) : t('Until {day}', { day: shortDay(turn.to_day) })) : t('Since {day}', { day: shortDay(turn.from_day) }));
const KIDS = <p className="px-1 text-xs text-gray-600 dark:text-life-200">{t('Kids see only their own turns.')}</p>;

/** The date a checked out copy is due, in a box with Save. */
function DueBox({ copyId, due, name, onSaved }) {
  const [day, setDay] = useState(due || '');
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    try { await axios.put(`/api/media/copies/${copyId}/due`, { due_on: day }); setError(''); onSaved(day); } catch (err) { setError(errorMessage(err, t("Couldn't change the date"))); }
  };
  return (
    <form onSubmit={save} className="space-y-1 pb-1">
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1 text-xs text-gray-600 dark:text-life-200">{t('Due')}
          <input type="date" required value={day} onChange={(e) => setDay(e.target.value)} aria-label={t('Due date for {name}', { name })} className={inputClass} />
        </label>
        <button type="submit" disabled={!day} className={small}>{t('Save')}</button>
      </div>
      {error && <p className={oops}>{error}</p>}
    </form>
  );
}

/** The household's number of days until something checked out is due: a small line, changed by an adult. */
function LoanDays() {
  const [days, setDays] = useState(null);
  const [typed, setTyped] = useState(null);     // null: not being changed
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/media/loan-days').then(({ data }) => setDays(data.days)).catch(() => {}); }, []);
  if (days === null) return null;
  const save = async (e) => {
    e.preventDefault();
    try { setDays((await axios.put('/api/media/loan-days', { days: Number(typed) })).data.days); setTyped(null); setError(''); } catch (err) { setError(errorMessage(err, t("Couldn't change that"))); }
  };
  return (
    <div data-loan-days>
      {typed === null ? (
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-gray-600 dark:text-life-200">
          <span>{plural(days, 'Due after {n} day.', 'Due after {n} days.')}</span>
          <button type="button" onClick={() => setTyped(String(days))} className={`${link} min-w-11`}>{t('Change')}</button>
        </p>
      ) : (
        <form onSubmit={save} className="flex items-end gap-2">
          <label className="text-xs text-gray-600 dark:text-life-200">{t('Days until due')}
            <input type="number" inputMode="numeric" min="1" max="365" required autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputClass} !w-28`} />
          </label>
          <button type="submit" className={small}>{t('Save')}</button>
        </form>
      )}
      {error && <p className={oops}>{error}</p>}
    </div>
  );
}

/** What is checked out now, a box for each person. */
export default function CheckedOutPage() {
  const kid = useSignInKind() === 'kid';
  const [groups, setGroups] = useState(null);
  const [editing, setEditing] = useState(null);   // the copy whose date box is open
  const [error, setError] = useState('');
  const load = useCallback(() => {
    axios.get('/api/media/out').then(({ data }) => setGroups(data)).catch((err) => { setGroups([]); setError(errorMessage(err, t("Couldn't load what is checked out. Try again."))); });
  }, []);
  useEffect(() => { load(); }, [load]);
  const back = async (item) => {
    try { await axios.post(`/api/media/copies/${item.copy_id}/check-in`); setError(''); load(); } catch (err) { setError(errorMessage(err, t("Couldn't check it in"))); }
  };
  return (
    <div className="space-y-2.5" data-checked-out-view>
      <h1 className={title}>{t('Checked out')}</h1>
      <Link to="/media/out/stack" className={big}>{t('Check out a stack')}</Link>
      {error && <p className={oops} role="alert">{error}</p>}
      {groups?.length === 0 && !error && <p className={empty}>{t('Nothing is checked out. Check out a stack to keep track of who has what.')}</p>}
      {(groups || []).map((g, i) => (
        <section key={g.person} className={box} aria-label={g.person}>
          <h2 className={heading(i)}>{g.person}</h2>
          <ul>
            {g.items.map((item) => {
              const words = (
                <>
                  <span className={main}>{item.title}</span>
                  <span className={under}>
                    {item.format} · <span className={kid ? '' : 'underline decoration-dotted underline-offset-2'}>{item.due_on ? dueWords(item.due_on) : item.since ? t('since {day}', { day: shortDay(item.since) }) : t('no due date')}</span>
                  </span>
                </>
              );
              return (
                <li key={item.copy_id}>
                  <div className="flex items-center gap-2">
                    {kid
                      ? <Link to={`/media/${item.media_id}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center py-1">{words}</Link>
                      : <button type="button" aria-expanded={editing === item.copy_id} onClick={() => setEditing(editing === item.copy_id ? null : item.copy_id)} className="min-h-11 min-w-0 flex-1 py-1 text-left">{words}</button>}
                    {(!kid || g.yours) && <button type="button" onClick={() => back(item)} className={`${link} shrink-0 whitespace-nowrap`}>{t('Back on the shelf')}</button>}
                  </div>
                  {editing === item.copy_id && (
                    <div>
                      <DueBox copyId={item.copy_id} due={item.due_on} name={item.title} onSaved={() => { setEditing(null); load(); }} />
                      <p className="flex flex-wrap gap-x-4">
                        <Link to={`/media/${item.media_id}`} className={link}>{t('Open it')}</Link>
                        <Link to={`/media/${item.media_id}/history`} className={link}>{t('Who had it')}</Link>
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="flex flex-wrap gap-x-5">
        <Link to="/media/out/before" className={link}>{t('Who had what before')}</Link>
        {!kid && groups?.length > 0 && <Link to="/media/print?show=lent" className={link}>{t('Print this list')}</Link>}
      </p>
      {!kid && <LoanDays />}
    </div>
  );
}

/** How long a barcode has to be out of the camera's sight before it counts as shown again. */
const OUT_OF_SIGHT = 3000;
/** A barcode as two are compared here (core/ media.ts barcodeKey does the same). */
const codeKey = (code) => {
  const plain = code.replace(/[\s-]/g, '').toUpperCase();
  return /^\d{12}$/.test(plain) ? `0${plain}` : plain;
};

/**
 * Check out a stack: pick who, then scan one after another. On the shelf: checked out to them. Out: it comes back.
 * The camera reads a barcode over and over while it is in view, so it acts on each one once. Undo takes it back; a
 * typed number is always acted on.
 */
export function StackPage() {
  const kid = useSignInKind() === 'kid';
  const navigate = useNavigate();
  const [people, setPeople] = useState(null);
  const [who, setWho] = useState(null);           // { id, name }; id is null for a typed name
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [rows, setRows] = useState([]);           // newest first, one for each copy
  const [choose, setChoose] = useState(null);     // { code, matches } when copies share a barcode
  const [editing, setEditing] = useState(null);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const whoNow = useRef(null);
  whoNow.current = who;
  const busy = useRef(false);
  const seen = useRef(new Map());                 // barcode -> { at: last in sight, done: acted on }
  useEffect(() => {
    if (!kid) axios.get('/api/media/borrowers').then(({ data }) => setPeople(data)).catch(() => { setPeople([]); setError(t("Couldn't load the household. You can still type a name.")); });
  }, [kid]);

  /** One scan. True when something was checked out or put back. */
  const send = useCallback(async (code, copyId) => {
    if (busy.current) return false;
    busy.current = true;
    const to = whoNow.current;
    let done = false;
    setSaid(''); setError(''); setChoose(null); setEditing(null);
    try {
      const { data } = await axios.post('/api/media/scan', { code, ...(copyId ? { copy_id: copyId } : {}), ...(kid ? {} : to.id !== null ? { member_id: to.id } : { to: to.name }) });
      if (data.result === 'unknown') setSaid(t('Nothing in your collection has the barcode {code}.', { code: data.code }));
      else if (data.result === 'choose') setChoose({ code, matches: data.matches });
      else {
        done = true;
        setRows((now) => [{ ...data, code: codeKey(code) }, ...now.filter((r) => r.copy_id !== data.copy_id)]);
      }
    } catch (err) { setError(errorMessage(err, t("Couldn't do that one. Try again."))); }
    busy.current = false;
    return done;
  }, [kid]);

  const act = useCallback(async (code, copyId) => {
    const entry = { at: Date.now(), done: false };
    seen.current.set(codeKey(code), entry);
    entry.done = await send(code, copyId);
  }, [send]);

  const fromCamera = useCallback((code) => {
    const entry = seen.current.get(codeKey(code));
    if (entry) {
      const shownAgain = Date.now() - entry.at >= OUT_OF_SIGHT;
      entry.at = Date.now();
      if (!shownAgain) return;
      if (entry.done) { setSaid(t('Already scanned. Tap Undo to take it back.')); return; }
    }
    if (!busy.current) act(code);
  }, [act]);
  const typedIn = useCallback((code) => { if (!busy.current) act(code); }, [act]);

  const undo = async (row) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await axios.post(`/api/media/turns/${row.turn_id}/undo`, { was: row.result });
      setError(''); setSaid(''); setEditing(null);
      setRows((now) => now.filter((r) => r.copy_id !== row.copy_id));
      // It can be scanned again, once it has been out of sight.
      const entry = seen.current.get(row.code);
      if (entry) { entry.done = false; entry.at = Date.now(); }
    } catch (err) { setError(errorMessage(err, t("Couldn't undo that"))); }
    busy.current = false;
  };

  const addName = (e) => {
    e.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    setWho(people.find((p) => p.name.toLowerCase() === typed.toLowerCase()) || { id: null, name: typed });
    setNaming(false); setName('');
  };
  const choices = who && people && !people.some((p) => p.name === who.name) ? [...people, who] : (people || []);

  return (
    <div className="space-y-2.5" data-stack>
      <h1 className={title}>{kid ? t('For you') : who ? t('For {name}', { name: who.name }) : t('Check out a stack')}</h1>
      {!kid && people && (
        <>
          {!who && <p className="text-sm text-gray-700 dark:text-life-100">{t('Pick who is taking them.')}</p>}
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('Who is taking them')}>
            {choices.map((p) => (
              <button key={`${p.id}-${p.name}`} type="button" aria-pressed={who?.name === p.name} onClick={() => { setWho(p); setNaming(false); }} className={chip(who?.name === p.name)}>{p.name}</button>
            ))}
            <button type="button" aria-expanded={naming} onClick={() => setNaming(!naming)} className={chip(false)}>{t('Someone else')}</button>
          </div>
          {naming && (
            <form onSubmit={addName} className="flex items-end gap-2">
              <label className="min-w-0 flex-1 text-xs text-gray-600 dark:text-life-200">{t('Their name')}
                <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className={inputClass} />
              </label>
              <button type="submit" disabled={!name.trim()} className={small}>{t('Use name')}</button>
            </form>
          )}
        </>
      )}
      {(kid || who) && <Scanner continuous onCode={fromCamera} onTyped={typedIn} />}
      {error && <p className={oops} role="alert">{error}</p>}
      {said && <p className="text-sm text-life-800 dark:text-life-50" role="status">{said}</p>}
      {choose && (
        <div className={box} data-choose>
          <p className="text-sm text-life-900 dark:text-life-50">{t('More than one copy has this barcode. Which one?')}</p>
          <ul>
            {choose.matches.map((m) => (
              <li key={m.copy_id}>
                <button type="button" onClick={() => act(choose.code, m.copy_id)} className={`${link} text-left`}>{m.title} · {m.format} · {m.lent_to ? t('with {name}', { name: m.lent_to }) : t('on the shelf')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.length > 0 && (
        <section className={box} aria-label={t('Just scanned')}>
          <h2 className={heading(0)}>{t('Just scanned')}</h2>
          <ul aria-live="polite">
            {rows.map((row) => (
              <li key={row.copy_id}>
                <div className="flex flex-wrap items-center gap-x-4">
                  <span className="min-w-0 flex-1 basis-32 py-1">
                    <span className={main}>{row.title}</span>
                    <span className={under}>{row.result === 'back' ? t('Back on the shelf') : [kid ? t('Out to you') : t('Out to {person}', { person: row.person }), row.due_on && dueWords(row.due_on)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="ml-auto flex gap-4">
                    {row.result === 'out' && !kid && <button type="button" aria-expanded={editing === row.copy_id} onClick={() => setEditing(editing === row.copy_id ? null : row.copy_id)} className={`${link} whitespace-nowrap`} aria-label={t('Change date for {title}', { title: row.title })}>{t('Change date')}</button>}
                    <button type="button" onClick={() => undo(row)} className={`${link} min-w-11 justify-end`} aria-label={t('Undo {title}', { title: row.title })}>{t('Undo')}</button>
                  </span>
                </div>
                {editing === row.copy_id && <DueBox copyId={row.copy_id} due={row.due_on} name={row.title} onSaved={(day) => { setEditing(null); setRows((now) => now.map((r) => (r.copy_id === row.copy_id ? { ...r, due_on: day } : r))); }} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      <button type="button" onClick={() => navigate('/media/out')} className={big}>{t('Done')}</button>
    </div>
  );
}

/** One title: where each copy is right now, and who had it before. */
export function HadItPage() {
  const kid = useSignInKind() === 'kid';
  const { id } = useParams();
  const [work, setWork] = useState(undefined);
  const [turns, setTurns] = useState([]);
  const [picking, setPicking] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    axios.get(`/api/media/${id}`).then(({ data }) => setWork(data)).catch(() => setWork(null));
    axios.get(`/api/media/${id}/history`).then(({ data }) => setTurns(data.turns)).catch(() => setTurns([]));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (work === undefined) return null;
  if (work === null) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That title isn't here anymore. It may have been deleted.")} <Link to="/media" className="underline">{t('The whole collection')}</Link></p>;
  const send = async (path) => {
    try { await axios.post(path, {}); setError(''); load(); } catch (err) { setError(errorMessage(err, t("Couldn't change that"))); }
  };
  const several = work.copies.length > 1;
  const formats = new Set(turns.map((t) => t.format));
  return (
    <div className="space-y-2.5" data-had-it>
      <div>
        <h1 className={title}>{work.title}</h1>
        <p className="text-sm text-gray-600 dark:text-life-200">{[...new Set(work.copies.map((c) => c.format)), ...new Set(work.copies.map((c) => c.place).filter(Boolean))].join(' · ')}</p>
      </div>
      {error && <p className={oops} role="alert">{error}</p>}
      <section className={box} aria-label={t('Right now')}>
        <h2 className={heading(0)}>{t('Right now')}</h2>
        {work.copies.length === 0 ? <p className="py-1 text-sm text-gray-600 dark:text-life-200">{t('No copy of it here.')}</p> : (
          <ul>
            {work.copies.map((copy) => {
              const last = turns.find((t) => t.copy_id === copy.id && t.to_day);
              const when = copy.lent_to
                ? (copy.due_on ? dueWords(copy.due_on) : copy.lent_on ? t('since {day}', { day: shortDay(copy.lent_on) }) : '')
                : last ? t('Back since {day}', { day: shortDay(last.to_day) }) : '';
              return (
                <li key={copy.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 py-1">
                    <span className={main}>{copy.lent_to ? (copy.with_you ? t('With you') : t('With {name}', { name: copy.lent_to })) : t('On the shelf')}</span>
                    <span className={under}>{[several && copy.format, when].filter(Boolean).join(' · ')}</span>
                  </span>
                  {copy.lent_to
                    ? (!kid || copy.with_you) && <button type="button" onClick={() => send(`/api/media/copies/${copy.id}/check-in`)} className={`${link} shrink-0 whitespace-nowrap`}>{t('Back on the shelf')}</button>
                    : <button type="button" onClick={() => (kid ? send(`/api/media/copies/${copy.id}/check-out`) : setPicking(copy))} className={`${link} shrink-0 whitespace-nowrap`}>{kid ? t('Check out to me') : t('Check out')}</button>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className={box} aria-label={t('Who had it')}>
        <h2 className={heading(1)}>{t('Who had it')}</h2>
        {turns.length === 0 ? <p className="py-1 text-sm text-gray-600 dark:text-life-200">{t('Nothing yet. It fills in when this comes back.')}</p> : (
          <ul>
            {turns.map((t) => (
              <li key={t.id} className="py-1.5">
                <span className={main}>{t.person}</span>
                <span className={under}>{[span(t), formats.size > 1 && t.format].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {KIDS}
      <p><Link to={`/media/${work.id}`} className={link}>{t('Open the title')}</Link></p>
      {picking && <Modal title={t('Check out {title}', { title: work.title })} onClose={() => setPicking(null)}><CheckOutTo copyId={picking.id} name={work.title} onDone={() => { setPicking(null); load(); }} onCancel={() => setPicking(null)} /></Modal>}
    </div>
  );
}

/** Who had what before, a box for each person, the latest first. */
export function BeforePage() {
  const [turns, setTurns] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get('/api/media/history').then(({ data }) => setTurns(data.turns)).catch((err) => { setTurns([]); setError(errorMessage(err, t("Couldn't load it. Try again."))); });
  }, []);
  const people = new Map();
  for (const t of turns || []) {
    const key = t.person.toLowerCase();
    if (!people.has(key)) people.set(key, { person: t.person, turns: [] });
    people.get(key).turns.push(t);
  }
  return (
    <div className="space-y-2.5" data-before>
      <h1 className={title}>{t('Who had what before')}</h1>
      {error && <p className={oops} role="alert">{error}</p>}
      {turns?.length === 0 && !error && <p className={empty}>{t('Nothing yet. It fills in when something comes back.')}</p>}
      {[...people.values()].map((g, i) => (
        <section key={g.person} className={box} aria-label={g.person}>
          <h2 className={heading(i)}>{g.person}</h2>
          <ul>
            {g.turns.map((t) => (
              <li key={t.id}>
                <Link to={`/media/${t.media_id}/history`} className="block min-h-11 py-1">
                  <span className={main}>{t.title}</span>
                  <span className={under}>{t.format} · {span(t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {KIDS}
      <p><Link to="/media/out" className={link}>{t('Checked out')}</Link></p>
    </div>
  );
}

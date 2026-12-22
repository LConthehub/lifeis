import { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import AccessNote from './AccessNote';
import AiBadge from './AiBadge';
import CopyButton from './Copy';
import PlacePicker from './PlacePicker';
import { KindPicker } from './ListPicker';
import { LineFlags, RecipeFound, useFlaggedRecipes } from './Allergies';
import { canShareText } from './ShareList';
import { dinnersRequest, shelfRequest } from '../askAppText.js';
import Modal, { Field, HowThisWorks, buttonClass, errorMessage, fromDateInput, inputClass, quietButtonClass, toDateInput } from './ui';
import { saidAmount } from '../saidThings.js';
import { dateLocale, plural, t } from '../lang.js';

/**
 * "Ask my AI app": help from an AI app the person already has, with no server and no key. Life Is writes the request here
 * and shows all of it. The person shares or copies it to their AI app, and brings the answer back by pasting. Each line of
 * the answer is shown to check, and only what they leave checked is added. It only adds, and Undo takes it back.
 * `kind` is 'dinners' (from what is on hand) or 'shelf' (the things in a photo, which goes to the AI app and never here).
 */

const dayWords = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' });
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return toDateInput(d); };
/** A cancelled share is the person changing their mind, not a problem. */
const cancelled = (err) => err?.name === 'AbortError' || /cancel/i.test(String(err?.message ?? err));
const smallClass = 'block text-xs text-gray-600 dark:text-life-200';

/** One line of the answer: a box to add it or not, its words to fix, and anything worth knowing under them. */
function Row({ row, onChange, before, children }) {
  const n = row.id + 1;
  return (
    <li className="flex items-start gap-1 py-1" data-app-line>
      <label className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center ${before ? 'mt-[18px]' : ''}`}>
        <input type="checkbox" checked={row.on} onChange={(e) => onChange({ on: e.target.checked })} aria-label={t('Add line {n}', { n })} className="h-5 w-5 accent-life-600" />
      </label>
      <div className="min-w-0 flex-1 space-y-0.5 pb-1">
        {before}
        <input value={row.text} onChange={(e) => onChange({ text: e.target.value })} maxLength={200} aria-label={t('Line {n}', { n })} className={`${inputClass} min-h-11 ${row.on ? '' : 'opacity-60'}`} />
        {children}
      </div>
    </li>
  );
}

export default function AskMyApp({ kind, onClose, onAdded }) {
  const dinners = kind === 'dinners';
  const [step, setStep] = useState('ask');               // 'ask', 'paste', 'check' or 'done'
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The request
  const [start, setStart] = useState(tomorrow);
  const [length, setLength] = useState(7);
  const [facts, setFacts] = useState(null);
  const [parts, setParts] = useState({ pantry: false, recipes: false });   // nothing goes along until it is checked
  const [also, setAlso] = useState('');
  const [all, setAll] = useState(false);                 // the whole request showing, or its first lines
  // The answer
  const [pasted, setPasted] = useState('');
  const box = useRef(null);
  const [rows, setRows] = useState([]);                  // { id, what: 'dinner' | 'grocery' | 'thing', on, text, ... }
  const [answer, setAnswer] = useState(null);
  const [flags, setFlags] = useState({ on: false, of: {} });
  const flagged = useFlaggedRecipes();
  const [kinds, setKinds] = useState([]);
  const [places, setPlaces] = useState([]);
  const [kindId, setKindId] = useState('');
  const [place, setPlace] = useState('');
  const [typedPlace, setTypedPlace] = useState(null);    // words typed that fit no one spot yet: Add waits for them
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!dinners) return undefined;
    let live = true;
    setFacts(null); setError('');
    axios.get('/api/assistant/app/dinners', { params: { start, days: length } }).then(({ data }) => { if (live) setFacts(data); })
      .catch((err) => { if (live) setError(errorMessage(err, t("Couldn't load your days. Try again."))); });
    return () => { live = false; };
  }, [dinners, start, length]);
  useEffect(() => {
    if (dinners) return;
    axios.get('/api/things/kinds').then(({ data }) => setKinds(data)).catch(() => {});
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {});
  }, [dinners]);

  const full = dinners && facts !== null && facts.open_days.length === 0;
  const text = useMemo(() => {
    if (!dinners) return shelfRequest();
    return facts && facts.open_days.length > 0 ? dinnersRequest(facts, parts, also) : '';
  }, [dinners, facts, parts, also]);

  const share = async () => {
    setError('');
    try {
      if (window.Capacitor?.isNativePlatform?.()) {
        const { Share } = await import('@capacitor/share');
        await Share.share({ text, dialogTitle: t('Send to your AI app') });
      } else await navigator.share({ text });
    } catch (err) { if (!cancelled(err)) setError(t("Couldn't open sharing. Copy works too.")); }
  };
  // Some phones let an app paste after a tap, and some do not. The box always works.
  const paste = async () => {
    setError('');
    try {
      const got = await navigator.clipboard.readText();
      if (!got.trim()) throw new Error('empty');
      setPasted(got);
    } catch {
      box.current?.focus();
      setError(t("Life Is couldn't paste by itself. Press and hold in the box, then choose Paste."));
    }
  };

  const look = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const { data } = await axios.post('/api/assistant/app/read', { kind, text: pasted });
      const list = [
        ...data.dinners.map((d) => ({ what: 'dinner', on: !d.taken, text: d.title, title: d.title, day: d.day, recipe_id: d.recipe_id, taken: d.taken })),
        ...data.groceries.map((g) => ({ what: 'grocery', on: !g.already && g.have === null, text: g.text, already: g.already, have: g.have })),
        ...data.things.map((x) => ({ what: 'thing', on: !x.already, text: x.name, already: x.already, place: x.place })),
      ].map((row, id) => ({ ...row, id }));
      setRows(list); setAnswer(data); setFlags({ on: false, of: {} }); setStep('check');
      // Allergens the household watches, looked for in the words. A dinner that is a saved recipe is checked by its ingredients.
      const worded = list.filter((r) => r.what === 'grocery' || (r.what === 'dinner' && !r.recipe_id));
      if (worded.length > 0) {
        axios.post('/api/kitchen/allergies/meals', { texts: worded.map((r) => r.text) })
          .then(({ data: f }) => setFlags({ on: f.on, of: Object.fromEntries(worded.map((r, i) => [r.id, f.flags[i]])) })).catch(() => {});
      }
    } catch (err) { setError(errorMessage(err, t("Couldn't read that answer"))); }
    setBusy(false);
  };

  const change = (id, patch) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.on && r.text.trim());
  const picked = (what) => chosen.filter((r) => r.what === what);
  // A dinner whose words were changed here is no longer that saved recipe.
  const isRecipe = (r) => Boolean(r.recipe_id) && r.text.trim() === r.title;
  // Days the request asked for that the answer left out.
  const missed = dinners && answer ? (facts?.open_days ?? []).filter((day) => !answer.dinners.some((d) => d.day === day)) : [];
  const needsKind = !dinners && !kindId;
  const add = async () => {
    setError(''); setBusy(true);
    try {
      const { data } = await axios.post('/api/assistant/app/add', {
        dinners: picked('dinner').map((r) => (isRecipe(r) ? { day: r.day, recipe_id: r.recipe_id } : { day: r.day, title: r.text.trim() })),
        groceries: picked('grocery').map((r) => r.text.trim()),
        things: picked('thing').map((r) => r.text.trim()),
        ...(dinners ? {} : { kind_id: kindId, place_id: typeof place === 'number' ? place : null }),
      });
      setDone(data); setStep('done');
      onAdded?.(picked('dinner').map((r) => r.day).sort()[0] ?? null);
    } catch (err) { setError(errorMessage(err, t("Couldn't add them. Look before you try again."))); }
    setBusy(false);
  };
  const undo = async () => {
    setError(''); setBusy(true);
    try { await axios.post('/api/assistant/app/undo', done.made); setDone({ ...done, undone: true }); onAdded?.(null); } catch (err) { setError(errorMessage(err, t("Couldn't undo that. Try again."))); }
    setBusy(false);
  };
  const go = (to) => () => { setError(''); setStep(to); };

  const problem = error && <p role="alert" className="text-sm text-red-600">{error}</p>;
  const section = (what, title, each) => {
    const list = rows.filter((r) => r.what === what);
    return list.length > 0 && (
      <section aria-label={title} data-app-section={what}>
        <h3 className="mb-1 text-sm font-semibold text-life-800 dark:text-life-50">{title}</h3>
        <ul className="divide-y divide-life-50 rounded-lg bg-life-50/60 px-1 dark:divide-life-700 dark:bg-life-800">
          {list.map((r) => { const { before, under } = each(r); return <Row key={r.id} row={r} onChange={(patch) => change(r.id, patch)} before={before}>{under}</Row>; })}
        </ul>
      </section>
    );
  };

  const askStep = () => (
    <>
      <AccessNote show kitchen={dinners} pathname="ask-my-app" />
      <p className="text-sm text-gray-700 dark:text-life-100"><AiBadge className="mr-1.5" />{dinners
        ? t('Send this request to your AI app. Then paste its answer back here.')
        : t('Send this request to your AI app, and add your photo there. Then paste its answer back here.')}</p>
      {dinners && (
        <>
          <div className="flex gap-2" role="group" aria-label={t('How long')}>
            {[[7, t('1 week')], [14, t('2 weeks')]].map(([n, label]) => <button key={n} type="button" aria-pressed={length === n} onClick={() => setLength(n)} className={length === n ? buttonClass : quietButtonClass}>{label}</button>)}
          </div>
          <Field label={t('First day')}><input type="date" value={start} min={toDateInput(new Date())} onChange={(e) => { if (e.target.value) setStart(e.target.value); }} className={`${inputClass} min-h-[44px]`} /></Field>
          {facts && !full && (
            <fieldset data-app-parts>
              <legend className="text-sm font-medium text-gray-700 dark:text-life-100">{t('What goes along')}</legend>
              <p className="text-xs text-gray-600 dark:text-life-200">{plural(facts.open_days.length, '{n} day with no dinner always goes along.', '{n} days with no dinner always go along.')}</p>
              {facts.pantry.length > 0 && (
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                  <input type="checkbox" checked={parts.pantry} onChange={(e) => setParts({ ...parts, pantry: e.target.checked })} className="h-5 w-5 accent-life-600" data-app-part="pantry" />
                  {plural(facts.pantry.length, 'My pantry ({n} food, with its amount)', 'My pantry ({n} foods, with amounts)')}
                </label>
              )}
              {facts.recipes.length > 0 && (
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                  <input type="checkbox" checked={parts.recipes} onChange={(e) => setParts({ ...parts, recipes: e.target.checked })} className="h-5 w-5 accent-life-600" data-app-part="recipes" />
                  {plural(facts.recipes.length, 'My recipe names ({n} recipe)', 'My recipe names ({n} recipes)')}
                </label>
              )}
            </fieldset>
          )}
          {!full && <Field label={t('Anything else (optional)')}><input value={also} onChange={(e) => setAlso(e.target.value)} maxLength={300} placeholder={t('soup on Sunday, no mushrooms')} className={`${inputClass} min-h-11`} /></Field>}
        </>
      )}
      {full && <p className="text-sm text-gray-700 dark:text-life-100" data-app-full>{t('Every day here already has a dinner. Pick a later first day.')}</p>}
      {text && (
        <>
          <section aria-label={t('What will be sent')}>
            <h3 className="mb-1 text-sm font-semibold text-life-800 dark:text-life-50">{t('What will be sent')}</h3>
            {/* Closed, it plainly stops short, with a button for the rest. A box that scrolls inside the sheet hid its end on a phone. */}
            <div className="rounded-lg border border-life-200 bg-life-50 dark:border-life-600 dark:bg-life-900">
              <pre data-app-request className={`${all ? 'pb-3' : 'max-h-40 overflow-hidden'} whitespace-pre-wrap break-words px-3 pt-3 font-sans text-sm text-gray-800 dark:text-life-50`}>{text}</pre>
              <button type="button" aria-expanded={all} onClick={() => setAll(!all)} data-app-all className="flex min-h-11 w-full items-center border-t border-life-200 px-3 text-sm font-medium text-life-700 underline dark:border-life-600 dark:text-life-200">{all ? t('Show less') : t('Show the whole request')}</button>
            </div>
          </section>
          <p className="text-sm text-gray-700 dark:text-life-100" data-app-goes-to>{dinners
            ? t('It goes to the app you pick and the company that makes it, which may keep it. Life Is sends nothing on its own.')
            : t('It holds nothing from your Life Is. The request and your photo go to the app you pick and the company that makes it, which may keep them. Life Is never gets the photo.')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {canShareText() && <button type="button" onClick={share} className={buttonClass} data-app-share>{t('Share…')}</button>}
            <CopyButton text={text} what={t('the request')} className={canShareText() ? quietButtonClass : buttonClass} />
          </div>
        </>
      )}
      {problem}
      <button type="button" onClick={go('paste')} className={quietButtonClass} data-app-have>{t('I have the answer')}</button>
      <HowThisWorks>
        <p>{t('The AI app uses your own account with that company. Life Is comes with no AI and needs no key.')}</p>
        <p>{t('An answer can only add. Nothing in it can change or remove what you have.')}</p>
      </HowThisWorks>
    </>
  );

  const pasteStep = () => (
    <form onSubmit={look} className="space-y-3">
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Copy the whole answer in your AI app, then paste it here. Nothing is added yet.')}</p>
      {typeof navigator !== 'undefined' && navigator.clipboard?.readText && <button type="button" onClick={paste} className={quietButtonClass} data-app-paste>{t('Paste')}</button>}
      <Field label={t('The answer')}><textarea ref={box} rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} className={inputClass} data-app-answer /></Field>
      {problem}
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={go('ask')} className="min-h-[44px] px-2 text-sm text-life-700 underline dark:text-life-200">{t('Back')}</button>
        <button type="submit" disabled={busy || !pasted.trim()} className={buttonClass}>{busy ? t('Reading…') : t('Look it over')}</button>
      </div>
    </form>
  );

  const checkStep = () => (
    <>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('An AI wrote this, so check it. Fix a line or uncheck it. Nothing is added until you tap Add.')}</p>
      {!answer.ended && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" data-app-cut>{t('This answer may be cut off. Check the last line, or go back and copy the whole answer.')}</p>}
      {!dinners && (
        <div className="space-y-3" data-app-where>
          <div className="space-y-1">
            <p className="text-xs font-medium text-gray-600 dark:text-life-200">{t('What kind of things are these?')}</p>
            <KindPicker value={kindId} kinds={kinds} label={t('What kind of things are these?')}
              onChange={(k) => { setKindId(k.id); setKinds((list) => (list.some((x) => x.id === k.id) ? list : [...list, k])); }} />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Where they are (optional)')}</p>
            <PlacePicker value={place} places={places} onPlaces={setPlaces} onChange={setPlace} onPending={setTypedPlace} />
          </div>
        </div>
      )}
      {missed.length > 0 && <p className="text-sm text-gray-700 dark:text-life-100" data-app-missed>{t('No dinner in this answer for: {days}.', { days: missed.map(dayWords).join('; ') })}</p>}
      {section('dinner', t('Dinners'), (r) => ({
        before: <span className={smallClass}>{dayWords(r.day)}</span>,
        under: (
          <>
            {r.taken ? <span className={smallClass} data-app-taken>{t('Already planned: {title}', { title: r.taken })}</span>
              : <span className={smallClass}>{isRecipe(r) ? t('In your recipes') : t('Idea, not a saved recipe')}</span>}
            {isRecipe(r) && flagged.ids.includes(r.recipe_id) ? <RecipeFound found={flagged.found?.[r.recipe_id]} /> : <LineFlags flags={flags.of[r.id]} />}
          </>
        ),
      }))}
      {section('grocery', t('Groceries'), (r) => ({ under: <>{r.already ? <span className={smallClass}>{t('Already on your list')}</span> : r.have !== null && <span className={smallClass} data-app-have-it>{r.have ? t('In your pantry: {amount}', { amount: saidAmount(r.have) }) : t('In your pantry')}</span>}<LineFlags flags={flags.of[r.id]} /></> }))}
      {section('thing', t('Things'), (r) => ({
        under: r.already && <span className={smallClass}>{r.place ? t('You have one with this name in {place}', { place: r.place }) : t('You have one with this name')}</span>,
      }))}
      {flags.on && <p className="text-xs text-gray-600 dark:text-life-200" data-app-allergy>{t("For allergens, only these words were checked. Life Is can't see what goes into a dinner that isn't a saved recipe.")}</p>}
      {answer.unread.length > 0 && (
        <details className="text-sm text-gray-600 dark:text-life-200" data-app-unread>
          <summary className="inline-flex min-h-11 cursor-pointer items-center underline">{plural(answer.unread.length, '{n} line was not used', '{n} lines were not used')}</summary>
          <ul className="list-disc space-y-0.5 break-words pl-5 text-xs">{answer.unread.map((line, i) => <li key={i}>{line}</li>)}</ul>
        </details>
      )}
      {problem}
      {needsKind && <p className="text-sm text-gray-700 dark:text-life-100">{t('Pick what kind of things these are, then add them.')}</p>}
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={go('paste')} className="min-h-[44px] px-2 text-sm text-life-700 underline dark:text-life-200">{t('Back')}</button>
        <button type="button" onClick={add} disabled={busy || chosen.length === 0 || needsKind || Boolean(typedPlace)} className={buttonClass} data-app-add>{busy ? t('Adding…') : t('Add {n}', { n: chosen.length })}</button>
      </div>
    </>
  );

  const doneStep = () => {
    const { meals, groceries, things } = done.made;
    const count = meals.length + groceries.length + things.length;
    const said = [
      meals.length > 0 && plural(meals.length, 'Added {n} dinner to the Week.', 'Added {n} dinners to the Week.'),
      groceries.length > 0 && plural(groceries.length, 'Added {n} grocery to your list.', 'Added {n} groceries to your list.'),
      things.length > 0 && plural(things.length, 'Added {n} thing.', 'Added {n} things.'),
      count === 0 && t('Nothing new was added.'),
      done.skipped_days.length > 0 && t('Left alone, because they already had a dinner: {days}.', { days: done.skipped_days.map(dayWords).join('; ') }),
      done.already > 0 && plural(done.already, '{n} grocery was already on your list.', '{n} groceries were already on your list.'),
    ].filter(Boolean);
    return (
      <>
        <p role="status" className="text-sm text-gray-800 dark:text-life-50" data-app-done>{done.undone ? t('Taken back.') : said.join(' ')}</p>
        {problem}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onClose} className={buttonClass}>{t('Done')}</button>
          {count > 0 && !done.undone && <button type="button" onClick={undo} disabled={busy} className={quietButtonClass} data-app-undo>{t('Undo')}</button>}
        </div>
      </>
    );
  };

  return (
    <Modal title={dinners ? t('Dinners from my AI app') : t("List what's on a shelf")} onClose={onClose}>
      <div className="space-y-3" data-ask-my-app={step}>
        {step === 'ask' ? askStep() : step === 'paste' ? pasteStep() : step === 'check' ? checkStep() : doneStep()}
      </div>
    </Modal>
  );
}

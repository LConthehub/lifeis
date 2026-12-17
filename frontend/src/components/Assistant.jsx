import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import Icon from './Icon';
import ServiceRow from './ServiceRow';
import AiBadge from './AiBadge';
import { OnOffBox, ForgetIt } from './OnOff';
import { chat, clearChat, useChat } from '../assistantChat';
import { photoHandoff } from '../photoHandoff';
import { PhotoChoice, READERS, canReadHere, useTrialEnded } from './PhotoChoice';
import { guessPhotoKind } from './photoKind';
import { t, said as sayIt } from '../lang.js';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { rich } from './Rich';

const AREAS = [
  ['kitchen', 'The kitchen', 'recipes and their ingredients, the pantry, the grocery list, this week’s meals'],
  ['things', 'Your things', 'what you keep, of what kind, how much, and where'],
  ['projects', 'Projects', 'open projects, what they use and are short of, their budgets'],
  ['spending', 'Spending', 'this month’s categories and what was spent, including categories shared with you'],
  ['calendar', 'Calendar', 'the next 30 days; other calendars you follow go only as “busy”'],
  ['media', 'Media', 'your films, shows, music, books and games, and your lists'],
  ['jottings', 'Jottings', 'your own private jottings'],
];

// Where the chat shows, once the assistant is on. Kept with the assistant's other settings, per person.
// 'home' and 'everywhere' now mean the same: the Ask box on Home and a chat button on every page. Both stay valid
// as stored values, so nothing needs moving; choosing "On" saves 'home'.
const PLACES = [
  ['home', 'On Home, plus a chat button on every page'],
  ['nowhere', 'Nowhere (it can still read handwritten recipe cards)'],
];
// Tells any Ask box on screen that the assistant's settings changed, so it shows or hides at once.
const changed = (data) => { window.dispatchEvent(new CustomEvent('lifeis:assistant', { detail: data })); return data; };

/** Text kept behind a tap, so the card stays short. */
function More({ summary, open, children }) {
  return (
    <details open={open} className="text-xs text-gray-500 dark:text-life-300">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-life-600 dark:text-life-200">{t(summary)}</summary>
      <div className="pb-1">{children}</div>
    </details>
  );
}

/** Settings → AI: the assistant, off until turned on, with what it sends said plainly. */
export function AssistantService() {
  const [a, setA] = useState(null);
  const [form, setForm] = useState(null);
  const [models, setModels] = useState(null);
  const [phoneState, setPhoneState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { axios.get('/api/assistant').then(({ data }) => setA(data)).catch(() => {}); }, []);
  if (!a) return null;
  const start = () => { setForm({ enabled: true, source: a.source, url: a.url, model: a.model, photo_model: a.photo_model || '', cloud_ok: a.cloud_ok, key: '', areas: a.areas }); setMessage(''); setModels(null); };
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const tick = (area) => setForm({ ...form, areas: form.areas.includes(area) ? form.areas.filter((x) => x !== area) : [...form.areas, area] });
  const onPhone = form?.source === 'phone';
  const checkPhone = async () => { setMessage(''); try { setPhoneState((await axios.post('/api/assistant/phone')).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't check"))); } };
  // Where a question goes, for the one line that always shows: the address being typed, or the one saved.
  const goesTo = () => { if (a.source === 'phone' && !form) return null; try { return (form ? form.source === 'address' && !local : !a.local) ? new URL(form ? form.url : a.url).hostname : null; } catch { return null; } };
  let local = true;
  if (form && !onPhone) { try { const host = new URL(form.url).hostname; local = /^(localhost|host\.docker\.internal|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|\.(local|lan|home\.arpa|ts\.net|internal)$/.test(host); } catch { /* not yet an address */ } }
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setMessage('');
    try { const { data } = await axios.put('/api/assistant', { ...form, key: form.key || undefined }); setA(changed(data)); setForm(null); } catch (err) { setMessage(errorMessage(err, t("Couldn't save that"))); }
    setBusy(false);
  };
  const look = async () => {
    setMessage('');
    try {
      await axios.put('/api/assistant', { url: form.url, cloud_ok: form.cloud_ok, key: form.key || undefined });
      setModels((await axios.post('/api/assistant/models')).data.models);
    } catch (err) { setMessage(errorMessage(err, t("Couldn't reach it"))); }
  };
  const off = async () => setA(changed((await axios.put('/api/assistant', { enabled: false })).data));
  const forget = async () => setA(changed((await axios.delete('/api/assistant')).data));
  // Checking it brings back a kept setup at once; with none kept, the setup opens and it counts as on after Save.
  const check = async (on) => {
    setMessage('');
    if (!on) { if (form) setForm(null); else await off(); return; }
    if (a.saved) { try { setA(changed((await axios.put('/api/assistant', { enabled: true })).data)); } catch (err) { setMessage(errorMessage(err, t("Couldn't turn it on"))); } return; }
    start();
  };
  const place = async (show) => {
    setMessage('');
    try { setA(changed((await axios.put('/api/assistant', { show })).data)); } catch (err) { setMessage(errorMessage(err, t("Couldn't save that"))); }
  };

  const keyField = form && <Field label={a.key_saved ? t('Its key (one is saved; leave blank to keep it)') : t('Its key, if it needs one')}><input type="password" autoComplete="off" value={form.key} onChange={set('key')} className={inputClass} /></Field>;

  return (
    <ServiceRow icon="assistant" title={<>{t('An AI assistant')} <AiBadge /></>} line={t('Bring your own AI: a local AI or a cloud model of your choice.')} on={Boolean(a.enabled)} status={a.enabled ? (a.source === 'phone' ? t('On, this device') : a.local ? t('On, at home') : t('On, cloud')) : t('Off')} anchors={['assistant']} data-assistant-settings>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {goesTo() ? rich(t('Only when you ask a question: it, and records from the parts you check, go to {host}. A photo you pick goes alone.'), { host: <span className="font-medium break-all">{goesTo()}</span> })
          : t('Only when you ask a question. With a model of your own, nothing leaves home.')}
      </p>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-byoai>{t("It's optional and uses your own AI: one you run at home, or a cloud model with your own key. Buying Life Is doesn't include an AI. It can look things up, and add, change or remove things when you tap Yes.")}</p>
      <More summary="How this works"><p>{sayIt(a.service.sends)}</p></More>
      {!a.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p> : <>
      <OnOffBox name="assistant-on" label={t('Turn on the AI assistant')} checked={a.enabled || Boolean(form)} onChange={check} />
      {!a.enabled && !form && a.saved && <p className="text-sm text-gray-700 dark:text-life-100">{t('Its setup is kept for later.')} <ForgetIt ask={t("Forget the assistant's saved setup (address, model, key and what it may look at)?")} onForget={forget} /></p>}
      {message && !form && !a.enabled && <p className="text-sm text-red-600" role="alert">{message}</p>}
      {!a.enabled && !form ? null : !form ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
          {a.enabled && (a.source === 'phone'
            ? <span className="mr-auto">{rich(t("Using this device's own {name}. Nothing leaves the device."), { name: <span className="font-medium">{a.phone?.name}</span> })}</span>
            : <span className="mr-auto break-all">{a.photo_model
              ? rich(t('Using {model} at {url}; photos read by {photo}'), { model: <span className="font-medium">{a.model || t('the default model')}</span>, url: a.url, photo: <span className="font-medium">{a.photo_model}</span> })
              : rich(t('Using {model} at {url}'), { model: <span className="font-medium">{a.model || t('the default model')}</span>, url: a.url })}</span>)}
          <button type="button" onClick={start} className={quietButtonClass}>{t('Change')}</button>
          {a.enabled && (
            <fieldset className="w-full pt-2" data-ask-place>
              <legend className="text-sm font-medium text-gray-700 dark:text-life-100">{t('Where the chat shows')}</legend>
              {PLACES.map(([key, label]) => (
                <label key={key} className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                  <input type="radio" name="ask-place" checked={(a.show === 'nowhere' ? 'nowhere' : 'home') === key} onChange={() => place(key)} className="accent-life-600" />
                  {t(label)}
                </label>
              ))}
              {message && <p className="text-sm text-red-600" role="alert">{message}</p>}
            </fieldset>
          )}
        </div>
      ) : (
        <form onSubmit={save} className="mt-2 space-y-3 rounded-lg bg-life-50/60 p-3 dark:bg-life-800">
          {a.phone && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium text-gray-700 dark:text-life-100">{t('Where answers come from')}</legend>
              <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-life-50">
                <input type="radio" name="source" checked={onPhone} onChange={() => setForm({ ...form, source: 'phone' })} className="mt-1" />
                <span>{t("This device's own {name}", { name: a.phone.name })} <span className="text-xs text-gray-500 dark:text-life-300">{t('- built in, and nothing leaves the device. It is small, so it is given less to look at and keeps its answers simple.')}</span></span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-life-50">
                <input type="radio" name="source" checked={!onPhone} onChange={() => setForm({ ...form, source: 'address' })} className="mt-1" />
                <span>{t('A model at an address')} <span className="text-xs text-gray-500 dark:text-life-300">{t('- one you run yourself at home, or a cloud AI with the warning below.')}</span></span>
              </label>
            </fieldset>
          )}
          {onPhone && (
            <div className="space-y-1 text-sm">
              <button type="button" onClick={checkPhone} className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Check {name} is ready', { name: a.phone.name })}</button>
              {phoneState && <p className={phoneState.ready ? 'text-life-700 dark:text-life-200' : 'text-honey-700'} data-phone-state>{phoneState.ready ? t('{name} is ready.', { name: phoneState.name }) : phoneState.why}</p>}
            </div>
          )}
          {!onPhone && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("The model's address *")}><input required value={form.url} onChange={set('url')} className={inputClass} /></Field>
            <Field label={t('Model')}>
              {models?.length ? (
                <select value={form.model} onChange={set('model')} className={inputClass}><option value="">{t("The server's default")}</option>{models.map((m) => <option key={m}>{m}</option>)}</select>
              ) : <input value={form.model} onChange={set('model')} placeholder={t("The server's default")} className={inputClass} />}
            </Field>
          </div>
          {!local && <div className="space-y-2">
            <p className="text-sm text-honey-700 dark:text-honey-100">{t("A cloud AI: your question and what you check would leave this computer. That company may keep it, and it can't be undone.")}</p>
            <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50">
              <input type="checkbox" checked={form.cloud_ok} onChange={set('cloud_ok')} />
              <span>{t('I understand, and allow it')}</span>
            </label>
            {keyField}
          </div>}
          <button type="button" onClick={look} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Check it answers, and list its models')}</button>
          {models && models.length === 0 && <p className="text-sm text-gray-600 dark:text-life-100">{t('It answered, but listed no models.')}</p>}
          <More summary="What photos can do">
            <ul className="space-y-1" data-photo-hints>
              <li><span className="font-medium">{t('Price sign or item:')}</span> {t('offers it for your Wanted list.')}</li>
              <li><span className="font-medium">{t('Handwritten recipe or note:')}</span> {t('copies it out for you to check.')}</li>
              <li><span className="font-medium">{t('Shelf:')}</span> {t('reads the titles on the spines.')}</li>
            </ul>
            <p className="mt-1">{t('Only the photo goes to the model, with none of your records.')}</p>
          </More>
          <More summary="More settings" open={Boolean(a.photo_model)}>
            <div className="space-y-2">
              <Field label={t('Model for photos')}>
                <input value={form.photo_model} onChange={set('photo_model')} placeholder={t('The same model')} className={inputClass} data-photo-model />
              </Field>
              <p>{t('Optional. A model that is better at reading photos.')}</p>
              <p>{t('Ollama: http://host.docker.internal:11434/v1. LM Studio: http://host.docker.internal:1234/v1. Without Docker, use localhost.')}</p>
              {local && keyField}
            </div>
          </More>
          </>}

          <fieldset>
            <legend className="text-sm font-medium text-gray-700 dark:text-life-100">{t('What it may look at')}</legend>
            <div className="grid grid-cols-2 gap-x-3">
              {AREAS.map(([key, label]) => (
                <label key={key} className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                  <input type="checkbox" checked={form.areas.includes(key)} onChange={() => tick(key)} />
                  <span>{t(label)}</span>
                </label>
              ))}
            </div>
            <More summary="What's in each">
              <ul className="space-y-1">{AREAS.map(([key, label, what]) => <li key={key}><span className="font-medium">{t(label)}:</span> {t(what)}.</li>)}</ul>
              <p className="mt-1">{t('Mail, passwords and calendar notes are never sent. Each answer shows what was sent.')}</p>
            </More>
          </fieldset>

          {message && <p className="text-sm text-red-600" role="alert">{message}</p>}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className={quietButtonClass}>{t('Not now')}</button>
            <button type="submit" disabled={busy || (!local && !form.cloud_ok)} className={buttonClass}>{busy ? t('Saving…') : t('Save and turn on')}</button>
          </div>
        </form>
      )}
      </>}
    </ServiceRow>
  );
}

/** **Bold** inside a line, as plain React text: the model's words never become HTML. */
function inline(line) {
  return line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, n) => (
    /^\*\*[^*]+\*\*$/.test(part) ? <strong key={n} className="font-semibold">{part.slice(2, -2)}</strong> : part.replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=[\s.,;:!?)]|$)/g, '$1$2').replace(/`([^`]+)`/g, '$1')
  ));
}

/** An answer as short paragraphs and lists: "- " and "1. " lines become lists, "# " lines a bold line. */
export function Said({ text }) {
  const blocks = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*\u2022]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      const item = (bullet || numbered)[1];
      if (last?.kind === kind) last.items.push(item); else blocks.push({ kind, items: [item] });
    } else if (!line.trim()) {
      blocks.push({ kind: 'gap' });
    } else {
      const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
      if (heading) blocks.push({ kind: 'strong', text: heading[1] });
      else if (last?.kind === 'p') last.lines.push(line); else blocks.push({ kind: 'p', lines: [line] });
    }
  }
  return (
    <div className="space-y-2 text-sm text-gray-800 dark:text-life-50" data-answer>
      {blocks.map((b, n) => {
        if (b.kind === 'gap') return null;
        if (b.kind === 'strong') return <p key={n} className="font-semibold">{inline(b.text)}</p>;
        if (b.kind === 'p') return <p key={n}>{b.lines.map((l, i) => <span key={i}>{i > 0 && <br />}{inline(l)}</span>)}</p>;
        const List = b.kind;
        return <List key={n} className={`${b.kind === 'ul' ? 'list-disc' : 'list-decimal'} space-y-1 pl-5`}>{b.items.map((item, i) => <li key={i}>{inline(item)}</li>)}</List>;
      })}
    </div>
  );
}

/** What was sent to the model for one answer, behind a tap. */
function Sent({ given }) {
  return (
    <details className="text-xs text-gray-500 dark:text-life-300">
      <summary className="inline-flex min-h-11 cursor-pointer items-center">{t('What was sent to the model')}</summary>
      <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-life-50 p-2 dark:bg-life-800">{JSON.stringify(given, null, 2)}</pre>
    </details>
  );
}

const DONE = { grocery: t('Added to the grocery list.'), meal: t('Put on the meal plan.'), wanted: t('Put on your Wanted list.') };

/** Makes one suggested change, through Life Is's usual pages. What it says back (a tool's own words) goes on the card. */
async function apply(suggestion) {
  if (suggestion.kind === 'tool') return (await axios.post('/api/assistant/do', { tool: suggestion.tool, args: suggestion.args })).data.done;
  if (suggestion.kind === 'grocery') await axios.post('/api/kitchen/grocery', { label: suggestion.label });
  else if (suggestion.kind === 'wanted') await axios.post('/api/media/wanted', { title: suggestion.title, note: suggestion.note });
  else await axios.post('/api/kitchen/plan', { day: suggestion.day, meal: suggestion.meal, ...(suggestion.recipe_id ? { recipe_id: suggestion.recipe_id } : { title: suggestion.title }) });
  return undefined;
}

/** Says yes to one suggestion: busy, then done, or back with what went wrong. */
async function sayYes(suggestion, onChange) {
  onChange({ state: 'busy' });
  try {
    const said = await apply(suggestion);
    onChange({ state: 'done', said });
  } catch (err) { onChange({ state: null, error: errorMessage(err, t("Couldn't make that change")) }); }
}

/** Two or more suggestions still waiting: one tap says yes to each, one after another. A removal is always tapped by itself. */
function YesToAll({ suggestions, onChange }) {
  const waiting = suggestions.map((s, i) => [s, i]).filter(([s]) => !s.state && !s.removes);
  if (waiting.length < 2) return null;
  const all = async () => {
    // All of them are busy from the first tap, so a second tap can't add one twice.
    for (const [, i] of waiting) onChange(i, { state: 'busy' });
    for (const [s, i] of waiting) await sayYes(s, (next) => onChange(i, next));
  };
  return <button type="button" onClick={all} className={`${buttonClass} min-h-[44px]`} data-yes-all>{t('Yes to all {count}', { count: waiting.length })}</button>;
}

/** A change the assistant suggests: nothing happens until Yes, which uses Life Is's usual pages. */
function Suggested({ suggestion, onChange }) {
  const { state } = suggestion;
  const yes = () => sayYes(suggestion, onChange);
  return (
    <div className="rounded-xl border border-life-200 bg-life-50/60 p-3 dark:border-life-700 dark:bg-life-800" data-suggestion={suggestion.kind}>
      <p className="text-sm text-gray-800 dark:text-life-50">{suggestion.text}?</p>
      {state === 'done' ? <p className="mt-1 text-sm text-life-700 dark:text-life-200" role="status">{suggestion.kind === 'tool' ? (suggestion.removes ? t('Done. It is in your trash for 30 days if you want it back.') : t('Done.')) : (DONE[suggestion.kind] ?? t('Done.'))}</p>
        : state === 'no' ? <p className="mt-1 text-sm text-gray-500 dark:text-life-300" role="status">{t('Left as it is.')}</p>
        : (
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={yes} disabled={state === 'busy'} className={buttonClass}>{state === 'busy' ? t('Working…') : t('Yes')}</button>
            <button type="button" onClick={() => onChange({ state: 'no' })} disabled={state === 'busy'} className={quietButtonClass}>{t('No')}</button>
          </div>
        )}
      {suggestion.error && <p className="mt-1 text-sm text-red-600" role="alert">{suggestion.error}</p>}
    </div>
  );
}

/** How many earlier messages go with a new question; the server keeps to the same. */
const HISTORY = 10;

/** The assistant's settings as the person left them, kept current when Settings changes them. */
function useAssistant() {
  const [a, setA] = useState(null);
  useEffect(() => {
    axios.get('/api/assistant').then(({ data }) => setA(data)).catch(() => {});
    const heard = (e) => setA(e.detail);
    window.addEventListener('lifeis:assistant', heard);
    return () => window.removeEventListener('lifeis:assistant', heard);
  }, []);
  return a;
}

/** The turns of the chat as they show: a question (or a photo) on the right, an answer with its suggestions below. */
function Turns({ turns }) {
  if (!turns.length) return null;
  return (
    <div className="mb-3 space-y-3" data-turns>
      {turns.map((t, n) => (t.role === 'user'
        ? <p key={n} className="ml-auto w-fit max-w-[85%] rounded-2xl bg-life-100 px-3 py-2 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50" data-question>{t.text}</p>
        : (
          <div key={n} className="space-y-2">
            <Said text={t.text} />
            {(t.suggestions || []).map((x, i) => <Suggested key={i} suggestion={x} onChange={(next) => chat.changeSuggestion(n, i, next)} />)}
            <YesToAll suggestions={t.suggestions || []} onChange={(i, next) => chat.changeSuggestion(n, i, next)} />
            <Sent given={t.given} />
          </div>
        )))}
    </div>
  );
}

/**
 * The camera button inside the question field, at its right end. It picks a photo (from the camera or from the
 * pictures on the device); the Ask box then works out what it is of. The field has room on the right for it, so typed
 * words never run under it.
 */
function PhotoPick({ busy, onPick }) {
  const picked = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onPick(file);
  };
  return (
    <label className={`absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl text-life-700 hover:bg-life-50 focus-within:ring-2 focus-within:ring-life-500 dark:text-life-100 dark:hover:bg-life-700 ${busy ? 'pointer-events-none opacity-50' : ''}`} data-chat-photo>
      <Icon of="scan" size={20} />
      <input type="file" accept="image/*" onChange={picked} disabled={busy} className="sr-only" aria-label={t('Take or choose a photo')} />
    </label>
  );
}

/**
 * The question field with the camera button inside its right end, then the Ask button. A photo is read on this device
 * first and, when that makes it clear, handed to the page that reads a receipt, recipe or note. When it does not,
 * and only then, the photo goes to the person's AI at the address they chose (read-photo), which says what it is. With no
 * such AI, or when still unsure, the person is asked.
 */
function AskField({ field, camera, disabled, label, onSubmit }) {
  return (
    <form onSubmit={onSubmit} className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        {field}
        {camera}
      </div>
      <button type="submit" disabled={disabled} className={buttonClass}>{label}</button>
    </form>
  );
}

/**
 * The Ask box, once the assistant is on: ask, read the answer, and see exactly what was sent. On Home it is a card;
 * in the chat panel (`bare`) it is the same chat without the card around it. Both read and write one shared chat
 * (assistantChat.js), kept in memory for this visit only, so a question asked in one place goes on in the other.
 * With a model at an address, a photo of a price sign can be read and offered for the Wanted list.
 */
export function AskCard({ place = 'home', className = '', bare = false, onLeave }) {
  const a = useAssistant();
  const { turns, answer } = useChat();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null);       // a photo that could not be told apart, until the person says what it is of (kept in memory only)
  const [looking, setLooking] = useState(null);       // while a photo is being looked at: { step: 'device' | 'ai', say }
  const [hint, setHint] = useState('');
  const ended = useTrialEnded();                      // in the app keeping things on the phone: the free trial is over
  const navigate = useNavigate();
  const runId = useRef(0);                            // each look at a photo has its own number; an answer from an older one is ignored
  const sent = useRef(false);                         // whether the photo waiting for a choice already went to the AI
  useEffect(() => () => { runId.current += 1; }, []);
  const show = a?.show || 'home';
  if (!a?.enabled || show === 'nowhere') return null;
  const frame = bare ? className : `${className} rounded-2xl bg-card/90 p-4 shadow-sm ring-1 ring-life-100 dark:bg-life-900/70 dark:ring-life-700`;
  const sentNote = a.source === 'phone' ? t("Answered by this device's own {name}; nothing leaves the device.", { name: a.phone?.name }) : a.local ? t('Answered by your own model; nothing leaves home.') : t('Answered by a cloud AI at {host}: what it looks at leaves this computer.', { host: new URL(a.url).hostname });
  // What a photo can be of. A receipt writes prices and a price sign uses the model, and an ended trial can change neither.
  // A receipt, recipe or note is read on this device, so those need a browser or phone that can do that.
  const here = canReadHere();
  const signs = a.source === 'address' && !ended;
  const choices = [
    here && !ended && ['receipt', t('Receipt')],
    here && ['recipe', t('Recipe')],
    here && ['note', t('Note or list')],
    signs && ['sign', t('Price sign or item')],
  ].filter(Boolean);
  const camera = choices.length > 0 && <PhotoPick busy={busy || reading || Boolean(looking)} onPick={(file) => look(file)} />;
  // Cancel, Start over and leaving all end the look: an answer that comes after is ignored, and the photo is forgotten.
  const stop = () => { runId.current += 1; setLooking(null); setPending(null); setHint(''); photoHandoff.clear(); };
  const handOver = (kind, file, how) => { photoHandoff.give(kind, file, how); onLeave?.(); navigate(READERS[kind]); };
  const look = async (file) => {
    const was = chat.epoch();
    const run = runId.current + 1;
    runId.current = run;
    const live = () => runId.current === run && chat.epoch() === was;
    const usable = (kind) => choices.some(([k]) => k === kind);
    setError(''); setHint(''); setPending(null); photoHandoff.clear();
    // Step 1: the words on the photo, read on this device. Nothing leaves it.
    let words = '';
    sent.current = false;
    if (here) {
      setLooking({ step: 'device', say: t('Looking at your photo on this device…') });
      try { const { readPhotos } = await import('./readPhoto'); words = await readPhotos([file]); } catch { words = ''; }
      if (!live()) return;
    }
    // Step 2: clear from the words: straight to that reader, which is given the words and the photo.
    const guess = words.trim() ? guessPhotoKind(words).kind : 'unsure';
    if (guess !== 'unsure' && usable(guess)) { setLooking(null); handOver(guess, file, { words, by: 'device' }); return; }
    // Step 3: not clear, and an AI at an address is on: the photo goes there once, and it says what it is.
    if (signs) {
      setLooking({ step: 'ai', say: t('Asking your AI what this is… this can take a minute.') });
      try {
        const { photoForModel } = await import('./readPhoto');
        const ready = await photoForModel(file);
        if (!live()) return;
        sent.current = true;
        const { data } = await axios.post('/api/assistant/read-photo', ready);
        if (!live()) return;
        if (data.kind === 'sign') {
          chat.addTurns([{ role: 'user', text: t('A photo from the store') }, { role: 'assistant', text: data.answer, given: data.given, suggestions: data.suggestions || [] }]);
          setLooking(null);
          return;
        }
        if (['receipt', 'recipe', 'note'].includes(data.kind) && usable(data.kind) && typeof data.text === 'string' && data.text.trim()) { setLooking(null); handOver(data.kind, file, { words: data.text, by: 'ai' }); return; }
        setHint(t("Your AI couldn't tell what this is."));
      } catch (err) {
        if (!live()) return;
        // No answer from Life Is at all means the photo never left: it couldn't be opened here.
        setError(err?.response ? errorMessage(err, t("The model couldn't read that photo.")) : t("That file couldn't be opened as a photo. Try a JPEG or PNG."));
      }
    }
    // Step 4: ask the person.
    if (!live()) return;
    setLooking(null);
    setPending(file);
  };
  const readSign = async (file) => {
    const was = chat.epoch();
    setReading(true); setError('');
    try {
      const { photoForModel } = await import('./readPhoto');
      const { data } = await axios.post('/api/assistant/read-sign', await photoForModel(file));
      if (chat.epoch() === was) chat.addTurns([{ role: 'user', text: t('A photo from the store') }, { role: 'assistant', text: data.answer, given: data.given, suggestions: data.suggestions || [] }]);
    } catch (err) {
      // No answer from Life Is at all means the photo never left: it couldn't be opened here.
      if (chat.epoch() === was) setError(err?.response ? errorMessage(err, t("The model couldn't read that photo.")) : t("That file couldn't be opened as a photo. Try a JPEG or PNG."));
    }
    setReading(false);
  };
  const choose = (kind) => {
    const file = pending;
    setPending(null); setHint('');
    if (kind === 'sign') { readSign(file); return; }
    handOver(kind, file, { chosen: true, sent: sent.current });
  };
  const chooser = pending && <PhotoChoice choices={choices} onChoose={choose} onCancel={stop} hint={hint} />;
  const lookingNote = looking && (
    <div className="mt-2 flex flex-wrap items-center gap-2" data-photo-looking={looking.step}>
      <p className="text-sm text-life-700 dark:text-life-200" role="status">{looking.say}</p>
      <button type="button" onClick={stop} className={`${quietButtonClass} min-h-[44px]`} data-photo-cancel>{t('Cancel')}</button>
    </div>
  );
  const readingNote = reading && <p className="mt-2 text-sm text-life-700 dark:text-life-200" role="status">{t('The model is reading the photo… this can take a minute.')}</p>;
  // The note under the box, before any photo: where a photo is read, and when it goes to the AI. A model at home does not leave home.
  const photoNote = choices.length > 0 && <span> {[
    here && t('Photos are read on this device first.'),
    signs && (here
      ? (a.local ? t("If it can't tell what one is, your AI at home looks at it.") : t("If it can't tell what one is, the photo goes to your AI."))
      : (a.local ? t('Photos are read by your AI at home.') : t('Photos go to your AI to be read.'))),
  ].filter(Boolean).join(' ')}</span>;
  if (a.chat) {
    // A chat with Claude: kept in memory for this visit. Signing out, hiding Life Is, or Start over clears it.
    const talk = async (e) => {
      e.preventDefault();
      const words = question.trim();
      const was = chat.epoch();
      setBusy(true); setError('');
      try {
        const history = chat.get().turns.map((t) => ({ role: t.role, text: t.text })).slice(-HISTORY);
        const { data } = await axios.post('/api/assistant/ask', { question: words, history });
        if (chat.epoch() === was) {
          chat.addTurns([{ role: 'user', text: words }, { role: 'assistant', text: data.answer, given: data.given, suggestions: data.suggestions || [] }]);
          setQuestion('');
        }
      } catch (err) { if (chat.epoch() === was) setError(errorMessage(err, t("Couldn't get an answer"))); }
      setBusy(false);
    };
    return (
      <section className={frame} data-ask={place} data-chat>
        <Turns turns={turns} />
        <AskField onSubmit={talk} disabled={busy || reading || Boolean(looking) || !question.trim()} label={busy ? t('Thinking…') : t('Ask')} camera={camera}
          field={<input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label={t('Ask about your household')} placeholder={turns.length ? t('Ask a follow-up…') : t('Ask about your household…')} className={`${inputClass} ${camera ? 'pr-12' : ''}`} autoFocus={bare} />} />
        {chooser}
        {lookingNote}
        {readingNote}
        {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="basis-full text-xs text-gray-500 dark:text-life-300"><AiBadge className="mr-1" />{sentNote}{photoNote} {t('This chat is not saved. It clears when you sign out.')}</p>
          {turns.length > 0 && <button type="button" onClick={() => { stop(); clearChat(); setError(''); }} className={quietButtonClass}>{t('Start over')}</button>}
        </div>
      </section>
    );
  }
  const ask = async (e) => {
    e.preventDefault();
    const was = chat.epoch();
    setBusy(true); setError(''); chat.setAnswer(null);
    try {
      const { data } = await axios.post('/api/assistant/ask', { question });
      if (chat.epoch() === was) chat.setAnswer(data);
    } catch (err) { if (chat.epoch() === was) setError(errorMessage(err, t("Couldn't get an answer"))); }
    setBusy(false);
  };
  return (
    <section className={frame} data-ask={place}>
      {/* With a model that answers one question at a time, only photos are kept as turns. */}
      <Turns turns={turns} />
      <AskField onSubmit={ask} disabled={busy || reading || Boolean(looking) || !question.trim()} label={busy ? t('Thinking…') : t('Ask')} camera={camera}
        field={<input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label={t('Ask about your household')} placeholder={t('Ask about your household…')} className={`${inputClass} ${camera ? 'pr-12' : ''}`} autoFocus={bare} />} />
      {chooser}
      {lookingNote}
      <p className="mt-1 text-xs text-gray-500 dark:text-life-300"><AiBadge className="mr-1" />{sentNote}{photoNote}</p>
      {readingNote}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      {answer && (
        <div className="mt-3 space-y-2">
          <Said text={answer.answer} />
          <Sent given={answer.given} />
        </div>
      )}
    </section>
  );
}

/**
 * The chat button in the app bar, on every page but Home (Home has the Ask box on screen). It opens the same chat
 * as the Ask box in a panel: a sheet from the bottom on a phone, a panel on the right on a wide screen. It is in the
 * bar, not floating, so it never covers the phone's bottom bar or a page's own buttons.
 */
export function ChatButton({ onHome = false, path = '' }) {
  const a = useAssistant();
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const panel = useRef(null);
  const on = Boolean(a?.enabled) && a.show !== 'nowhere' && !onHome;
  const close = () => { setOpen(false); button.current?.focus(); };
  // Gone from the bar (Home, or turned off) or on another page: the panel closes, so it never comes back by itself.
  useEffect(() => { setOpen(false); }, [on, path]);
  useEffect(() => {
    if (!open || !on) return undefined;
    panel.current?.focus();
    // The input appears once the settings load; focus it then.
    const seek = setInterval(() => { const field = panel.current?.querySelector('input'); if (field) { field.focus(); clearInterval(seek); } }, 50);
    setTimeout(() => clearInterval(seek), 2000);
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); button.current?.focus(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const found = [...panel.current.querySelectorAll('button, input, summary, a[href], [tabindex="0"]')].filter((el) => !el.disabled && el.offsetParent !== null);
      if (!found.length) return;
      const first = found[0];
      const last = found[found.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keys);
    return () => { clearInterval(seek); document.removeEventListener('keydown', keys); };
  }, [open, on]);
  if (!on) return null;
  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)} aria-label={t('Ask Life Is')} aria-haspopup="dialog" aria-expanded={open} data-chat-button
        className="order-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-1 text-sm text-white/90 hover:bg-white/10 hover:text-white sm:px-2 print:hidden">
        <Icon of="assistant" size={22} /><span className="hidden sm:inline">{t('Ask')}</span>
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 print:hidden" data-chat-panel-wrap>
          <div className="absolute inset-0 bg-black/40" onClick={close} />
          <div ref={panel} role="dialog" aria-modal="true" aria-label={t('Ask Life Is')} tabIndex={-1} data-chat-panel
            className="safe-bottom absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl bg-card shadow-xl focus:outline-none dark:bg-life-800 sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-[26rem] sm:rounded-none">
            <div className="flex items-center justify-between gap-2 border-b border-life-100 px-4 py-2 dark:border-life-700">
              <h2 className="font-display text-base font-bold text-life-800 dark:text-life-50">{t('Ask Life Is')} <AiBadge className="ml-1 align-middle" /></h2>
              <button type="button" onClick={close} className={quietButtonClass}>{t('Close')}</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <AskCard place="panel" bare onLeave={() => setOpen(false)} />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

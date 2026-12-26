import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import Icon from './Icon';
import ServiceRow from './ServiceRow';
import AiBadge from './AiBadge';
import { OnOffBox, ForgetIt } from './OnOff';
import { chat, clearChat, useChat } from '../assistantChat';
import { useAi, announceAi } from './useAi';
import { OPEN_CHAT } from './PhotoSearch';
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
const changed = announceAi;

/** Text kept behind a tap, so the card stays short. */
function More({ summary, open, children }) {
  return (
    <details open={open} className="text-xs text-gray-500 dark:text-life-300">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-life-600 dark:text-life-200">{t(summary)}</summary>
      <div className="pb-1">{children}</div>
    </details>
  );
}

/**
 * Settings → AI, at the top: AI is optional, and one switch hides every sign of it for this person (Hide AI). Only
 * Settings > AI stays, so it can be turned back on. Hiding sends nothing and changes nothing else: the setup is kept.
 */
export function HideAi() {
  const { status, hidden, hide } = useAi();
  const [message, setMessage] = useState('');
  if (!status) return null;
  const flip = async (on) => { setMessage(''); try { await hide(on); } catch (err) { setMessage(errorMessage(err, t("Couldn't save that"))); } };
  return (
    <div className="space-y-1" data-hide-ai>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Hiding takes AI off your everyday pages. This page stays, so you can bring it back.')}</p>
      <OnOffBox name="hide-ai" label={t('Hide AI')} checked={hidden} onChange={flip} />
      {hidden && <p className="text-sm text-gray-600 dark:text-life-200" data-hide-ai-kept>{t('Your AI setup is kept.')}</p>}
      {message && <p className="text-sm text-red-600" role="alert">{message}</p>}
    </div>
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
  useEffect(() => {
    axios.get('/api/assistant').then(({ data }) => setA(data)).catch(() => {});
    const heard = (e) => setA(e.detail);
    window.addEventListener('lifeis:assistant', heard);
    return () => window.removeEventListener('lifeis:assistant', heard);
  }, []);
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
            ? <span className="mr-auto">{rich(t("Using this device's own {name}. What you ask and what it answers stay on the device."), { name: <span className="font-medium">{a.phone?.name}</span> })}</span>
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
                <span>{t("This device's own {name}", { name: a.phone.name })} <span className="text-xs text-gray-500 dark:text-life-300">{t('- built in. What you ask and what it answers stay on the device. It is small, so it is given less to look at and keeps its answers simple.')}</span></span>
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
              <li><span className="font-medium">{t('Shelf:')}</span> {t('reads the titles in a shelf photo.')}</li>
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

const FROM = {
  records: ['From your records', 'bg-life-100 text-life-800 dark:bg-life-700 dark:text-life-50'],
  general: ['General idea', 'border border-honey-200 bg-honey-50 text-honey-700 dark:border-honey-400 dark:bg-transparent dark:text-honey-100'],
};

/** An answer with each part labeled by where it came from. A photo reading has no parts, so no label. */
function Answered({ text, parts }) {
  if (!parts?.length) return <Said text={text} />;
  return parts.map((p, n) => (
    <div key={n} className="space-y-1" data-from={p.from}>
      <p><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${FROM[p.from][1]}`}>{t(FROM[p.from][0])}</span></p>
      <Said text={p.text} />
    </div>
  ));
}

/** Under an answer: what it came from, anything that wasn't found, and one tap to say it's wrong. */
function Checked({ answer, onWrong }) {
  const { sources, doubts, cut, wrong, parts } = answer;
  if (!parts?.length) return null;
  return (
    <div className="space-y-1 text-xs" data-checked>
      {doubts && (
        <div className="rounded-lg border border-honey-400 px-2 py-1.5 text-honey-700 dark:text-honey-100" role="alert" data-doubts>
          {doubts.names.length > 0 && <p>{rich(t('Not found in your records: {names}. Check before you rely on it.'), { names: <span className="font-semibold">{doubts.names.join(', ')}</span> })}</p>}
          {doubts.claim && <p>{t('Part of this talks about your things, but nothing was looked up for it.')}</p>}
        </div>
      )}
      {sources?.length > 0 && <p className="text-gray-500 dark:text-life-300" data-sources>{t('Looked at: {list}', { list: sources.map((s) => (s.names.length ? `${t(s.where)} (${s.names.join(', ')})` : t(s.where))).join(' \u00b7 ') })}</p>}
      {cut?.length > 0 && <p className="text-gray-600 dark:text-life-200" data-cut>{t('Cut short: {list}.', { list: cut.map((c) => (c.capped ? t('{where}, {shown} looked at, and there may be more', { where: t(c.where), shown: c.shown }) : t('{where}, {shown} of {total} looked at', { where: t(c.where), shown: c.shown, total: c.total }))).join(' \u00b7 ') })}</p>}
      {wrong ? <p className="text-gray-600 dark:text-life-200" role="status">{t("Marked wrong. It won't be used for your next question.")}</p>
        : <button type="button" onClick={onWrong} className="inline-flex min-h-11 items-center text-life-600 underline dark:text-life-200">{t("That's wrong")}</button>}
    </div>
  );
}

/** An earlier answer as it goes back with a follow-up: with its marks, so the model keeps marking. */
const marked = (t) => {
  if (t.wrong) return 'The person said this answer was wrong. Do not rely on it; look things up again.';
  return t.parts?.length ? t.parts.map((p) => `[${p.from}]\n${p.text}`).join('\n') : t.text;
};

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

/** The turns of the chat as they show: a question (or a photo) on the right, an answer with its suggestions below. */
function Turns({ turns }) {
  if (!turns.length) return null;
  return (
    <div className="mb-3 space-y-3" data-turns>
      {turns.map((t, n) => (t.role === 'user'
        ? <p key={n} className="ml-auto w-fit max-w-[85%] rounded-2xl bg-life-100 px-3 py-2 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50" data-question>{t.text}</p>
        : (
          <div key={n} className="space-y-2">
            <Answered text={t.text} parts={t.parts} />
            <Checked answer={t} onWrong={() => chat.markWrong(n)} />
            {(t.suggestions || []).map((x, i) => <Suggested key={i} suggestion={x} onChange={(next) => chat.changeSuggestion(n, i, next)} />)}
            <YesToAll suggestions={t.suggestions || []} onChange={(i, next) => chat.changeSuggestion(n, i, next)} />
            <Sent given={t.given} />
          </div>
        )))}
    </div>
  );
}

/** The question field and the Ask button. (The camera is in the search window, not here: reading a photo needs no AI.) */
function AskField({ field, disabled, label, onSubmit }) {
  return (
    <form onSubmit={onSubmit} className="flex gap-2">
      <div className="relative min-w-0 flex-1">{field}</div>
      <button type="submit" disabled={disabled} className={buttonClass}>{label}</button>
    </form>
  );
}

/**
 * The Ask box, once the assistant is on: ask, read the answer, and see exactly what was sent. On Home it is a card;
 * in the chat panel (`bare`) it is the same chat without the card around it. Both read and write one shared chat
 * (assistantChat.js), kept in memory for this visit only, so a question asked in one place goes on in the other.
 * An answer about a photo of a price sign (read from the search window) is shown here too. Gone when AI is hidden.
 */
export function AskCard({ place = 'home', className = '', bare = false }) {
  const { status: a } = useAi();
  const { turns, answer } = useChat();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const show = a?.show || 'home';
  if (!a?.enabled || show === 'nowhere' || show === 'hidden') return null;
  const frame = bare ? className : `${className} rounded-2xl bg-card/90 p-4 shadow-sm ring-1 ring-life-100 dark:bg-life-900/70 dark:ring-life-700`;
  const sentNote = a.source === 'phone' ? t("Answered by this device's own {name}. What you asked and the answer stayed on the device.", { name: a.phone?.name }) : a.local ? t('Answered by your own model; nothing leaves home.') : t('Answered by a cloud AI at {host}: what it looks at leaves this computer.', { host: new URL(a.url).hostname });
  if (a.chat) {
    // A chat with Claude: kept in memory for this visit. Signing out, hiding Life Is, or Start over clears it.
    const talk = async (e) => {
      e.preventDefault();
      const words = question.trim();
      const was = chat.epoch();
      setBusy(true); setError('');
      try {
        const history = chat.get().turns.map((t) => ({ role: t.role, text: marked(t) })).slice(-HISTORY);
        const { data } = await axios.post('/api/assistant/ask', { question: words, history });
        if (chat.epoch() === was) {
          chat.addTurns([{ role: 'user', text: words }, { role: 'assistant', text: data.answer, parts: data.parts, sources: data.sources, doubts: data.doubts, cut: data.cut, given: data.given, suggestions: data.suggestions || [] }]);
          setQuestion('');
        }
      } catch (err) { if (chat.epoch() === was) setError(errorMessage(err, t("Couldn't get an answer"))); }
      setBusy(false);
    };
    return (
      <section className={frame} data-ask={place} data-chat>
        <Turns turns={turns} />
        <AskField onSubmit={talk} disabled={busy || !question.trim()} label={busy ? t('Thinking…') : t('Ask')}
          field={<input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label={t('Ask about your household')} placeholder={turns.length ? t('Ask a follow-up…') : t('Ask about your household…')} className={inputClass} autoFocus={bare} />} />
        {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className="basis-full text-xs text-gray-500 dark:text-life-300"><AiBadge className="mr-1" />{sentNote} {t('This chat is not saved. It clears when you sign out.')}</p>
          {turns.length > 0 && <button type="button" onClick={() => { clearChat(); setError(''); }} className={quietButtonClass}>{t('Start over')}</button>}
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
      <AskField onSubmit={ask} disabled={busy || !question.trim()} label={busy ? t('Thinking…') : t('Ask')}
        field={<input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label={t('Ask about your household')} placeholder={t('Ask about your household…')} className={inputClass} autoFocus={bare} />} />
      <p className="mt-1 text-xs text-gray-500 dark:text-life-300"><AiBadge className="mr-1" />{sentNote}</p>
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      {answer && (
        <div className="mt-3 space-y-2">
          <Answered text={answer.answer} parts={answer.parts} />
          <Checked answer={answer} onWrong={() => chat.setAnswer({ ...answer, wrong: true })} />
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
  const { status: a } = useAi();
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const panel = useRef(null);
  const on = Boolean(a?.enabled) && a.show !== 'nowhere' && a.show !== 'hidden' && !onHome;
  const close = () => { setOpen(false); button.current?.focus(); };
  // Gone from the bar (Home, or turned off) or on another page: the panel closes, so it never comes back by itself.
  useEffect(() => { setOpen(false); }, [on, path]);
  // The search window asks for the chat to open after it put an answer there (a photo of a price sign).
  useEffect(() => {
    if (!on) return undefined;
    const openIt = () => setOpen(true);
    window.addEventListener(OPEN_CHAT, openIt);
    return () => window.removeEventListener(OPEN_CHAT, openIt);
  }, [on]);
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
            className="safe-bottom safe-sides absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl bg-card shadow-xl focus:outline-none dark:bg-life-800 sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-[calc(26rem+env(safe-area-inset-right))] sm:rounded-none sm:pt-[env(safe-area-inset-top)]">
            <div className="flex items-center justify-between gap-2 border-b border-life-100 px-4 py-2 dark:border-life-700">
              <h2 className="font-display text-base font-bold text-life-800 dark:text-life-50">{t('Ask Life Is')} <AiBadge className="ml-1 align-middle" /></h2>
              <button type="button" onClick={close} className={quietButtonClass}>{t('Close')}</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <AskCard place="panel" bare />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

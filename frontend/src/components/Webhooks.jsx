import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CopyLine } from './Copy';
import { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { onDevice } from '../where';
import ServiceRow from './ServiceRow';
import { dateLocale, t, said } from '../lang.js';

// Webhooks, in Settings > Your own tools: a web address told when something changes (core/src/webhooks.ts says what is sent).
// Off until one is made. Each adult sees only their own.
const tall = 'min-h-[44px]';
const input = `${inputClass} ${tall}`;
const solid = `${buttonClass} ${tall}`;
const quiet = `${quietButtonClass} ${tall}`;
const danger = `${quiet} !border-red-300 !text-red-700 dark:!text-red-300`;
const when = (iso) => new Date(iso).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function Areas({ all, picked, onChange, name }) {
  const flip = (id) => onChange(picked.includes(id) ? picked.filter((a) => a !== id) : [...picked, id]);
  return (
    <fieldset>
      <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('What it hears about')}</legend>
      <div className="mt-1 grid gap-x-3 sm:grid-cols-2">
        {all.map((a) => (
          <label key={a.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-gray-800 dark:text-life-50">
            <input type="checkbox" name={`${name}-${a.id}`} checked={picked.includes(a.id)} onChange={() => flip(a.id)} className="h-5 w-5 flex-none accent-life-600" />
            {said(a.label)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Hook({ hook, all, run, busy, reload }) {
  const [editing, setEditing] = useState(false);
  const [areas, setAreas] = useState(hook.areas);
  const [removing, setRemoving] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const save = () => run(async () => { await axios.put(`/api/webhooks/${hook.id}`, { areas }); setEditing(false); await reload(); });
  return (
    <li className="space-y-2 rounded-xl border border-life-100 p-3 dark:border-life-700" data-hook={hook.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium text-gray-900 [overflow-wrap:anywhere] dark:text-life-50">{hook.name}</span>
        <span className={`text-xs font-semibold ${hook.on ? 'text-green-700 dark:text-green-300' : 'text-gray-600 dark:text-life-200'}`}>{hook.on ? t('On') : t('Off')}</span>
      </div>
      <p className="text-xs text-gray-600 [overflow-wrap:anywhere] dark:text-life-200">{hook.url}</p>
      <p className="text-sm text-gray-700 dark:text-life-100" data-hook-sends>{said(hook.sends)}</p>
      <p className="text-sm text-gray-700 dark:text-life-100">
        {hook.whole_house ? t('Hears about: {list}. For the whole house.', { list: all.filter((a) => hook.areas.includes(a.id)).map((a) => said(a.label)).join(', ') }) : t('Hears about: {list}.', { list: all.filter((a) => hook.areas.includes(a.id)).map((a) => said(a.label)).join(', ') })}
      </p>
      {hook.last_at && <p className="text-xs text-gray-600 dark:text-life-200" data-hook-last>{t('Last sent {when}: {status}', { when: when(hook.last_at), status: said(hook.last_status) })}</p>}
      <div className="space-y-1 text-sm">
        <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Secret, to check a message is from your Life Is')}</span>
        <CopyLine text={hook.secret} what={t('the secret')} />
      </div>
      {editing && (
        <div className="space-y-2">
          <Areas all={all} picked={areas} onChange={setAreas} name={`hook-${hook.id}`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || areas.length === 0} onClick={save} className={solid}>{t('Save')}</button>
            <button type="button" onClick={() => { setEditing(false); setAreas(hook.areas); }} className={quiet}>{t('Cancel')}</button>
          </div>
        </div>
      )}
      {showLog && (
        <ul className="space-y-1 text-xs text-gray-700 dark:text-life-100" aria-label={t('What was sent to {name}', { name: hook.name })}>
          {hook.deliveries.length === 0 && <li>{t('Nothing sent yet.')}</li>}
          {hook.deliveries.map((d, i) => <li key={i}>{when(d.at)} · {d.event} · {d.ok ? t('Delivered') : d.note}</li>)}
        </ul>
      )}
      {removing ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-800 dark:text-life-50">{t('Delete "{name}"? Nothing more is sent to it.', { name: hook.name })}</span>
          <button type="button" disabled={busy} onClick={() => run(async () => { await axios.delete(`/api/webhooks/${hook.id}`); await reload(); })} className={danger}>{t('Yes, delete it')}</button>
          <button type="button" onClick={() => setRemoving(false)} className={quiet}>{t('Keep it')}</button>
        </div>
      ) : !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => run(async () => { await axios.post(`/api/webhooks/${hook.id}/test`); await reload(); })} className={quiet} aria-label={t('Send a test to {name}', { name: hook.name })}>{t('Send a test')}</button>
          <button type="button" onClick={() => setShowLog(!showLog)} className={quiet} aria-expanded={showLog}>{showLog ? t('Hide what was sent') : t('What was sent')}</button>
          <button type="button" onClick={() => setEditing(true)} className={quiet} aria-label={t('Change what {name} hears about', { name: hook.name })}>{t('Change')}</button>
          <button type="button" disabled={busy} onClick={() => run(async () => { await axios.put(`/api/webhooks/${hook.id}`, { on: !hook.on }); await reload(); })} className={quiet} aria-label={hook.on ? t('Turn off {key}', { key: hook.name }) : t('Turn on {key}', { key: hook.name })}>{hook.on ? t('Turn off') : t('Turn on')}</button>
          <button type="button" disabled={busy} onClick={() => run(async () => { await axios.post(`/api/webhooks/${hook.id}/secret`); await reload(); })} className={quiet} aria-label={t('New secret for {name}', { name: hook.name })}>{t('New secret')}</button>
          <button type="button" onClick={() => setRemoving(true)} className={danger} aria-label={t('Delete {name}', { name: hook.name })}>{t('Delete')}</button>
        </div>
      )}
    </li>
  );
}

export function WebhooksService() {
  const [state, setState] = useState(null);
  const [making, setMaking] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [areas, setAreas] = useState(['groceries']);
  const [whole, setWhole] = useState(false);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try { setState((await axios.get('/api/webhooks')).data); } catch (err) { setMessage({ error: errorMessage(err, t("Your webhooks couldn't be loaded. Try again in a moment.")) }); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const run = async (work) => {
    setMessage(null);
    setBusy(true);
    try { await work(); } catch (err) { setMessage({ error: errorMessage(err, t("That didn't work. Try again in a moment.")) }); } finally { setBusy(false); }
  };
  const make = (e) => {
    e.preventDefault();
    run(async () => {
      await axios.post('/api/webhooks', { name, url, areas, whole_house: whole });
      setMaking(false); setName(''); setUrl(''); setAreas(['groceries']); setWhole(false);
      await reload();
    });
  };

  return (
    <ServiceRow icon="link" title={t('Webhooks')} line={t('Tell your own tools, like Home Assistant, when something changes. Off until you make one.')} on={Boolean(state?.hooks?.length)} anchors={['webhooks']} data-webhooks>
      <p className="text-sm text-gray-700 dark:text-life-100" data-webhooks-sends>{said(state?.sends)}</p>
      <HowThisWorks>
        <p>{t('Each message says which part changed (like "groceries"), whether something was added, changed or deleted, its number, and when. It never has names, notes or amounts, except the reminders below. Guns, measures, health records, gift ideas, passwords and keys, money and mail never send anything.')}</p>
        <p>{t("A webhook hears your own changes, and anyone's changes to the shared kitchen: groceries, pantry, meals and recipes. The person in charge can also make one for the whole house, which hears everyone's chores, things, pets, garden, media and projects.")}</p>
        <p>{t('Each message is signed: the X-LifeIs-Signature header is "sha256=" and the HMAC-SHA256 of the message, made with the webhook\'s secret. Your tool can check it to know the message came from your Life Is.')}</p>
        <p>{t('It can also remind. Pick Chores and upkeep to hear "chores.due" when a chore comes due and "chores.late" when it is past its day. Pick Pantry to hear "pantry.low" when food is at its low mark. These also send the name, and the due day or how much is left. Never money: bills and renewals are left out. Each is sent once for each due day, and pantry.low again only after the food was restocked.')}</p>
        <p>{t('If one fails 20 times in a row, it turns itself off. Turning it back on starts the count again.')}</p>
        {onDevice() && <p>{t('In the phone app, messages go out only while Life Is is open.')}</p>}
      </HowThisWorks>

      {message?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message.error}</p>}
      {state && !state.can_send && <p className="text-sm text-gray-700 dark:text-life-100">{t("This copy of Life Is can't reach other addresses, so webhooks can't be used here.")}</p>}
      {state && state.hooks.length === 0 && !making && state.can_send && <p className="text-sm text-gray-700 dark:text-life-100">{t('You have no webhooks.')}</p>}

      {state && state.hooks.length > 0 && (
        <ul className="space-y-3" aria-label={t('Your webhooks')}>
          {state.hooks.map((h) => <Hook key={h.id} hook={h} all={state.areas} run={run} busy={busy} reload={reload} />)}
        </ul>
      )}

      {state?.can_send && (making ? (
        <form onSubmit={make} className="space-y-3 rounded-xl border border-life-100 p-3 dark:border-life-700" data-new-hook>
          <Field label={t('Web address it sends to')}><input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={input} /></Field>
          <Field label={t('Name (for you)')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Kitchen display')} maxLength={80} className={input} /></Field>
          <Areas all={state.areas} picked={areas} onChange={setAreas} name="new-hook" />
          {state.may_whole_house && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-gray-800 dark:text-life-50">
              <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} className="h-5 w-5 flex-none accent-life-600" />
              {t("For the whole house: also everyone's chores, things, pets, garden, media and projects")}
            </label>
          )}
          {url && <p className="text-sm text-gray-700 dark:text-life-100" data-new-hook-sends>{t('Before you make it: it sends to {host} which part changed, added, changed or deleted, its number, and when. Never names, notes or amounts. The one exception is a reminder that a chore is due or food is low: it has the name, and the due day or amount left. Never money.', { host: (() => { try { return new URL(url).host; } catch { return t('that address'); } })() })}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !url || areas.length === 0} className={solid}>{t('Make the webhook')}</button>
            <button type="button" onClick={() => setMaking(false)} className={quiet}>{t('Cancel')}</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => { setMaking(true); setMessage(null); }} className={quiet}>{t('Make a webhook')}</button>
      ))}
    </ServiceRow>
  );
}

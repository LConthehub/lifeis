import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CopyLine } from './Copy';
import { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { serverOrigin } from '../where';
import ServiceRow from './ServiceRow';
import { dateLocale, t } from '../lang.js';
import { rich } from './Rich';

// API keys, in Settings > Your own tools: a key for your own scripts and tools, reaching only the parts you pick, to read
// or to change (server/src/apiKeys.ts). A hosted Life Is only; Settings leaves this out of the phone app.
const tall = 'min-h-[44px]';
const input = `${inputClass} ${tall}`;
const solid = `${buttonClass} ${tall}`;
const quiet = `${quietButtonClass} ${tall}`;
const danger = `${quiet} !border-red-300 !text-red-700 dark:!text-red-300`;
const CHOICES = [['', 'No'], ['read', 'Read'], ['change', 'Read and change']];

const wordsFor = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
};

/** One line per part, each with No, Read, or Read and change. */
function Grants({ areas, grants, onChange, name }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('What it may reach')}</legend>
      {areas.map((a) => (
        <label key={a.id} className="flex min-h-[44px] items-center justify-between gap-3 text-sm text-gray-800 dark:text-life-50">
          <span className="min-w-0">{a.label}</span>
          {/* inputClass carries w-full, which beat w-44 and pushed the box past the card on a phone. */}
          <select name={`${name}-${a.id}`} aria-label={a.label} value={grants[a.id] ?? ''} className={`${inputClass.replace('w-full', 'w-40')} ${tall} flex-none`}
            onChange={(e) => { const next = { ...grants }; if (e.target.value) next[a.id] = e.target.value; else delete next[a.id]; onChange(next); }}>
            {CHOICES.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
          </select>
        </label>
      ))}
    </fieldset>
  );
}

const reaches = (areas, grants) => {
  const of = (g) => areas.filter((a) => grants[a.id] === g).map((a) => a.label.toLowerCase());
  const read = of('read');
  const change = of('change');
  return [change.length ? t('Reads and changes {list}.', { list: change.join(', ') }) : '', read.length ? t('Reads {list}.', { list: read.join(', ') }) : ''].filter(Boolean).join(' ');
};

/** "Before you make it: anyone with this key reads and changes A, and reads B." (with "acts as NAME and" for a kid's key). */
const beforeMaking = (areas, grants, kidName) => {
  const of = (g) => areas.filter((a) => grants[a.id] === g).map((a) => a.label.toLowerCase()).join(', ');
  const change = of('change');
  const read = of('read');
  if (kidName) {
    if (change && read) return t('Before you make it: anyone with this key acts as {name} and reads and changes {change}, and reads {read}.', { name: kidName, change, read });
    if (change) return t('Before you make it: anyone with this key acts as {name} and reads and changes {change}.', { name: kidName, change });
    return t('Before you make it: anyone with this key acts as {name} and reads {read}.', { name: kidName, read });
  }
  if (change && read) return t('Before you make it: anyone with this key reads and changes {change}, and reads {read}.', { change, read });
  if (change) return t('Before you make it: anyone with this key reads and changes {change}.', { change });
  return t('Before you make it: anyone with this key reads {read}.', { read });
};

function Key({ k, areas, kidAreas, run, busy, setState }) {
  const [editing, setEditing] = useState(false);
  const [grants, setGrants] = useState(k.grants);
  const [removing, setRemoving] = useState(false);
  return (
    <li className="space-y-2 rounded-xl border border-life-100 p-3 dark:border-life-700" data-api-key={k.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium text-gray-900 [overflow-wrap:anywhere] dark:text-life-50">{k.name}</span>
        {k.for_kid && <span className="text-xs font-semibold text-gray-800 dark:text-life-50" data-api-key-kid>{t('For {name}', { name: k.for_kid.name })}</span>}
        <span className={`text-xs font-semibold ${k.on ? 'text-green-700 dark:text-green-300' : 'text-gray-600 dark:text-life-200'}`}>{k.on ? t('On') : t('Off')}</span>
      </div>
      <p className="text-xs text-gray-600 dark:text-life-200">{rich(t('Ends in {hint}'), { hint: <span className="font-mono">{k.hint}</span> })} · {k.last_used_on ? t('Last used {date}', { date: wordsFor(k.last_used_on) }) : t('Never used')}. {t("Stops by itself on {date} if it isn't used.", { date: wordsFor(k.stops_on) })}</p>
      {k.for_kid && <p className="text-sm text-gray-700 dark:text-life-100">{t('This key acts as {name}. It sees only what {name} can see.', { name: k.for_kid.name })}</p>}
      <p className="text-sm text-gray-700 dark:text-life-100" data-api-key-reaches>{reaches(areas, k.grants)}</p>
      {editing ? (
        <div className="space-y-2">
          <Grants areas={k.for_kid ? areas.filter((a) => kidAreas.includes(a.id)) : areas} grants={grants} onChange={setGrants} name={`key-${k.id}`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || Object.keys(grants).length === 0} className={solid}
              onClick={() => run(async () => { setState((await axios.put(`/api/api-keys/${k.id}`, { grants })).data); setEditing(false); })}>{t('Save')}</button>
            <button type="button" onClick={() => { setEditing(false); setGrants(k.grants); }} className={quiet}>{t('Cancel')}</button>
          </div>
        </div>
      ) : removing ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-800 dark:text-life-50">{t('Delete "{name}"? It stops working at once.', { name: k.name })}</span>
          <button type="button" disabled={busy} onClick={() => run(async () => { setState((await axios.delete(`/api/api-keys/${k.id}`)).data); })} className={danger}>{t('Yes, delete it')}</button>
          <button type="button" onClick={() => setRemoving(false)} className={quiet}>{t('Keep it')}</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className={quiet} aria-label={t('Change what {name} may reach', { name: k.name })}>{t('Change')}</button>
          <button type="button" disabled={busy} onClick={() => run(async () => { setState((await axios.put(`/api/api-keys/${k.id}`, { on: !k.on })).data); })} className={quiet} aria-label={k.on ? t('Turn off {key}', { key: k.name }) : t('Turn on {key}', { key: k.name })}>{k.on ? t('Turn off') : t('Turn on')}</button>
          <button type="button" onClick={() => setRemoving(true)} className={danger} aria-label={t('Delete {name}', { name: k.name })}>{t('Delete')}</button>
        </div>
      )}
    </li>
  );
}

export function ApiKeys() {
  const [state, setState] = useState(null);
  const [making, setMaking] = useState(false);
  const [name, setName] = useState('');
  const [grants, setGrants] = useState({});
  const [password, setPassword] = useState('');
  const [forKid, setForKid] = useState('');
  const [shown, setShown] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try { setState((await axios.get('/api/api-keys')).data); } catch (err) { setMessage({ error: errorMessage(err, t("Your API keys couldn't be loaded. Try again in a moment.")) }); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const run = async (work) => {
    setMessage(null);
    setBusy(true);
    try { await work(); } catch (err) { setMessage({ error: errorMessage(err, t("That didn't work. Try again in a moment.")) }); } finally { setBusy(false); }
  };
  const reset = () => { setMaking(false); setName(''); setGrants({}); setPassword(''); setForKid(''); };
  const kid = state?.kids?.find((x) => String(x.id) === forKid) ?? null;
  const pickFor = (value) => {
    setForKid(value);
    const target = state.kids.find((x) => String(x.id) === value);
    // A kid key keeps only the parts a kid may reach.
    if (target) setGrants((was) => Object.fromEntries(Object.entries(was).filter(([id]) => state.kid_areas.includes(id))));
  };
  // The most keys is per owner: a kid's keys count against the kid, your own against you.
  const countFor = (kidId) => (state?.keys ?? []).filter((k) => (kidId ? k.for_kid?.id === kidId : !k.for_kid)).length;
  const full = state ? countFor(kid?.id ?? null) >= state.most : false;
  const make = (e) => {
    e.preventDefault();
    run(async () => {
      const { data } = await axios.post('/api/api-keys', { name, grants, password, ...(kid ? { for_kid: kid.id } : {}) });
      setState(data);
      setShown({ key: data.key, made: data.made });
      reset();
    });
  };
  const origin = serverOrigin();

  return (
    <ServiceRow icon="lock" title={t('API keys')} line={t('Let your own scripts and tools read or change the parts you pick. Off until you make a key.')} on={Boolean(state?.keys?.length)} anchors={['api-keys']} data-api-keys>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Anyone with a key can do what it allows, as you.')}</p>
      <HowThisWorks>
        <p>{t('Send the key in each request\'s Authorization header: "Bearer " and the key. The addresses and answers are the same ones these pages use. For example, to read the grocery list:')}</p>
        <p className="font-mono text-xs [overflow-wrap:anywhere]">curl -H "Authorization: Bearer lip_..." {origin}/api/kitchen/grocery</p>
        <p>{t('A key reaches only the parts you pick. Guns and ammunition, measures, health records, gift ideas, money, mail, settings, sign-in and other keys are never reached by any key. Amounts of money are left out of everything a key reads, and so are gifts.')}</p>
        <p>{t('Some steps that belong to a page are kept out too, like camera scans, imports, prices and receipts.')}</p>
        {state && (
          <ul className="space-y-0.5 text-xs" aria-label={t("Where each part's addresses start")}>
            {state.areas.map((a) => <li key={a.id}>{a.label}: <span className="font-mono [overflow-wrap:anywhere]">{a.starts.join(', ')}</span></li>)}
          </ul>
        )}
        <p>{t('Reading uses GET. Adding, changing and deleting need "Read and change". Something deleted through a key goes to your trash for 30 days.')}</p>
        <p>{t('A key may be used 60 times a minute. A key not used for a year stops by itself.')}</p>
      </HowThisWorks>

      {shown && (
        <div className="space-y-3 rounded-xl border border-honey-400 bg-honey-100 p-4 dark:border-honey-500 dark:bg-life-900" data-new-api-key>
          <p className="text-sm text-gray-800 dark:text-life-50"><strong>{t('Copy "{name}" now.', { name: shown.made.name })}</strong> {t("This is the only time Life Is shows it. It keeps only a scrambled form, so it can't show it again. If it is lost, make a new key.")}</p>
          <CopyLine text={shown.key} what={t('the key')} />
          <button type="button" onClick={() => setShown(null)} className={solid}>{t("I've copied it")}</button>
        </div>
      )}

      {message?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message.error}</p>}
      {state && state.keys.length === 0 && !making && !shown && <p className="text-sm text-gray-700 dark:text-life-100">{t('You have no API keys.')}</p>}

      {state && state.keys.length > 0 && (
        <ul className="space-y-3" aria-label={t('Your API keys')}>
          {state.keys.map((k) => <Key key={k.id} k={k} areas={state.areas} kidAreas={state.kid_areas} run={run} busy={busy} setState={setState} />)}
        </ul>
      )}

      {state && !making && (
        countFor(null) >= state.most && !state.kids.length
          ? <p className="text-sm text-gray-700 dark:text-life-100">{t("That is {n} keys. Delete one you don't use to make another.", { n: state.most })}</p>
          : <button type="button" onClick={() => { setMaking(true); setMessage(null); }} className={quiet}>{t('Make an API key')}</button>
      )}

      {state && making && (
        <form onSubmit={make} className="space-y-3 rounded-xl border border-life-100 p-3 dark:border-life-700" aria-label={t('Make an API key')}>
          {state.kids.length > 0 && (
            <Field label={t('For')}>
              <select value={forKid} onChange={(e) => pickFor(e.target.value)} className={input} aria-label={t('For')}>
                <option value="">{t('Me')}</option>
                {state.kids.map((x) => <option key={x.id} value={String(x.id)}>{x.name}</option>)}
              </select>
            </Field>
          )}
          {kid && <p className="text-sm text-gray-700 dark:text-life-100" data-new-api-key-kid>{t('This key acts as {name}. It sees only what {name} can see.', { name: kid.name })}</p>}
          {full && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{kid ? t("That is {n} keys for {name}. Delete one you don't use to make another.", { n: state.most, name: kid.name }) : t("That is {n} keys. Delete one you don't use to make another.", { n: state.most })}</p>}
          <Field label={t('What is it for? (a name)')}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t('Kitchen script')} className={input} required />
          </Field>
          <Grants areas={kid ? state.areas.filter((a) => state.kid_areas.includes(a.id)) : state.areas} grants={grants} onChange={setGrants} name="new-key" />
          {Object.keys(grants).length > 0 && <p className="text-sm text-gray-700 dark:text-life-100" data-new-api-key-reaches>{beforeMaking(state.areas, grants, kid?.name)}</p>}
          <Field label={t('Your password, to make it')}>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={input} required />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || full || !name.trim() || Object.keys(grants).length === 0 || !password} className={solid}>{t('Make the key')}</button>
            <button type="button" onClick={reset} className={quiet}>{t('Cancel')}</button>
          </div>
        </form>
      )}
    </ServiceRow>
  );
}

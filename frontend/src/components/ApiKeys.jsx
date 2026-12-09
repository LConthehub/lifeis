import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CopyLine } from './Copy';
import { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { serverOrigin } from '../where';
import ServiceRow from './ServiceRow';

// API keys, in Settings > Connections: a key for your own scripts and tools, reaching only the parts you pick, to read
// or to change (server/src/apiKeys.ts). A hosted Life Is only; Settings leaves this out of the phone app.
const tall = 'min-h-[44px]';
const input = `${inputClass} ${tall}`;
const solid = `${buttonClass} ${tall}`;
const quiet = `${quietButtonClass} ${tall}`;
const danger = `${quiet} !border-red-300 !text-red-700 dark:!text-red-300`;
const CHOICES = [['', 'No'], ['read', 'Read'], ['change', 'Read and change']];

const wordsFor = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

/** One line per part, each with No, Read, or Read and change. */
function Grants({ areas, grants, onChange, name }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium text-gray-600 dark:text-life-200">What it may reach</legend>
      {areas.map((a) => (
        <label key={a.id} className="flex min-h-[44px] items-center justify-between gap-3 text-sm text-gray-800 dark:text-life-50">
          <span>{a.label}</span>
          <select name={`${name}-${a.id}`} aria-label={a.label} value={grants[a.id] ?? ''} className={`${inputClass} ${tall} w-44 flex-none`}
            onChange={(e) => { const next = { ...grants }; if (e.target.value) next[a.id] = e.target.value; else delete next[a.id]; onChange(next); }}>
            {CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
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
  return [change.length ? `Reads and changes ${change.join(', ')}.` : '', read.length ? `Reads ${read.join(', ')}.` : ''].filter(Boolean).join(' ');
};

function Key({ k, areas, run, busy, setState }) {
  const [editing, setEditing] = useState(false);
  const [grants, setGrants] = useState(k.grants);
  const [removing, setRemoving] = useState(false);
  return (
    <li className="space-y-2 rounded-xl border border-life-100 p-3 dark:border-life-700" data-api-key={k.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium text-gray-900 [overflow-wrap:anywhere] dark:text-life-50">{k.name}</span>
        <span className={`text-xs font-semibold ${k.on ? 'text-green-700 dark:text-green-300' : 'text-gray-600 dark:text-life-200'}`}>{k.on ? 'On' : 'Off'}</span>
      </div>
      <p className="text-xs text-gray-600 dark:text-life-200">Ends in <span className="font-mono">{k.hint}</span> · {k.last_used_on ? `Last used ${wordsFor(k.last_used_on)}` : 'Never used'}. Stops by itself on {wordsFor(k.stops_on)} if it isn't used.</p>
      <p className="text-sm text-gray-700 dark:text-life-100" data-api-key-reaches>{reaches(areas, k.grants)}</p>
      {editing ? (
        <div className="space-y-2">
          <Grants areas={areas} grants={grants} onChange={setGrants} name={`key-${k.id}`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || Object.keys(grants).length === 0} className={solid}
              onClick={() => run(async () => { setState((await axios.put(`/api/api-keys/${k.id}`, { grants })).data); setEditing(false); })}>Save</button>
            <button type="button" onClick={() => { setEditing(false); setGrants(k.grants); }} className={quiet}>Cancel</button>
          </div>
        </div>
      ) : removing ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-800 dark:text-life-50">Delete "{k.name}"? It stops working at once.</span>
          <button type="button" disabled={busy} onClick={() => run(async () => { setState((await axios.delete(`/api/api-keys/${k.id}`)).data); })} className={danger}>Yes, delete it</button>
          <button type="button" onClick={() => setRemoving(false)} className={quiet}>Keep it</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(true)} className={quiet} aria-label={`Change what ${k.name} may reach`}>Change</button>
          <button type="button" disabled={busy} onClick={() => run(async () => { setState((await axios.put(`/api/api-keys/${k.id}`, { on: !k.on })).data); })} className={quiet} aria-label={`${k.on ? 'Turn off' : 'Turn on'} ${k.name}`}>{k.on ? 'Turn off' : 'Turn on'}</button>
          <button type="button" onClick={() => setRemoving(true)} className={danger} aria-label={`Delete ${k.name}`}>Delete</button>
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
  const [shown, setShown] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try { setState((await axios.get('/api/api-keys')).data); } catch (err) { setMessage({ error: errorMessage(err, "Your API keys couldn't be loaded. Try again in a moment.") }); }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const run = async (work) => {
    setMessage(null);
    setBusy(true);
    try { await work(); } catch (err) { setMessage({ error: errorMessage(err, "That didn't work. Try again in a moment.") }); } finally { setBusy(false); }
  };
  const reset = () => { setMaking(false); setName(''); setGrants({}); setPassword(''); };
  const make = (e) => {
    e.preventDefault();
    run(async () => {
      const { data } = await axios.post('/api/api-keys', { name, grants, password });
      setState(data);
      setShown({ key: data.key, made: data.made });
      reset();
    });
  };
  const origin = serverOrigin();

  return (
    <ServiceRow icon="lock" title="API keys" line="Let your own scripts and tools read or change the parts you pick. Off until you make a key." on={Boolean(state?.keys?.length)} anchors={['api-keys']} data-api-keys>
      <p className="text-sm text-gray-700 dark:text-life-100">Anyone with a key can do what it allows, as you.</p>
      <HowThisWorks>
        <p>Send the key in each request's Authorization header: "Bearer " and the key. The addresses and answers are the same ones these pages use. For example, to read the grocery list:</p>
        <p className="font-mono text-xs [overflow-wrap:anywhere]">curl -H "Authorization: Bearer lip_..." {origin}/api/kitchen/grocery</p>
        <p>A key reaches only the parts you pick. Guns and ammunition, measures, health records, gift ideas, money, mail, settings, sign-in and other keys are never reached by any key. Amounts of money are left out of everything a key reads, and so are gifts.</p>
        <p>Some steps that belong to a page are kept out too, like camera scans, imports, prices and receipts.</p>
        {state && (
          <ul className="space-y-0.5 text-xs" aria-label="Where each part's addresses start">
            {state.areas.map((a) => <li key={a.id}>{a.label}: <span className="font-mono [overflow-wrap:anywhere]">{a.starts.join(', ')}</span></li>)}
          </ul>
        )}
        <p>Reading uses GET. Adding, changing and deleting need "Read and change". Something deleted through a key goes to your trash for 30 days.</p>
        <p>A key may be used 60 times a minute. A key not used for a year stops by itself.</p>
      </HowThisWorks>

      {shown && (
        <div className="space-y-3 rounded-xl border border-honey-400 bg-honey-100 p-4 dark:border-honey-500 dark:bg-life-900" data-new-api-key>
          <p className="text-sm text-gray-800 dark:text-life-50"><strong>Copy "{shown.made.name}" now.</strong> This is the only time Life Is shows it. It keeps only a scrambled form, so it can't show it again. If it is lost, make a new key.</p>
          <CopyLine text={shown.key} what="the key" />
          <button type="button" onClick={() => setShown(null)} className={solid}>I've copied it</button>
        </div>
      )}

      {message?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message.error}</p>}
      {state && state.keys.length === 0 && !making && !shown && <p className="text-sm text-gray-700 dark:text-life-100">You have no API keys.</p>}

      {state && state.keys.length > 0 && (
        <ul className="space-y-3" aria-label="Your API keys">
          {state.keys.map((k) => <Key key={k.id} k={k} areas={state.areas} run={run} busy={busy} setState={setState} />)}
        </ul>
      )}

      {state && !making && (
        state.keys.length >= state.most
          ? <p className="text-sm text-gray-700 dark:text-life-100">That is {state.most} keys. Delete one you don't use to make another.</p>
          : <button type="button" onClick={() => { setMaking(true); setMessage(null); }} className={quiet}>Make an API key</button>
      )}

      {state && making && (
        <form onSubmit={make} className="space-y-3 rounded-xl border border-life-100 p-3 dark:border-life-700" aria-label="Make an API key">
          <Field label="What is it for? (a name)">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Kitchen script" className={input} required />
          </Field>
          <Grants areas={state.areas} grants={grants} onChange={setGrants} name="new-key" />
          {Object.keys(grants).length > 0 && <p className="text-sm text-gray-700 dark:text-life-100" data-new-api-key-reaches>Before you make it: anyone with this key {reaches(state.areas, grants).replace(/^R/, 'r').replace('. Reads', ', and reads')}</p>}
          <Field label="Your password, to make it">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={input} required />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !name.trim() || Object.keys(grants).length === 0 || !password} className={solid}>Make the key</button>
            <button type="button" onClick={reset} className={quiet}>Cancel</button>
          </div>
        </form>
      )}
    </ServiceRow>
  );
}

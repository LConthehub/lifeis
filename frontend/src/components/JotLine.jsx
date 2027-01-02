import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { cardClass, errorMessage, inputClass } from './ui';
import { t } from '../lang.js';
import JotTies from './JotTies';

/**
 * "Jot it down": one line on Home for a stray thought. Type it and press Enter. It is added to the signed-in person's
 * own jottings, which nobody else can see. Shows the last few they have not checked off, and a way to all of them.
 */
export default function JotLine({ className = '' }) {
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The jotting just added, while Life Is has something to ask about it ("Tie this to ...?").
  const [asked, setAsked] = useState(null);
  const load = useCallback(() => { axios.get('/api/jottings').then(({ data }) => setList(data)).catch(() => setList([])); }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const { data: made } = await axios.post('/api/jottings', { text });
      setText('');
      setAsked(made?.asks?.length ? made : null);
      load();
    } catch (err) { setError(errorMessage(err, t("Couldn't add it. Try again."))); } finally { setBusy(false); }
  };

  const open = (list ?? []).filter((j) => !j.done);
  return (
    <section className={`${cardClass} ${className}`} aria-label={t('Jot it down')} data-card="jot">
      <form onSubmit={add} className="space-y-2">
        <h2 className="font-semibold text-life-800 dark:text-life-50"><label htmlFor="jot-line">{t('Jot it down')}</label></h2>
        <input id="jot-line" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} enterKeyHint="done" autoComplete="off"
          placeholder={t('A thought, then Enter')} className={`${inputClass} min-h-[44px]`} />
      </form>
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      {asked && (
        <div className="mt-2" data-jot-asked>
          <JotTies jotting={asked} onError={setError} onChanged={(next) => { setAsked(next?.asks?.length ? next : null); load(); }} />
        </div>
      )}
      {open.length > 0 && (
        <ul className="mt-2 space-y-1" data-jot-latest>
          {open.slice(0, 3).map((j) => <li key={j.id} className="break-words text-sm text-gray-800 dark:text-life-50">{j.text}</li>)}
        </ul>
      )}
      <Link to="/jottings" className="mt-1 inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">
        {open.length > 0 ? t('All your jottings ({n} open)', { n: open.length }) : t('Your jottings')}
      </Link>
    </section>
  );
}

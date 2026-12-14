import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { cardClass } from './ui';
import { ForgetSheet } from '../print/FilledSheets';
import { PrintMenu } from '../print/PrintFrame';
import { said, t } from '../lang.js';

const small = 'inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-0.5 text-sm text-life-600 underline disabled:opacity-50 dark:text-life-200';

/** A line's name and what there is to say about it. An older Life Is (the phone app can talk to one) sends only the whole line. */
const parts = (line) => {
  if (line.name) return [line.name, said(line.note)];
  const at = line.text.lastIndexOf(': ');
  return at < 0 ? [line.text, ''] : [line.text.slice(0, at), line.text.slice(at + 2)];
};

/**
 * A few quiet things not to forget, for the signed-in person. Shows nothing at all when there is nothing to say.
 * Done on a chore or job records it; on anything else it just puts the line away until it changes.
 * `cards` is the Home cards on screen: what they already list is left out here. `className` places the box in Home's grid.
 */
export default function DontForget({ cards = [], className = '' }) {
  const [lines, setLines] = useState([]);
  const [busy, setBusy] = useState(false);
  const shown = `?cards=${cards.join(',')}`;
  useEffect(() => { axios.get(`/api/home/dont-forget${shown}`).then(({ data }) => setLines(data)).catch(() => setLines([])); }, [shown]);

  const put = async (line, action) => {
    setBusy(true);
    try {
      if (action === 'done' && line.job_id !== null) {
        await axios.post(`/api/things/upkeep/${line.job_id}/done`, {});
        const { data } = await axios.get(`/api/home/dont-forget${shown}`);
        setLines(data);
      } else {
        const { data } = await axios.post(`/api/home/dont-forget/${line.key}${shown}`, { action: action === 'done' ? 'notnow' : action });
        setLines(data);
      }
    } catch { /* the line stays; try again */ } finally { setBusy(false); }
  };

  if (lines.length === 0) return null;
  return (

    <section className={`${cardClass} ${className}`} data-card="dont-forget">
      <div className="flex flex-wrap items-center gap-x-3">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t("Don't forget")}</h2>
        <PrintMenu inline link label={t('Print')} ways={[['forget', t("Print today's Don't forget")]]} onPrint={() => setTimeout(() => window.print(), 60)}>
          <p className="text-sm text-gray-600 dark:text-life-100">{t('One letter page with these lines, a box beside each, and blank lines to write more.')}</p>
        </PrintMenu>
      </div>
      <ul>
        {lines.map((line) => {
          const [name, note] = parts(line);
          return (
            <li key={line.key} data-line={line.key} className="flex flex-wrap items-center gap-x-3 py-1">
              <Link to={line.to} className="flex min-h-[44px] min-w-0 flex-1 basis-32 flex-col justify-center hover:underline">
                <span className="break-words text-sm font-bold text-life-800 dark:text-life-50">{name}</span>
                {note && <span className="break-words text-xs text-gray-500 dark:text-life-300">{note}</span>}
              </Link>
              <div className="ml-auto flex gap-x-3">
                <button type="button" disabled={busy} onClick={() => put(line, 'done')} className={small}>{t('Done')}</button>
                <button type="button" disabled={busy} onClick={() => put(line, 'later')} className={small}>{t('Later')}</button>
                <button type="button" disabled={busy} onClick={() => put(line, 'notnow')} className={small}>{t('Not now')}</button>
              </div>
            </li>
          );
        })}
      </ul>

      <ForgetSheet lines={lines} />
    </section>
  );
}

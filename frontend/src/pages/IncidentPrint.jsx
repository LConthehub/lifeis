import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { buttonClass, cardClass } from '../components/ui';
import PrintFrame, { PrintStyleChoice } from '../print/PrintFrame';
import { dayText, momentText } from './IncidentLog';
import { dateLocale, plural, t } from '../lang.js';

/**
 * The whole incident log as one record on letter paper, oldest first, each entry with when it was written and each thing
 * added to it with when that was written. It is made here on this person's own Life Is and goes nowhere unless they send it.
 */
const LOCK_RULE = t('An entry can be changed or taken away for 24 hours after you write it. After that it can only be added to. Nothing you add can be changed. That keeps the record sound if you need it later.');
const PRINT_RULES = `
@media print {
  @page { size: letter; margin: 0.6in; }
  .log-sheet { color: #000 !important; background: #fff !important; box-shadow: none !important; border-radius: 0 !important; font-size: 10.5pt; padding: 0 !important; }
  .log-entry { break-inside: avoid-page; page-break-inside: avoid; }
  .log-entry h3 { break-after: avoid; page-break-after: avoid; }
}`;

export default function IncidentPrintPage() {
  const [list, setList] = useState(null);
  useEffect(() => { axios.get('/api/incidents').then(({ data }) => setList(data)).catch(() => setList([])); }, []);
  if (list === null) return null;
  const none = list.length === 0;
  return (
    <div className="space-y-4">
      <style>{PRINT_RULES}</style>
      <div className="space-y-3 print:hidden">
        <Link to="/incident-log" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Incident log')}</Link>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Print or save the whole log')}</h1>
        <p className="text-sm text-gray-600 dark:text-life-100">{t('The whole log as one record on letter paper, the oldest entry first. Each entry shows when it was written, and each addition shows when it was added. It is made here on your own Life Is and goes nowhere unless you send it.')}</p>
        <section className={`${cardClass} space-y-3`}>
          <PrintStyleChoice />
          <button type="button" disabled={none} onClick={() => window.print()} className={`${buttonClass} min-h-[44px]`}>{t('Print or save as PDF')}</button>
        </section>
      </div>
      <PrintFrame phrase={t('Life is in order')} title={t('Incident log')} className="log-sheet space-y-4 rounded-xl bg-card p-4 text-black print:bg-white sm:p-6" aria-label={t('The incident log')}>
        <header className="space-y-1">
          <p className="text-sm text-gray-700">{t('Kept privately in Life Is. {count}. Made on {date}.', { count: plural(list.length, '{n} entry', '{n} entries'), date: new Date().toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric', year: 'numeric' }) })}</p>
          <p className="text-xs text-gray-700">{LOCK_RULE}</p>
        </header>
        {none && <p className="text-sm text-gray-600">{t('No entries yet.')}</p>}
        {list.map((x, n) => (
          <section key={x.id} className="log-entry space-y-1.5 border-t-2 border-gray-800 pt-2" data-print-entry>
            <h3 className="font-semibold">{n + 1}. {dayText(x.happened_on)}{x.happened_time ? `, ${x.happened_time}` : ''}</h3>
            <p className="text-xs text-gray-700">{t('Written {when}', { when: momentText(x.written_at) })}</p>
            <p className="whitespace-pre-wrap break-words text-sm"><span className="font-semibold">{t('What happened:')} </span>{x.what}</p>
            {x.who && <p className="whitespace-pre-wrap break-words text-sm"><span className="font-semibold">{t('Who was there:')} </span>{x.who}</p>}
            {x.kept && <p className="whitespace-pre-wrap break-words text-sm"><span className="font-semibold">{t('What was kept:')} </span>{x.kept}</p>}
            {x.additions.map((a) => (
              <p key={a.id} className="whitespace-pre-wrap break-words border-l-2 border-gray-500 pl-3 text-sm"><span className="font-semibold">{t('Added {when}:', { when: momentText(a.written_at) })} </span>{a.words}</p>
            ))}
          </section>
        ))}
      </PrintFrame>
    </div>
  );
}

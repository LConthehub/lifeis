import { useState } from 'react';
import { t } from '../lang.js';

// The note at the top of the demo that runs in a visitor's own browser (frontend/src/device/demo.jsx), with the
// button that puts the sample data back and one that leads to the page that says where to get Life Is.
// window.lifeisDemo.startOver is made there.
export default function BrowserDemoNote() {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const startOver = async () => { setBusy(true); await window.lifeisDemo?.startOver?.(); };
  const button = 'min-h-[44px] rounded-xl border border-life-200 px-4 py-2 text-sm font-medium text-life-700 hover:bg-life-50 disabled:opacity-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-800';
  return (
    <div className="mb-4 rounded-xl bg-card/90 px-4 py-2.5 text-sm text-gray-700 shadow print:hidden dark:bg-life-800 dark:text-life-100" role="note" data-demo-banner>
      <p>
        <strong className="text-life-700 dark:text-life-100">{t('Demo.')}</strong> {t('This household is made up. It runs in your own browser, and what you type stays on this device and goes nowhere.')}
        {' '}{t("It lasts until you press Start over or clear your browser's data. Nothing here reaches outside.")} <a href="https://lifeis.living" className="underline">{t('About Life Is')}</a>
      </p>
      {asking ? (
        <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label={t('Start over')}>
          <span>{t('Put the sample data back? What you added is erased.')}</span>
          <button type="button" onClick={startOver} disabled={busy} className={button} data-demo-sure>{busy ? t('Starting over…') : t('Yes, start over')}</button>
          <button type="button" onClick={() => setAsking(false)} disabled={busy} className={button}>{t('No, keep it')}</button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <a href="https://lifeis.living/get" className="inline-flex min-h-[44px] items-center rounded-xl bg-life-700 px-4 py-2 text-sm font-semibold text-white" data-demo-get>{t('Get the app')}</a>
          <button type="button" onClick={() => setAsking(true)} className={button} data-demo-start-over>{t('Start over')}</button>
        </div>
      )}
    </div>
  );
}

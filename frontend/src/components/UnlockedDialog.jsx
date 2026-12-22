import { useEffect, useRef, useState } from 'react';
import { storeName } from '../where';
import { closeUnlocked, unlockedSaying } from '../unlocked';
import Modal, { buttonClass } from './ui';
import { t } from '../lang.js';

/** After the unlock goes through: says so, over whatever is open, until the person closes it. Mounted once (App.jsx). See unlocked.js. */
export default function UnlockedDialog() {
  const [how, setHow] = useState(unlockedSaying);
  const box = useRef(null);
  useEffect(() => {
    const look = () => setHow(unlockedSaying());
    look();
    window.addEventListener('lifeis-unlocked', look);
    return () => window.removeEventListener('lifeis-unlocked', look);
  }, []);

  // It can sit over a form that is a dialog too. Escape must close only this one, and Tab must stay here.
  useEffect(() => {
    if (!how) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); closeUnlocked(); return; }
      if (event.key !== 'Tab') return;
      event.stopPropagation();
      event.preventDefault();
      const stops = [...(box.current?.closest('[role="dialog"]')?.querySelectorAll('button') ?? [])];
      if (stops.length === 0) return;
      const at = stops.indexOf(document.activeElement);
      stops[(at + (event.shiftKey ? (at < 0 ? 0 : -1) : 1) + stops.length) % stops.length].focus();
    };
    // The dialog it was bought from closes a moment later and hands focus back to the page behind: it comes back here.
    const onFocus = (event) => { const mine = box.current?.closest('[role="dialog"]'); if (mine && !mine.contains(event.target)) mine.focus(); };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus);
    return () => { window.removeEventListener('keydown', onKey, true); document.removeEventListener('focusin', onFocus); };
  }, [how]);

  if (!how) return null;
  const line = 'text-sm text-gray-800 dark:text-life-50';
  return (
    <Modal title={t('Life Is is unlocked')} onClose={closeUnlocked} over>
      <div ref={box} data-unlocked-said={how} role="status" className="space-y-2">
        <p className={line}>
          {how === 'bought' && t('Your purchase went through. Thank you.')}
          {how === 'restored' && t('Your purchase is back.')}
          {how === 'found' && t('Your purchase was found with {store}.', { store: t(storeName()) })}
          {how === 'code' && t('That code worked. Thank you.')}
        </p>
        <p className={line}>{t('Every part of Life Is is yours on this device, for good. There is nothing to renew.')}</p>
        <div className="pt-1"><button type="button" onClick={closeUnlocked} className={`${buttonClass} min-h-[44px]`}>{t('Done')}</button></div>
      </div>
    </Modal>
  );
}

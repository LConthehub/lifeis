import { useState } from 'react';
import { unlockTools } from '../where';
import { buttonClass, quietButtonClass } from './ui';

/**
 * "Unlock Life Is" and "Restore my purchase", with a plain sentence about what happens. Only in the app keeping
 * everything on the device; on a hosted Life Is nothing shows (it is free there). Tells the rest of the page to
 * look again (the 'lifeis-access' event) once the answer changes.
 */
export default function UnlockButtons({ price }) {
  const tools = unlockTools();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  if (!tools || !tools.available()) return null;
  const run = (what) => async () => {
    setBusy(true); setSaid('');
    const got = await tools[what]();
    setBusy(false);
    window.dispatchEvent(new Event('lifeis-access'));
    if (got.unlocked === true) setSaid('Life Is is unlocked. Thank you.');
    else if (got.unlocked === false) setSaid(what === 'restore' ? 'Google Play has no purchase of Life Is for this account.' : 'The purchase was not finished. Nothing was charged.');
    else setSaid(`${got.problem} Nothing was changed.`);
  };
  return (
    <div data-unlock-buttons className="mt-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={run('buy')} className={`${buttonClass} min-h-[44px]`}>Unlock Life Is</button>
        <button type="button" disabled={busy} onClick={run('restore')} className={`${quietButtonClass} min-h-[44px]`}>Restore my purchase</button>
      </div>
      <p className="mt-2 text-xs text-gray-600 dark:text-life-100">
        One purchase{price ? ` of ${price}` : ''}, through Google Play. No account with us, and nothing about you is sent by Life Is. It covers the phone app and the Windows version. Bought it before, on this phone or another? Restore it.
      </p>
      {said && <p role="status" data-unlock-said className="mt-2 text-sm text-life-800 dark:text-life-50">{said}</p>}
    </div>
  );
}

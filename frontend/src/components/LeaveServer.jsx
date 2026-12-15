import { useState } from 'react';
import { chooseAgain } from '../where';
import { t } from '../lang.js';

/** The button that goes back to the first question in the phone app. If that can't be done it says so and can be pressed again. */
export default function LeaveServer({ children, className, ...rest }) {
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setSaid('');
    const ok = await chooseAgain();
    if (ok === false) { setSaid(t('Couldn’t leave that Life Is just now. Try again.')); setBusy(false); }
  };
  return (
    <>
      <button type="button" disabled={busy} onClick={go} className={className} {...rest}>{children}</button>
      {said && <span role="alert" className="mt-2 block text-sm text-gray-700 dark:text-life-100" data-leave-failed>{said}</span>}
    </>
  );
}

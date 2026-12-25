import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { onDevice } from '../where';
import { whatsNewNote } from '../whatsNew.js';
import Modal, { buttonClass } from './ui';
import { t } from '../lang.js';

/**
 * What's new, once for each person after an update (core/src/whatsNew.ts). Only over Home, so it never covers something being done.
 * `ready` is false while something else is asked first. Someone new sees nothing; the note of the day is written down as seen.
 */
export default function WhatsNewDialog({ ready }) {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const { id, lines } = whatsNewNote();
  const seen = useCallback(() => axios.put('/api/whats-new', { last: id }, { quiet: true }).catch(() => {}), [id]);
  useEffect(() => {
    let live = true;
    (async () => {
      const { data } = await axios.get('/api/whats-new', { quiet: true });
      if (!live || data.last === id) return;
      if (data.last === null) { seen(); return; }
      const access = onDevice() ? await axios.get('/api/access', { quiet: true }).then((r) => r.data.state, () => null) : null;
      if (!live) return;
      setLocked(access !== null && access !== 'unlocked');
      setOpen(true);
    })().catch(() => {});
    return () => { live = false; };
  }, [id, seen]);
  const close = useCallback(() => { setOpen(false); seen(); }, [seen]);

  if (!open || !ready) return null;
  return (
    <Modal title={t("What's new")} onClose={close}>
      <div data-whats-new={id} className="space-y-4">
        <ul className="space-y-3">
          {lines.map((line) => (
            <li key={line.title} className="text-sm text-gray-700 dark:text-life-100">
              <strong className="block text-base text-gray-800 dark:text-life-50">{line.title}</strong>
              {line.more}
            </li>
          ))}
        </ul>
        {locked && lines.every((line) => line.unlock) && <p className="text-sm text-gray-700 dark:text-life-100">{t('On this phone, these are part of the unlock.')}</p>}
        <button type="button" onClick={close} className={`${buttonClass} min-h-[44px]`}>{t('Got it')}</button>
      </div>
    </Modal>
  );
}

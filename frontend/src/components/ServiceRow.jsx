import { useEffect, useId, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from './Icon';
import { t } from '../lang.js';

/**
 * One outside service in Settings, folded: its name with icon and its On/Off badge (owner, Dec 13, 2026: the page was
 * too long with a line of words under every name, so the line shows once the row is open). Tapping the row
 * opens it in place, and what is inside (the switch, the details, and what is sent and to whom) is exactly what the
 * service showed before it was folded: the switch and its "What it's sent" sit together inside the opened row, so
 * nothing can be turned on without the sentence in view. Closed on its own (even when On), and it opens by itself when
 * a link (#anchor), a search result or a chip names it: `anchors` are the addresses that mean this row.
 * `status` replaces the word On or Off (for example "On, at home"); `on` colors the badge.
 */
export default function ServiceRow({ icon, title, line, on, status, anchors = [], children, ...rest }) {
  const { hash } = useLocation();
  const wanted = hash.slice(1);
  const asked = Boolean(wanted) && anchors.includes(wanted);
  const [open, setOpen] = useState(asked);
  useEffect(() => { if (asked) setOpen(true); }, [asked]);
  const bodyId = useId();
  return (
    <div className="border-b border-life-100 py-0 last:border-b-0 dark:border-life-700" data-service-row {...rest}>
      <h3 className="font-medium text-gray-800 dark:text-life-50">
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}
          className="flex min-h-[52px] w-full items-center gap-3 py-1.5 text-left">
          {icon && <span className="flex-none" aria-hidden="true"><Icon of={icon} size={22} /></span>}
          <span className="min-w-0 flex-1">
            <span className="block">{title}</span>
            {line && open && <span className="mt-0.5 block text-sm font-normal text-gray-600 dark:text-life-100" data-service-line>{line}</span>}
          </span>
          {on !== undefined && <span className={`flex-none rounded px-1.5 text-[11px] font-normal ${on ? 'bg-life-100 text-life-700' : 'bg-gray-100 text-gray-600'}`}>{status || (on ? t('On') : t('Off'))}</span>}
          <span aria-hidden="true" className="flex-none text-gray-400">{open ? '▴' : '▾'}</span>
        </button>
      </h3>
      {open && <div id={bodyId} className="space-y-2 pb-4 [&_h3]:font-semibold">{children}</div>}
    </div>
  );
}

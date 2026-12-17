import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';

// "Hide AI" (owner, Dec 17, 2026): AI is optional, and a person can hide every sign of it. It is kept per person with the
// assistant's other settings (`show: 'hidden'`), so hiding sends nothing and keeps the setup. Everything that shows AI asks
// here, so each place respects it the same way. Only Settings > AI stays, so it can be turned back on.

/** Tells every part on screen that the assistant's settings changed, so it shows or hides at once. */
export const announceAi = (data) => { window.dispatchEvent(new CustomEvent('lifeis:assistant', { detail: data })); return data; };

/** Whether the person chose to hide AI. */
export const aiHidden = (status) => status?.show === 'hidden';

/**
 * The assistant's status for a part that only asks "is AI on?": when AI is hidden it reads as off and not set up, with
 * `hidden: true`, so that part shows no AI and no "turn it on" hint. The setup itself is untouched.
 */
export const visibleAi = (status) => (aiHidden(status) ? { ...status, enabled: false, available: false, hidden: true } : status);

/**
 * The assistant's status, kept current when Settings or the search window changes it. `status` is null until it loads.
 * `hidden` is true once loaded and hidden. `canShow` is true when AI may show: loaded and not hidden.
 * `hide(on)` turns Hide AI on or off; it saves only the place, never the setup.
 */
export function useAi() {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    let gone = false;
    axios.get('/api/assistant').then(({ data }) => { if (!gone) setStatus(data); }).catch(() => {});
    const heard = (e) => setStatus(e.detail);
    window.addEventListener('lifeis:assistant', heard);
    return () => { gone = true; window.removeEventListener('lifeis:assistant', heard); };
  }, []);
  const hide = useCallback(async (on) => {
    const { data } = await axios.put('/api/assistant', { show: on ? 'hidden' : 'home' });
    setStatus(announceAi(data));
    return data;
  }, []);
  return { status, hidden: aiHidden(status), canShow: Boolean(status) && !aiHidden(status), hide };
}

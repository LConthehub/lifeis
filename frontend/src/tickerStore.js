import { useSyncExternalStore } from 'react';
import axios from 'axios';

/**
 * The ticker's state for the signed-in person: whether it is available to them, on, and the tip dealt with, and its
 * lines. One copy, shared by the band under the top bar, the tip on the front page and the switch in Settings.
 * Everything is asked of this Life Is (or this phone) and nothing goes anywhere else.
 */
let state = { ready: false, available: false, on: false, tip_done: true, lines: [] };
const listeners = new Set();
const publish = (next) => {
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  listeners.forEach((l) => l());
};

export async function refreshTicker() {
  try { publish({ ready: true, ...(await axios.get('/api/ticker')).data }); } catch { publish({ ...state, ready: true, available: false, on: false, lines: [] }); }
}

/** Save a change ({ on } or { tip_done }) and take the answer. */
export async function saveTicker(change) {
  publish({ ready: true, ...(await axios.put('/api/ticker', change)).data });
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const useTicker = () => useSyncExternalStore(subscribe, () => state);

import { useSyncExternalStore } from 'react';
import { photoHandoff } from './photoHandoff';

// The one chat with the assistant, shared by the Ask box on Home and the chat panel on every other page.
// It lives in memory only: never saved to storage or the server. It is cleared when the person signs out,
// when Life Is signs out for being idle or is hidden, and by Start over.
let state = { turns: [], answer: null };
let epoch = 0;
const listeners = new Set();
const set = (next) => { state = { ...state, ...next }; for (const fn of listeners) fn(); };

export const chat = {
  get: () => state,
  /** Changes each time the chat is cleared, so an answer that arrives after that is thrown away. */
  epoch: () => epoch,
  addTurns: (more) => set({ turns: [...state.turns, ...more] }),
  setAnswer: (answer) => set({ answer }),
  /** "That's wrong": the answer stays on screen, marked, and its words are not sent with later questions. */
  markWrong: (turn) => set({ turns: state.turns.map((t, n) => (n === turn ? { ...t, wrong: true } : t)) }),
  changeSuggestion: (turn, index, next) => set({
    turns: state.turns.map((t, n) => (n !== turn ? t : { ...t, suggestions: t.suggestions.map((x, i) => (i === index ? { ...x, ...next } : x)) })),
  }),
};

// A photo waiting to be read goes with the chat: on sign-out, hide, Start over.
export function clearChat() { epoch += 1; photoHandoff.clear(); set({ turns: [], answer: null }); }

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useChat = () => useSyncExternalStore(subscribe, chat.get);

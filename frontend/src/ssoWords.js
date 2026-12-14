// Why a sign-in through the sign-in provider didn't finish, by the short code Life Is puts in the address (?sso=...).
// The same words as PROBLEMS in server/src/singleSignOn.ts: pages can't import from the server, so a server test
// checks the two lists match.
import { t } from './lang.js';

export const SSO_WORDS = {
  off: 'Single sign-on is off. Sign in with your password.',
  stale: 'That sign-in took too long or was started in another browser. Try again.',
  provider: "Your sign-in provider didn't let that sign-in finish. Try again, or sign in with your password.",
  unreachable: "Life Is couldn't reach your sign-in provider. Try again in a moment, or sign in with your password.",
  checks: "Life Is couldn't check the answer from your sign-in provider, so you weren't signed in. Ask the admin to check the single sign-on settings.",
  not_added: "There's no Life Is account for you yet. Ask the admin to add you, then sign in.",
  taken: 'That sign-in provider account is already linked to someone else here.',
  linked: 'Your sign-in provider account is linked. Next time, you can sign in with it.',
  ended: 'This sign-in has ended. Ask an adult in your household to turn it back on.',
};

// The last one taken, given once more to the very next ask: React may run a state's first value twice while developing.
let kept = null;

/** The code in this page's address, if any, and takes it out of the address so a reload doesn't show it again. */
export function takeSsoWord() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('sso');
  if (!code) { const again = kept; kept = null; return again; }
  params.delete('sso');
  const rest = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
  // SSO_WORDS stays English (a server test compares it to the server's list); it is translated here, where it is shown.
  kept = { code, words: t(SSO_WORDS[code] ?? SSO_WORDS.provider), ok: code === 'linked' };
  return kept;
}

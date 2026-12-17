import { useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, errorMessage } from '../components/ui';
import { passkeyCancelled, passkeysUsable, secondStepWithPasskey, signInWithPasskey } from '../components/passkeys';
import { linkedServer } from '../where';
import LeaveServer from '../components/LeaveServer';
import { signInBlocked } from '../screenGuard';
import Art, { Stripe } from '../components/Art';
import { startSingleSignOn } from '../components/SingleSignOn';
import { takeSsoWord } from '../ssoWords';
import { rich } from '../components/Rich';
import { LANGUAGES, language, setLanguage, t } from '../lang.js';

const tall = 'min-h-[44px]';
const input = `${inputClass} ${tall}`;
const solid = `${buttonClass} ${tall}`;
const link = `${tall} rounded-lg px-2 text-sm text-life-700 underline dark:text-life-100`;

export default function Login({ setupRequired, local = true, offline, demo = null, sso = null, signedOutNotice = '', waiting = false, onDone }) {
  const [form, setForm] = useState({ username: '', password: '' });
  // Why a sign-in through the provider didn't finish, when it came back here with ?sso=<code>.
  const [error, setError] = useState(() => takeSsoWord()?.words ?? '');
  const [busy, setBusy] = useState(false);
  // After the right password, when two-step is on: { pending, passkey } until the code is typed.
  const [second, setSecond] = useState(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  // Something an admin did that the person should read before going on (their two-step was turned off).
  const [notice, setNotice] = useState('');

  const finished = (data) => {
    if (data?.notice) { setSecond(null); setNotice(data.notice); return; }
    onDone();
  };
  const back = (message = '') => { setSecond(null); setCode(''); setRecovery(false); setForm((f) => ({ ...f, password: '' })); setError(message); };

  const submit = async (e) => {
    e.preventDefault();
    if (signInBlocked()) { setError(t('Signing you out first. Try again in a moment.')); return; }
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post(setupRequired ? '/api/auth/setup' : '/api/auth/login', form);
      if (data?.second_step) { setSecond({ pending: data.pending, passkey: Boolean(data.passkey) }); setCode(''); setRecovery(false); } else finished(data);
    } catch (err) {
      setError(errorMessage(err, t("Couldn't sign in")));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async (e) => {
    e.preventDefault();
    if (signInBlocked()) { setError(t('Signing you out first. Try again in a moment.')); return; }
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post('/api/auth/second-step', { pending: second.pending, code });
      finished(data);
    } catch (err) {
      const said = errorMessage(err, t("That code didn't work"));
      // The sign-in ran out, or ended after too many wrong tries: back to the password.
      if (err?.response?.status === 400 || /Too many wrong tries|Too many failed/.test(said)) back(said); else { setError(said); setCode(''); }
    } finally {
      setBusy(false);
    }
  };

  const usePasskey = async (second_step) => {
    if (signInBlocked()) { setError(t('Signing you out first. Try again in a moment.')); return; }
    setBusy(true);
    setError('');
    try {
      finished(second_step ? await secondStepWithPasskey(second.pending) : await signInWithPasskey());
    } catch (err) {
      if (!passkeyCancelled(err)) {
        const said = errorMessage(err, t("The passkey didn't work"));
        if (second_step && err?.response?.status === 400) back(said); else setError(said);
      }
    } finally {
      setBusy(false);
    }
  };

  // Single sign-on: the browser goes to the household's sign-in provider and comes back signed in.
  const useProvider = async () => {
    if (signInBlocked()) { setError(t('Signing you out first. Try again in a moment.')); return; }
    setBusy(true); setError('');
    try { await startSingleSignOn(); } catch (err) { setError(errorMessage(err, t("Couldn't reach your sign-in provider"))); setBusy(false); }
  };

  // A demo's sign-in is the same for everyone, so it's one tap.
  const enterDemo = async () => {
    if (signInBlocked()) { setError(t('Signing you out first. Try again in a moment.')); return; }
    setBusy(true); setError('');
    try { await axios.post('/api/auth/login', demo); onDone(); } catch (err) { setError(errorMessage(err, t("The demo couldn't be opened"))); } finally { setBusy(false); }
  };
  const wrapper = 'w-full max-w-sm space-y-4 overflow-hidden rounded-3xl bg-card/90 p-6 shadow-xl shadow-life-800/15 ring-1 ring-life-200 backdrop-blur dark:bg-life-900/90 dark:ring-life-700';
  const heading = (words) => (
    <div>
      <Stripe className="-mx-6 -mt-6 mb-3" />
      <Art slot="signin" className="mx-auto mb-2 h-12 w-[7.5rem]" />
      <div className="flex items-center gap-3">
        <img src="/mark-tan-192.png" alt="" className="h-12 w-12 dark:hidden" /><img src="/mark-192.png" alt="" className="hidden h-12 w-12 dark:block" />
        <div>
          <h1 className="text-2xl font-bold text-life-800 dark:text-life-50">Life Is</h1>
          <p className="text-xs text-gray-500 dark:text-life-200">{words}</p>
        </div>
      </div>
    </div>
  );

  if (notice) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className={wrapper}>
          {heading(t('You are signed in.'))}
          <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-gray-800" role="status">{notice}</p>
          <button type="button" className={`${solid} w-full`} onClick={() => { axios.post('/api/security/notice/dismiss').catch(() => {}).finally(onDone); }}>{t('Continue')}</button>
        </div>
      </main>
    );
  }

  if (second) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <form onSubmit={sendCode} className={wrapper} data-second-step>
          {heading(recovery ? t('Use a recovery code') : t('One more step'))}
          {recovery ? (
            <>
              <p className="text-sm text-gray-700 dark:text-life-100">{t('Type one of the recovery codes you saved. Each one works once.')}</p>
              <Field label={t('Recovery code')}><input key="recovery" autoFocus required autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={14} value={code} onChange={(e) => setCode(e.target.value)} className={`${input} text-center font-mono text-lg tracking-widest`} /></Field>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-700 dark:text-life-100">{t('Open your authenticator app and type the 6-digit code it shows for Life Is.')}</p>
              <Field label={t('6-digit code')}><input key="code" autoFocus required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={`${input} text-center text-2xl tracking-[0.4em]`} /></Field>
            </>
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={busy || waiting} className={`${solid} w-full`}>{t('Sign in')}</button>
          <div className="flex flex-col items-start gap-1">
            <button type="button" className={link} onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }}>{recovery ? t('Use a code from my app instead') : t('Use a recovery code instead')}</button>
            {second.passkey && passkeysUsable() && <button type="button" disabled={busy || waiting} className={link} onClick={() => usePasskey(true)}>{t('Use a passkey instead')}</button>}
            <button type="button" className={link} onClick={() => back()}>{t('Back')}</button>
          </div>
        </form>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className={wrapper}>
        {heading(setupRequired ? t('Make your account. It stays on this computer.') : t('Sign in to your home.'))}
        <div role="group" aria-label={t('Language')} className="flex gap-2" data-language-choice>
          {LANGUAGES.slice(0, 2).map(([code, name]) => (
            <button key={code} type="button" lang={code} aria-pressed={language === code} onClick={() => { if (language !== code) setLanguage(code); else { try { window.localStorage.setItem('lifeis.language', code); } catch { /* blocked */ } } }} className={`min-h-[44px] flex-1 rounded-full px-4 text-sm font-medium ${language === code ? 'bg-life-600 text-white dark:ring-1 dark:ring-life-400' : 'border border-life-300 text-life-700 hover:bg-life-50 dark:border-life-600 dark:text-life-100 dark:hover:bg-life-800'}`}>{name}</button>
          ))}
        </div>
        {waiting && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-gray-800" role="status" data-signing-out>{t('One moment. Life Is is finishing the sign-out before anyone signs in.')}</p>}
        {signedOutNotice && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-gray-800" role="status" data-signed-out>{signedOutNotice}</p>}
        {setupRequired && !local && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('Nobody has signed up yet. The first account can only be made from your home network.')}</p>}
        {demo && !setupRequired && (
          <div className="space-y-2 rounded-xl bg-life-50 p-3 dark:bg-life-800" data-demo>
            <p className="text-sm text-gray-700 dark:text-life-100">{t('This is a demo: a made-up household you can look around and change. Everything is reset each night.')}</p>
            <button type="button" onClick={enterDemo} disabled={busy || waiting} className={`${solid} w-full`}>{t('Try the demo')}</button>
            <p className="text-center text-xs text-gray-500 dark:text-life-300">{rich(t('or sign in below as {name}'), { name: <span className="font-mono">{demo.username}</span> })}</p>
          </div>
        )}
        {offline && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t("Life Is isn't answering. Is it running?")}</p>}
        <Field label={t('Username')}><input autoFocus={!demo} autoComplete="username" required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={input} /></Field>
        <Field label={t('Password')}><input type="password" autoComplete={setupRequired ? 'new-password' : 'current-password'} required minLength={setupRequired ? 12 : undefined} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={input} /></Field>
        {setupRequired && <p className="text-xs text-gray-500 dark:text-life-200">{t('At least 12 characters. Write it down somewhere safe: nobody can reset it for you.')}</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy || waiting} className={`${solid} w-full`}>{setupRequired ? t('Make my account') : t('Sign in')}</button>
        {!setupRequired && !demo && passkeysUsable() && (
          <button type="button" disabled={busy || waiting} onClick={() => usePasskey(false)} className={`${tall} w-full rounded-full border border-life-300 px-4 py-2 text-sm font-medium text-life-700 hover:bg-life-50 disabled:opacity-50 dark:border-life-600 dark:text-life-100 dark:hover:bg-life-800`}>{t('Sign in with a passkey')}</button>
        )}
        {sso && !setupRequired && !demo && !linkedServer() && (
          <button type="button" disabled={busy || waiting} onClick={useProvider} className={`${tall} w-full rounded-full border border-life-300 px-4 py-2 text-sm font-medium text-life-700 hover:bg-life-50 disabled:opacity-50 dark:border-life-600 dark:text-life-100 dark:hover:bg-life-800`} data-sso-button>{t('Sign in with {provider}', { provider: sso.label })}</button>
        )}
        {linkedServer() && <p className="text-center text-xs text-gray-500 dark:text-life-200">{rich(t('At {server}. {leave}'), { server: <span className="break-all">{linkedServer()}</span>, leave: <LeaveServer className="underline">{t('Use a different one')}</LeaveServer> })}</p>}
      </form>
    </main>
  );
}

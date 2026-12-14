import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CopyLine } from './Copy';
import { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, HowThisWorks } from './ui';
import { takeSsoWord } from '../ssoWords';
import { t, said as sayIt } from '../lang.js';

// Single sign-on, in Settings > Account & sign-in. Everyone sees whether their account is linked to the household's
// sign-in provider (Authentik, Authelia, Pocket ID and the like), and can link or unlink it. The admin also sets it up
// and turns it on or off. Only on a Life Is the person hosts: the server answers available: false anywhere else.
const tall = 'min-h-[44px]';
const input = `${inputClass} ${tall}`;
const solid = `${buttonClass} ${tall}`;
const quiet = `${quietButtonClass} ${tall}`;

/** Sends this browser to the provider. When it comes back, the server sends it to `/` or here, with ?sso=<code>. */
export async function startSingleSignOn(link = false) {
  const { data } = await axios.post('/api/auth/sso/begin', link ? { link: true } : {});
  window.location.assign(data.url);
}

export default function SingleSignOn({ user }) {
  const [info, setInfo] = useState(null);
  const [message, setMessage] = useState(() => {
    const said = takeSsoWord();
    return said ? (said.ok ? { ok: said.words } : { error: said.words }) : null;
  });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => axios.get('/api/auth/sso').then(({ data }) => setInfo(data)).catch(() => setInfo({ available: false })), []);
  useEffect(() => { load(); }, [load]);

  if (!info || !info.available) return null;
  if (!info.on && !user.is_admin) return null;
  const label = !info.label || info.label === 'your sign-in provider' ? t('your sign-in provider') : info.label;

  const link = async () => {
    setBusy(true); setMessage(null);
    try { await startSingleSignOn(true); } catch (err) { setMessage({ error: errorMessage(err, t("Couldn't start linking")) }); setBusy(false); }
  };
  const unlink = async () => {
    setBusy(true); setMessage(null);
    try { await axios.delete('/api/auth/sso/link'); setMessage({ ok: t('Unlinked. Sign in with your password from now on.') }); await load(); } catch (err) { setMessage({ error: errorMessage(err, t("Couldn't unlink")) }); } finally { setBusy(false); }
  };

  return (
    <section className={`${cardClass} space-y-4`} data-single-sign-on>
      <div>
        <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Single sign-on')}</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t("Sign in with your household's sign-in provider, like Authentik, Authelia or Pocket ID.")}</p>
      </div>
      {message && <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-red-600' : 'text-gray-700 dark:text-life-100'}`}>{message.error ?? message.ok}</p>}
      {info.on && (
        <div className="space-y-2" data-sso-link>
          {info.linked ? (
            info.has_password ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50">{t('Your account is linked to {label}.', { label })}</p>
                <button type="button" disabled={busy} onClick={unlink} className={quiet}>{t('Unlink')}</button>
              </div>
            ) : <p className="text-sm text-gray-800 dark:text-life-50">{t('Your account was made through {label}, so it stays linked.', { label })}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50">{t('Link your account to sign in with {label}. Your password keeps working.', { label })}</p>
              <button type="button" disabled={busy} onClick={link} className={solid}>{t('Link')}</button>
            </div>
          )}
        </div>
      )}
      {user.is_admin && info.settings && <ProviderSettings info={info} reload={load} />}
    </section>
  );
}

/** The admin's part: where the provider is, this Life Is's client there, and who gets in the first time. */
function ProviderSettings({ info, reload }) {
  const s = info.settings;
  const [form, setForm] = useState({ issuer: s.issuer, client_id: s.client_id, client_secret: '', address: s.address, newcomers: s.newcomers, label: s.label === 'your sign-in provider' ? '' : s.label, trust_usernames: s.trust_usernames === true });
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const callback = form.address ? `${form.address.replace(/\/+$/, '')}/api/auth/sso/callback` : s.callback;

  const save = async (on) => {
    setBusy(true); setMessage(null);
    try {
      const body = { ...form, on };
      if (!body.client_secret) delete body.client_secret;
      await axios.put('/api/auth/sso', body);
      setForm((f) => ({ ...f, client_secret: '' }));
      setMessage({ ok: on ? t('Saved. Single sign-on is on.') : info.on ? t('Saved. Single sign-on is off.') : t('Saved.') });
      await reload();
    } catch (err) {
      setMessage({ error: errorMessage(err, t("Couldn't save single sign-on")) });
    } finally { setBusy(false); }
  };
  const submit = (e) => { e.preventDefault(); save(true); };

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-life-100 pt-4 dark:border-life-700" data-sso-settings>
      <h3 className="font-semibold text-life-800 dark:text-life-50">{t('Your sign-in provider')}</h3>
      <p className="text-sm text-gray-800 dark:text-life-50" data-sso-state>{info.on ? t('On. Only you, the admin, can change this.') : t('Off. Only you, the admin, can change this.')}</p>
      <Field label={t("Provider's address")}><input required type="url" inputMode="url" autoComplete="off" spellCheck={false} value={form.issuer} onChange={set('issuer')} placeholder="https://auth.example.com" className={input} /></Field>
      <Field label={t('Client ID')}><input required autoComplete="off" spellCheck={false} value={form.client_id} onChange={set('client_id')} className={input} /></Field>
      <Field label={t('Client secret')}><input type="password" autoComplete="new-password" value={form.client_secret} onChange={set('client_secret')} placeholder={s.has_secret ? t('Kept. Type a new one to change it.') : ''} className={input} /></Field>
      <Field label={t("This Life Is's address")}><input required type="url" inputMode="url" autoComplete="off" spellCheck={false} value={form.address} onChange={set('address')} placeholder="https://lifeis.example.com" className={input} /></Field>
      {callback && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Redirect address to give your provider')}</p>
          <CopyLine text={callback} what={t('the redirect address')} />
        </div>
      )}
      <fieldset className="space-y-2 text-sm text-gray-800 dark:text-life-50">
        <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('The first time someone signs in')}</legend>
        <label className={`flex cursor-pointer items-start gap-2 ${tall}`}>
          <input type="radio" name="sso-newcomers" checked={form.newcomers === 'added'} onChange={() => setForm({ ...form, newcomers: 'added' })} className="mt-1 h-5 w-5 accent-life-600" />
          <span>{t('Only people you added')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('Anyone else is turned away.')}</span></span>
        </label>
        <label className={`flex cursor-pointer items-start gap-2 ${tall}`}>
          <input type="radio" name="sso-newcomers" checked={form.newcomers === 'make'} onChange={() => setForm({ ...form, newcomers: 'make' })} className="mt-1 h-5 w-5 accent-life-600" />
          <span>{t('Anyone your provider lets in')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('Life Is makes them an account. They are never an admin.')}</span></span>
        </label>
      </fieldset>
      <label className={`flex cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50 ${tall}`}>
        <input type="checkbox" checked={form.trust_usernames} onChange={(e) => setForm({ ...form, trust_usernames: e.target.checked })} className="mt-1 h-5 w-5 accent-life-600" data-sso-trust-usernames />
        <span>{t('My provider controls usernames')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('Check this only if nobody can pick or change the username they sign in with there. Then someone you added is matched by that username the first time. Left unchecked, each person links their account from Settings.')}</span></span>
      </label>
      <Field label={t('Button words (optional)')}><input maxLength={30} value={form.label} onChange={set('label')} placeholder="Pocket ID" className={input} /></Field>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('The sign-in page shows "Sign in with {name}".', { name: form.label.trim() || t('your sign-in provider') })}</p>
      <p className="rounded-lg bg-life-50 p-3 text-sm text-gray-800 dark:bg-life-900 dark:text-life-50" data-sso-sends>{sayIt(info.sends)}</p>
      <HowThisWorks>
        <p>{t('In your provider, make an OpenID Connect client (some call it an application) for Life Is. Give it the redirect address above, then copy its client ID and secret here.')}</p>
        <p>{t('Each person links their account from this page while signed in. If you check "My provider controls usernames", someone you added is also matched the first time by their username there. After that, their provider account opens their Life Is account, even if the username changes.')}</p>
        <p>{t('An admin, or an account with two-step sign-in or a passkey, is never matched by username. Link it from this page instead, while signed in.')}</p>
        <p>{t('Passwords keep working. People who were turned away can be added under People in this Life Is.')}</p>
      </HowThisWorks>
      {message && <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-red-600' : 'text-gray-700 dark:text-life-100'}`}>{message.error ?? message.ok}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={solid}>{busy ? t('Checking…') : info.on ? t('Save') : t('Turn on')}</button>
        {info.on
          ? <button type="button" disabled={busy} onClick={() => save(false)} className={quiet}>{t('Turn off')}</button>
          : <button type="button" disabled={busy} onClick={() => save(false)} className={quiet}>{t('Save without turning on')}</button>}
      </div>
    </form>
  );
}

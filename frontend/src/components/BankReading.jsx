import { useEffect, useState } from 'react';
import axios from 'axios';
import { OnOffBox, ForgetIt } from './OnOff';
import Icon from './Icon';
import ServiceRow from './ServiceRow';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { onDevice } from '../where';
import { money } from './Budget';
import LookOverRow, { dayName } from './LookOverRow';
import { dateLocale, plural, t, said as sayIt } from '../lang.js';
import { rich } from './Rich';

// Reading bank accounts through SimpleFIN is offered only on a Life Is the person hosts themselves: in a browser,
// or in the phone app signed in to it. Never in the phone app keeping everything on the phone. The private
// address SimpleFIN gives is kept locked on the computer that runs Life Is, and a phone keeping its own data has
// no such place; the CSV statement import (under Spending) works there instead.
const touch = 'min-h-[44px]';
const dollars = (cents, currency) => (cents == null ? '' : `${(cents / 100).toLocaleString(dateLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`);
const stamped = (at) => (at ? new Date(at).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');
const ago = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Settings > Connections: bring spending in from bank accounts, read only. What is sent is said before it is turned on. */
export function BankReadingService() {
  const [s, setS] = useState(null);
  const [categories, setCategories] = useState([]);
  const [token, setToken] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: '', bad: false });
  const [result, setResult] = useState(null);
  const [review, setReview] = useState(null); // what a reading found, to look over: nothing is spending until it is confirmed
  const [picks, setPicks] = useState({});
  const [currency, setCurrency] = useState('$');
  const away = onDevice();

  useEffect(() => {
    if (away) return;
    axios.get('/api/money/simplefin').then(({ data }) => { setS(data); setFrom(ago(data.default_days)); }).catch(() => {});
    axios.get('/api/money').then(({ data }) => { setCategories(data.categories ?? []); if (data.currency) setCurrency(data.currency); }).catch(() => {});
  }, [away]);

  if (away) {
    return (
      <div className="py-3" data-bank>
        <h3 className="font-medium text-gray-800 dark:text-life-50"><Icon of="bank" /> {t('Read your bank accounts (SimpleFIN)')}</h3>
        <p className="mt-1 text-sm text-gray-600 dark:text-life-100" data-bank-why>
          {t('This is not offered in the app while it keeps everything on this phone. The private address that SimpleFIN gives you is kept locked on the computer that runs Life Is, and a phone keeping its own data has no such place to hold it.')}
          {' '}{t('To use it, run Life Is on a computer of your own and sign in to it from this app. Meanwhile, you can still bring in the statement file your bank offers, under Spending.')}
        </p>
      </div>
    );
  }
  if (!s) return null;

  const run = async (work, { done, keepResult = false } = {}) => {
    setBusy(true); setMessage({ text: '', bad: false });
    if (!keepResult) { setResult(null); setReview(null); }
    try { const out = await work(); if (done) setMessage({ text: done, bad: false }); return out; } catch (err) { setMessage({ text: errorMessage(err, t("Couldn't do that")), bad: true }); return null; } finally { setBusy(false); }
  };
  const turn = (on) => run(async () => { const { data } = await axios.put('/api/money/simplefin', { on }); setS(data); });
  const connect = (e) => {
    e.preventDefault();
    return run(async () => {
      const { data } = await axios.post('/api/money/simplefin/connect', { token });
      setToken(''); setS(data);
      setMessage({ text: data.problem ? t("Connected. The list of accounts couldn't be read just now: {problem}", { problem: data.problem }) : t('Connected. Choose the accounts to bring in.'), bad: Boolean(data.problem) });
    });
  };
  const change = (id, patch) => setS({ ...s, accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
  const save = () => run(async () => {
    const { data } = await axios.put('/api/money/simplefin/accounts', { accounts: s.accounts.map((a) => ({ id: a.id, chosen: a.chosen, category_id: a.category_id })) });
    setS(data);
  }, { done: t('Saved.') });
  const refresh = () => run(async () => {
    const { data } = await axios.post('/api/money/simplefin/refresh');
    setS(data);
    setMessage({ text: data.errors?.length ? data.errors.join(' ') : t('The list of accounts is up to date.'), bad: Boolean(data.errors?.length) });
  });
  const readNow = () => run(async () => {
    await axios.put('/api/money/simplefin/accounts', { accounts: s.accounts.map((a) => ({ id: a.id, chosen: a.chosen, category_id: a.category_id })) });
    const { data } = await axios.post('/api/money/simplefin/read', { from_day: from, minutes_behind_utc: new Date().getTimezoneOffset() });
    setS(data.state);
    const start = {};
    data.rows.forEach((r) => { start[`${r.account}|${r.txn}`] = { keep: !r.already && !r.moves, category: r.category_id ? String(r.category_id) : '' }; });
    setPicks(start); setReview(data); setResult(null);
  }, { keepResult: true });
  const set = (r, change) => setPicks({ ...picks, [`${r.account}|${r.txn}`]: { ...picks[`${r.account}|${r.txn}`], ...change } });
  const chosenRows = review ? review.rows.filter((r) => !r.already && picks[`${r.account}|${r.txn}`]?.keep) : [];
  // Every line the reading showed goes back, with its own choice, so Life Is looks it over the same way it did the first time.
  const bringIn = () => run(async () => {
    const lines = review.rows.map((r) => {
      const p = picks[`${r.account}|${r.txn}`] ?? {};
      return { account: r.account, txn: r.txn, day: r.day, label: r.label, cents: r.cents, keep: Boolean(p.keep) && !r.already, category_id: p.category ? Number(p.category) : null };
    });
    const { data } = await axios.post('/api/money/simplefin/bring-in', { lines });
    setResult({ ...data, from_day: review.from_day, left_out_here: review.left_out, money_in: review.money_in, pending: review.pending, other: review.other, errors: review.errors });
    setReview(null);
  }, { keepResult: true });
  const leaveThemOut = () => { setReview(null); setMessage({ text: t('Nothing was added. The lines were left out.'), bad: false }); };
  const disconnect = () => {
    if (!window.confirm(t('Disconnect SimpleFIN? The locked access address and your choice of accounts are forgotten. Spending already brought in stays.'))) return;
    run(async () => { const { data } = await axios.delete('/api/money/simplefin'); setS(data); }, { done: t('Disconnected.') });
  };

  const c = s.connection;
  const chosen = s.accounts.filter((a) => a.chosen).length;
  return (
    <ServiceRow icon="bank" title={t('Bank accounts (SimpleFIN)')} line={t("Brings in what you spent from your bank, read only, so you don't type it.")} on={Boolean(s.on && c)} anchors={['bank']} data-bank>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t("Bring what you spent into Life Is straight from your bank accounts, so you don't type it or download a file. It is read only. It goes through {site}, a service you sign up for yourself at {bridge}; see those pages for what it costs and which banks it reaches."), { site: <a href={s.service.site} target="_blank" rel="noreferrer" className="underline">SimpleFIN</a>, bridge: <a href={s.service.bridge} target="_blank" rel="noreferrer" className="underline">{t('the SimpleFIN Bridge')}</a> })}
        {' '}<span className="font-medium">{t("What it's sent:")}</span> <span data-bank-sends>{sayIt(s.service.sends)}</span>
      </p>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('The private access address SimpleFIN gives is kept locked on this computer. It is never shown again, to you or to this page, and it is not in your downloads.')}</p>
      {!s.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p> : <>
      <OnOffBox name="bank-on" label={t('Turn on bank reading')} checked={s.on} disabled={busy} onChange={turn} />
      {!s.on && c && <p className="text-sm text-gray-700 dark:text-life-100" data-bank-kept>{t('Your connection to {host} is kept for later, and nothing is read.', { host: c.host })} <ForgetIt onForget={disconnect} /></p>}
      {!s.on ? null : (
        <div className="mt-3 space-y-3">
          {!c ? (
            <form onSubmit={connect} className="space-y-2" data-bank-connect>
              <Field label={t('SimpleFIN setup token')}>
                <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className={`${inputClass} ${touch}`} />
              </Field>
              <p className="text-xs text-gray-500 dark:text-life-300">{t('Make a setup token in your SimpleFIN Bridge account and paste it here. A token works once: Life Is uses it to claim the access address, and then forgets it.')}</p>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy || !token.trim()} className={`${buttonClass} ${touch}`}>{t('Connect')}</button>
              </div>
            </form>
          ) : (
            <>
              <p className="text-sm text-gray-700 dark:text-life-100" data-bank-connected>
                {rich(t('Connected to {host} on {when}.', { when: stamped(c.connected_at) }), { host: <span className="font-medium">{c.host}</span> })}{c.last_read_at ? ` ${t('Last read {when}.', { when: stamped(c.last_read_at) })}` : ` ${t('Not read yet.')}`}
              </p>
              {s.accounts.length === 0 ? <p className="text-sm text-gray-600 dark:text-life-100">{t('No accounts are listed yet. Look for them below.')}</p> : (
                <ul className="divide-y divide-life-100 dark:divide-life-700" data-bank-accounts>
                  {s.accounts.map((a) => (
                    <li key={a.id} className="space-y-2 py-2">
                      <label className={`flex items-start gap-3 ${touch}`}>
                        <input type="checkbox" checked={a.chosen} onChange={(e) => change(a.id, { chosen: e.target.checked })} className="mt-1 h-5 w-5 accent-life-600" />
                        <span className="text-sm">
                          <span className="font-medium text-gray-800 dark:text-life-50">{a.name}</span>
                          <span className="block text-xs text-gray-500 dark:text-life-300">{[a.org, dollars(a.balance_cents, a.currency) && t('balance {amount}', { amount: dollars(a.balance_cents, a.currency) })].filter(Boolean).join(' · ')}</span>
                        </span>
                      </label>
                      {a.chosen && (
                        <Field label={t('Put its spending in the category')}>
                          <select value={a.category_id ?? ''} onChange={(e) => change(a.id, { category_id: e.target.value ? Number(e.target.value) : null })} className={`${inputClass} ${touch}`}>
                            <option value="">{t('None. I will sort it later.')}</option>
                            {categories.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                          </select>
                        </Field>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || s.accounts.length === 0} onClick={save} className={`${quietButtonClass} ${touch}`}>{t('Save my choices')}</button>
                <button type="button" disabled={busy} onClick={refresh} className={`${quietButtonClass} ${touch}`}>{t('Look for accounts again')}</button>
              </div>
              <div className="space-y-2 rounded-xl bg-life-50 p-3 dark:bg-life-700/40" data-bank-read>
                <Field label={t('Read from this day (up to {days} days back)', { days: s.max_days })}>
                  <input type="date" value={from} min={ago(s.max_days)} max={ago(0)} onChange={(e) => setFrom(e.target.value)} className={`${inputClass} ${touch}`} />
                </Field>
                <button type="button" disabled={busy || chosen === 0 || !from} onClick={readNow} className={`${buttonClass} ${touch}`}>{t('Read now')}</button>
                <p className="text-xs text-gray-500 dark:text-life-300">{chosen === 0 ? `${t('Check at least one account first.')} ` : ''}{t('Nothing is read by itself: SimpleFIN limits how often an account may be read, so Life Is reads only when you press this. You look over what it found before anything is added. Money in, and what is still pending, is left out.')}</p>
              </div>
              <button type="button" disabled={busy} onClick={disconnect} className={`${quietButtonClass} ${touch}`}>{t('Disconnect')}</button>
            </>
          )}
        </div>
      )}
      </>}
      {message.text && <p role="status" className={`mt-2 text-sm ${message.bad ? 'text-red-600' : 'text-gray-700 dark:text-life-100'}`}>{message.text}</p>}
      {review && <ReviewReading review={review} picks={picks} set={set} categories={categories} currency={currency} count={chosenRows.length} busy={busy} onBring={bringIn} onLeave={leaveThemOut} />}
      {result && (
        <div className="mt-3 space-y-2 rounded-xl bg-life-50 p-3 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" data-bank-result>
          <p>
            {rich(t('Read from {day}: {added}, {already} already there, {left} left out.', { day: result.from_day, already: result.already, left: result.left_out + result.left_out_here }), { added: <span className="font-medium">{t('{n} added', { n: result.added })}</span> })}
            {result.left_out_here > 0 && ` (${[result.money_in && t('{n} money in', { n: result.money_in }), result.pending && t('{n} still pending', { n: result.pending }), result.other && t('{n} with no amount', { n: result.other })].filter(Boolean).join(', ')}.)`}
          </p>
          {result.months.length > 0 && <p>{t('Added to {months}. Find them under Spending.', { months: result.months.map((m) => `${m.month} (${m.added})`).join(', ') })}</p>}
          {result.errors.length > 0 && <SaysErrors errors={result.errors} />}
        </div>
      )}
    </ServiceRow>
  );
}

function SaysErrors({ errors }) {
  return (
    <div data-bank-errors>
      <p className="font-medium">{t('SimpleFIN says:')}</p>
      <ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
    </div>
  );
}

/** What a reading found, set out the way a statement is when it is looked over: check what to bring in, change a category, then confirm. */
function ReviewReading({ review, picks, set, categories, currency, count, busy, onBring, onLeave }) {
  const fresh = review.rows.filter((r) => !r.already);
  const already = review.rows.filter((r) => r.already);
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-life-200 p-3 dark:border-life-700" data-bank-review>
      <div className="rounded-lg bg-life-50 p-3 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" data-bank-summary>
        <p className="font-medium">{plural(fresh.length, 'Read from {day}: {n} new line of money out. Spent: {amount}.', 'Read from {day}: {n} new lines of money out. Spent: {amount}.', { day: dayName(review.from_day), amount: money(review.spent_cents, currency) })}</p>
        <p className="text-xs text-gray-600 dark:text-life-200">{t('Nothing has been added yet. Check the ones to bring in, change a category if you like, then add them.')}</p>
        {already.length > 0 && <p className="text-xs text-gray-600 dark:text-life-200">{t('{n} already in Life Is.', { n: already.length })}</p>}
        {review.left_out > 0 && <p className="text-xs text-gray-600 dark:text-life-200">{t('{n} left out: {list}.', { n: review.left_out, list: [review.money_in && t('{n} money in', { n: review.money_in }), review.pending && t('{n} still pending', { n: review.pending }), review.other && t('{n} with no amount', { n: review.other })].filter(Boolean).join(', ') })}</p>}
      </div>
      {review.errors.length > 0 && <SaysErrors errors={review.errors} />}
      <section>
        <h4 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Spent ({n})', { n: fresh.length })}</h4>
        {fresh.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('No new spending was found.')}</p>}
        <ul className="max-h-[40vh] divide-y divide-life-100 overflow-y-auto overscroll-contain dark:divide-life-700" data-bank-spent>
          {fresh.map((r) => {
            const p = picks[`${r.account}|${r.txn}`] ?? {};
            return <LookOverRow key={`${r.account}|${r.txn}`} marker="data-bank-row" label={r.label} cents={r.cents} day={r.day} hint={r.moves ? `${r.account_name} · ${t('Moves money between your accounts')}` : r.account_name} currency={currency} categories={categories}
              checked={Boolean(p.keep)} onCheck={(keep) => set(r, { keep })} category={p.category ?? ''} onCategory={(category) => set(r, { category })} />;
          })}
        </ul>
      </section>
      {already.length > 0 && (
        <section>
          <h4 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Already in Life Is ({n})', { n: already.length })}</h4>
          <ul className="max-h-[20vh] divide-y divide-life-100 overflow-y-auto text-sm text-gray-500 dark:divide-life-700 dark:text-life-300" data-bank-already>
            {already.map((r) => <li key={`${r.account}|${r.txn}`} className="flex justify-between gap-2 py-1.5"><span className="min-w-0 break-words">{dayName(r.day)} · {r.label}</span><span className="shrink-0 tabular-nums">{money(r.cents, currency)}</span></li>)}
          </ul>
        </section>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={onLeave} className={`${quietButtonClass} ${touch}`}>{t('Leave them all out')}</button>
        <button type="button" disabled={busy || count === 0} onClick={onBring} className={`${buttonClass} ${touch}`}>{busy ? t('Adding…') : t('Add {n}', { n: count })}</button>
      </div>
    </div>
  );
}

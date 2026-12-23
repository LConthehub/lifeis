import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { inputClass, buttonClass, cardClass, errorMessage } from './ui';
import { dateLocale, t } from '../lang.js';
import { readMoney as readTyped } from './moneyText';
import { rich } from './Rich';
import NoteText from './NoteText';

/**
 * Money as people write it ("45", "45.5", "1,200.00") to whole cents, or null when nothing was typed or the amount
 * can't be read for certain. A box that saves it shows `readMoney(typed).message` for the second case (moneyText.js).
 */
export function toCents(typed, options) {
  return readMoney(typed, options).cents;
}
/** moneyText.js's reader, with its refusals said through t() (the same words as MESSAGES there). */
export function readMoney(typed, options) {
  const read = readTyped(typed, options);
  const words = {
    minus: () => t('Type the amount without a minus sign.'),
    comma: () => t('Use a period for the cents, like 3.49.'),
    unreadable: () => t("That doesn't look like an amount. Type it like 12.50."),
    decimals: () => t('Use at most two digits after the period, like 12.50.'),
    large: () => t('That amount is too large.'),
  };
  return read.code ? { ...read, message: words[read.code]() } : read;
}
export const money = (cents, sign = '$') => `${cents < 0 ? '-' : ''}${sign}${(Math.abs(cents) / 100).toLocaleString(dateLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Saving up for a project: what has been put by in the goal made for it, a way to start one, or to use one already made.
 * Paying a cost can draw from it (see the pay form below).
 */
function Savings({ project, onChange }) {
  const { budget } = project;
  const sign = budget.currency;
  const [goals, setGoals] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { if (!budget.saved) axios.get('/api/money/goals').then(({ data }) => setGoals(data.filter((g) => g.project_id === null && !g.done))).catch(() => setGoals([])); }, [budget.saved, project.id]);
  const act = async (request) => {
    setError('');
    try { await request; const { data } = await axios.get(`/api/projects/${project.id}`); onChange(data); } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); }
  };
  const start = () => act(axios.post('/api/money/goals', { name: project.name, target_cents: Math.max(budget.expected, budget.planned, 100), project_id: project.id }));
  return (
    <div className="mb-2 text-sm" data-savings>
      {budget.saved ? (
        <p className="rounded-lg bg-life-50 px-3 py-2 text-gray-800 dark:bg-life-800 dark:text-life-50">
          {rich(t('Saved so far {saved} of {target}.', { target: money(budget.saved.target, sign) }), { saved: <span className="font-semibold tabular-nums" data-saved>{money(budget.saved.cents, sign)}</span> })}{' '}
          <Link to="/money/goals" className="underline">{t('Goals')}</Link>{' '}
          <button type="button" onClick={() => act(axios.put(`/api/projects/${project.id}/goal`, { goal_id: null }))} className="min-h-[44px] text-xs text-gray-500 underline">{t('Stop saving for it')}</button>
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={start} className="min-h-[44px] text-life-600 underline dark:text-life-200">{t('Save up for this')}</button>
          {goals && goals.length > 0 && (
            <select aria-label={t('Use a goal you already have')} value="" onChange={(e) => e.target.value && act(axios.put(`/api/projects/${project.id}/goal`, { goal_id: Number(e.target.value) }))} className={`${inputClass} !w-auto`}>
              <option value="">{t('or use a goal you have')}</option>
              {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-red-600" role="alert">{error}</p>}
    </div>
  );
}

/** What a project is planned to cost, line by line, and what each came to once paid. */
export default function Budget({ project, onChange }) {
  const { costs, budget } = project;
  const sign = budget.currency;
  const [label, setLabel] = useState('');
  const [planned, setPlanned] = useState('');
  const [paying, setPaying] = useState(null); // { id, amount, fromSavings }
  const [error, setError] = useState('');
  const act = async (request) => {
    setError('');
    try { onChange((await request).data); return true; } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); return false; }
  };
  const add = async (e) => {
    e.preventDefault();
    const typed = readMoney(planned);
    if (typed.message) { setError(typed.message); return; }
    if (await act(axios.post(`/api/projects/${project.id}/costs`, { label, planned_cents: typed.cents }))) { setLabel(''); setPlanned(''); }
  };
  const pay = async (e) => {
    e.preventDefault();
    const typed = readMoney(paying.amount);
    if (typed.message) { setError(typed.message); return; }
    if (await act(axios.post(`/api/projects/costs/${paying.id}/pay`, { actual_cents: typed.cents, from_savings: Boolean(paying.fromSavings) }))) setPaying(null);
  };

  return (
    <section className={cardClass} data-budget>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('What it costs')}</h2>
      {budget.over > 0 && <p role="status" data-over className="mb-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('Over its plan by {over}. It is planned at {planned} and is coming to {expected}.', { over: money(budget.over, sign), planned: money(budget.planned, sign), expected: money(budget.expected, sign) })}</p>}
      <Savings project={project} onChange={onChange} />
      {costs.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing yet. Add what you expect to spend, then mark each one paid as you go.')}</p>}
      <ul className="divide-y divide-life-100 dark:divide-life-800">
        {costs.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className={`min-w-0 flex-1 ${c.paid_on ? 'text-gray-500 dark:text-life-300' : 'text-gray-800 dark:text-life-50'}`}>
              {c.label}
              {c.note && <span className="block text-xs text-gray-500 dark:text-life-300"><NoteText of={c.note} /></span>}
            </span>
            {paying?.id === c.id ? (
              <form onSubmit={pay} className="flex flex-wrap items-center gap-1.5">
                <input autoFocus inputMode="decimal" aria-label={t('What {label} came to', { label: c.label })} value={paying.amount} onChange={(e) => setPaying({ ...paying, amount: e.target.value })} className={`${inputClass} !w-24`} />
                {budget.saved?.cents > 0 && (
                  <label className="flex min-h-[44px] items-center gap-1.5 text-xs text-gray-600 dark:text-life-200">
                    <input type="checkbox" checked={Boolean(paying.fromSavings)} onChange={(e) => setPaying({ ...paying, fromSavings: e.target.checked })} className="h-5 w-5 accent-life-600" />
                    {t('Take it from the savings ({amount})', { amount: money(budget.saved.cents, sign) })}
                  </label>
                )}
                <button type="submit" className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Paid')}</button>
                <button type="button" onClick={() => setPaying(null)} className="text-gray-500 hover:underline">{t('Cancel')}</button>
              </form>
            ) : c.paid_on ? (
              <>
                <span className="tabular-nums text-gray-800 dark:text-life-50">{money(c.actual_cents, sign)} <span className="text-xs text-gray-500 dark:text-life-300">{c.planned_cents !== null && c.planned_cents !== c.actual_cents ? (c.drawn_cents > 0 ? t('paid, planned {planned}, {drawn} from the savings', { planned: money(c.planned_cents, sign), drawn: money(c.drawn_cents, sign) }) : t('paid, planned {planned}', { planned: money(c.planned_cents, sign) })) : (c.drawn_cents > 0 ? t('paid, {drawn} from the savings', { drawn: money(c.drawn_cents, sign) }) : t('paid'))}</span></span>
                <button type="button" onClick={() => act(axios.post(`/api/projects/costs/${c.id}/unpay`))} className="inline-flex min-h-11 items-center text-xs text-gray-500 hover:underline">{t('Mark not paid')}</button>
              </>
            ) : (
              <>
                <span className="tabular-nums text-gray-600 dark:text-life-100">{c.planned_cents === null ? t('no amount yet') : money(c.planned_cents, sign)}</span>
                <button type="button" onClick={() => setPaying({ id: c.id, amount: c.planned_cents === null ? '' : (c.planned_cents / 100).toFixed(2), fromSavings: budget.saved?.cents > 0 })} className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Mark paid')}</button>
                <button type="button" aria-label={t('Remove {label}', { label: c.label })} onClick={() => act(axios.delete(`/api/projects/costs/${c.id}`))} className="text-gray-400 hover:text-red-600">✕</button>
              </>
            )}
          </li>
        ))}
      </ul>
      {costs.length > 0 && (
        <dl className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-life-50 px-3 py-2 text-center text-sm dark:bg-life-800" data-budget-totals>
          <div><dt className="text-xs text-gray-500 dark:text-life-300">{t('Planned')}</dt><dd className="font-medium tabular-nums text-gray-800 dark:text-life-50">{money(budget.planned, sign)}</dd></div>
          <div><dt className="text-xs text-gray-500 dark:text-life-300">{t('Spent so far')}</dt><dd className="font-medium tabular-nums text-gray-800 dark:text-life-50">{money(budget.spent, sign)}</dd></div>
          <div><dt className="text-xs text-gray-500 dark:text-life-300">{budget.left < 0 ? t('Over by') : t('Left')}</dt><dd className={`font-medium tabular-nums ${budget.left < 0 ? 'text-red-600' : 'text-gray-800 dark:text-life-50'}`}>{money(Math.abs(budget.left), sign)}</dd></div>
        </dl>
      )}
      <form onSubmit={add} className="mt-3 flex flex-wrap items-end gap-2">
        <input required aria-label={t('What the money is for')} placeholder={t('What for')} value={label} onChange={(e) => setLabel(e.target.value)} className={`${inputClass} min-w-0 flex-1`} />
        <input inputMode="decimal" aria-label={t('Planned cost')} placeholder={t('Planned')} value={planned} onChange={(e) => setPlanned(e.target.value)} className={`${inputClass} !w-28`} />
        <button type="submit" className={buttonClass}>{t('Add')}</button>
      </form>
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}

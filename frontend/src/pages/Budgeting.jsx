import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Icon from '../components/Icon';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from '../components/ui';
import { money, readMoney } from '../components/Budget';
import { GoalProgress, GoalQuestion, SafeToSpend } from '../components/Goals';
import PotsSection from '../components/Pots';
import { dateLocale, t, tIn } from '../lang.js';
import { rich } from '../components/Rich';
import AskReminder, { askReminder } from '../components/AskReminder';

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const now = new Date(); return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; };
const dayText = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
/** Dollars without cents, for the year's table. */
const whole = (cents, sign = '$') => `${cents < 0 ? '-' : ''}${sign}${Math.round(Math.abs(cents) / 100).toLocaleString(dateLocale())}`;
const monthShort = (month) => new Date(`${month}-01T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short' });
const monthLong = (month) => new Date(`${month}-01T12:00:00`).toLocaleDateString(dateLocale(), { month: 'long' });
const decimal = (cents) => (Math.abs(cents) / 100).toFixed(2);

export const EVERY = [['weekly', t('Every week')], ['biweekly', t('Every two weeks')], ['twice_monthly', t('Twice a month')], ['monthly', t('Every month')], ['yearly', t('Every year')], ['once', t('One time, on a date')]];
const everyText = (every) => (EVERY.find(([k]) => k === every) || [null, every])[1];
const UNITS = [['week', t('weeks')], ['month', t('months')], ['year', t('years')]];
const BILL_EVERY_ONE = { week: t('every week'), month: t('every month'), year: t('every year') };
const BILL_EVERY_MANY = { week: (n) => t('every {n} weeks', { n }), month: (n) => t('every {n} months', { n }), year: (n) => t('every {n} years', { n }) };
const billEvery = (e) => (!e ? t('one time') : e.n === 1 ? (BILL_EVERY_ONE[e.unit] ?? `every ${e.unit}`) : (BILL_EVERY_MANY[e.unit] ? BILL_EVERY_MANY[e.unit](e.n) : `every ${e.n} ${e.unit}s`));

/** How the month's figures read: money, red when it is short. */
function Left({ cents, sign }) {
  return <span className={cents < 0 ? 'font-semibold text-red-600' : 'font-semibold text-gray-800 dark:text-life-50'}>{money(Math.abs(cents), sign)}</span>;
}

/** Spending by tag, nested the way the tags are. A tag opens its own page. */
export function ByTag({ tags, sign, empty }) {
  if (!tags || tags.length === 0) return <p className="text-sm text-gray-500 dark:text-life-300">{empty}</p>;
  return (
    <ul className="divide-y divide-life-100 dark:divide-life-800" data-by-tag>
      {tags.map((tg) => (
        <li key={tg.id} className="flex items-center gap-2 text-sm" style={{ paddingLeft: `${tg.depth * 1.25}rem` }}>
          <Link to={`/tags/${tg.id}`} className="flex min-h-[44px] min-w-0 flex-1 items-center text-gray-800 hover:underline dark:text-life-50"><span className="min-w-0 [overflow-wrap:anywhere]">{tg.depth > 0 ? '↳ ' : ''}{tg.name}</span></Link>
          <span className="tabular-nums text-gray-800 dark:text-life-50">{money(tg.cents, sign)}</span>
        </li>
      ))}
    </ul>
  );
}

/** What was saved on groceries this month and this year, by store: a full price less what came off it, by receipt or by hand. Shows nothing until something was saved. */
export function SavingsCard({ month }) {
  const [s, setS] = useState(null);
  useEffect(() => { setS(null); axios.get('/api/shopping/savings', { params: { month } }).then(({ data }) => setS(data)).catch(() => {}); }, [month]);
  if (!s || s.year_cents === 0) return null;
  const sign = s.currency;
  return (
    <section className={cardClass} data-savings aria-label={t('Saved with sales and coupons')}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50"><Icon of="coupon" size={18} /> {t('Saved at the store')}</h2>
      <dl className="grid grid-cols-2 gap-2 rounded-xl bg-life-50 px-3 py-3 text-center dark:bg-life-800">
        <div><dt className="text-xs text-gray-500 dark:text-life-300">{monthLong(month)}</dt><dd className="font-semibold tabular-nums text-gray-800 dark:text-life-50" data-saved-month>{money(s.month_cents, sign)}</dd></div>
        <div><dt className="text-xs text-gray-500 dark:text-life-300">{t('All of {year}', { year: s.year })}</dt><dd className="font-semibold tabular-nums text-gray-800 dark:text-life-50" data-saved-year>{money(s.year_cents, sign)}</dd></div>
      </dl>
      <table className="mt-2 w-full text-sm">
        <caption className="sr-only">{t('Saved at each store')}</caption>
        <thead><tr className="text-left text-xs text-gray-500 dark:text-life-300"><th scope="col" className="py-1 font-medium">{t('Store')}</th><th scope="col" className="py-1 text-right font-medium">{t('This month')}</th><th scope="col" className="py-1 text-right font-medium">{t('This year')}</th></tr></thead>
        <tbody className="divide-y divide-life-100 dark:divide-life-800">
          {s.stores.map((r) => (
            <tr key={r.store}><th scope="row" className="py-1.5 text-left font-normal text-gray-800 dark:text-life-50">{r.store}</th><td className="py-1.5 text-right tabular-nums text-gray-800 dark:text-life-50">{money(r.month_cents, sign)}</td><td className="py-1.5 text-right tabular-nums text-gray-800 dark:text-life-50">{money(r.year_cents, sign)}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('Already taken off what you paid, so it is not in the spending. It comes from receipts and from savings typed on the grocery list.')}</p>
    </section>
  );
}

/** The budget part of the month page: what comes in, what is due, what is planned and put aside, and what is left. */
export function MonthBudget({ month }) {
  const [b, setB] = useState(null);
  const [goals, setGoals] = useState([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    axios.get('/api/money/budget', { params: { month } }).then(({ data }) => setB(data)).catch(() => {});
    axios.get('/api/money/goals').then(({ data }) => setGoals(data)).catch(() => {});
  }, [month]);
  useEffect(() => { setB(null); load(); }, [load]);
  if (!b) return null;
  const sign = b.currency;
  const thisMonth = today().slice(0, 7);
  const asking = month === thisMonth ? goals.filter((g) => g.ask > 0 || g.set_aside > 0) : [];
  const asked = goals.filter((g) => g.question);
  const setAside = async (g) => {
    setError('');
    try { await axios.post(`/api/money/goals/${g.id}/saved`, { cents: g.ask }); load(); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  const row = (label, cents, extra) => (
    <div className="flex items-baseline justify-between gap-2 py-1.5"><dt className="text-sm text-gray-600 dark:text-life-100">{label}</dt><dd className="tabular-nums text-sm text-gray-800 dark:text-life-50">{extra}{money(cents, sign)}</dd></div>
  );
  return (
    <section className={cardClass} data-budget-month>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t("The month's budget")}</h2>
        <Link to="/money/income" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Income and bills')}</Link>
      </div>
      <SafeToSpend safe={b.safe} extra={(
        <>
          <dl className="divide-y divide-life-100 dark:divide-life-800" data-budget-math>
            {row(t('Income'), b.income.total, '+ ')}
            {row(t('Bills due'), b.bills.total, '− ')}
            {row(b.past ? t('Spent') : t('Planned spending'), b.spending, '− ')}
            {(b.projects.spent > 0 || b.projects.coming > 0) && (
              <div className="flex items-baseline justify-between gap-2 py-1.5 pl-4" data-projects-line>
                <dt className="text-sm text-gray-600 dark:text-life-100">{t('Projects')} <span className="text-xs text-gray-500 dark:text-life-300">{b.projects.coming > 0 ? t('paid, already in the spending; {amount} coming', { amount: money(b.projects.coming, sign) }) : t('paid, already in the spending')}</span></dt>
                <dd className="tabular-nums text-sm text-gray-800 dark:text-life-50">{money(b.projects.spent, sign)}</dd>
              </div>
            )}
            {row(t('Put into goals'), b.saved.total, '− ')}
            {b.goals_spent > 0 && <div className="flex items-baseline justify-between gap-2 py-1.5 pl-4" data-goals-spent><dt className="text-sm text-gray-600 dark:text-life-100">{t("Spent from plans' goals")} <span className="text-xs text-gray-500 dark:text-life-300">{t('not counted above')}</span></dt><dd className="tabular-nums text-sm text-gray-800 dark:text-life-50">{money(b.goals_spent, sign)}</dd></div>}
            <div className="flex items-baseline justify-between gap-2 py-2"><dt className="text-sm font-semibold text-life-800 dark:text-life-50">{b.left_over < 0 ? t('Short by') : t('Left over')}</dt><dd className="tabular-nums" data-left-over><Left cents={b.left_over} sign={sign} /></dd></div>
          </dl>
          <p className="text-xs text-gray-500 dark:text-life-100">{b.past ? t('This month is over, so spending is what was spent ({spent}).', { spent: money(b.spent, sign) }) : t('Spending counts the larger of what is planned in the categories ({planned}) and what was spent ({spent}).', { planned: money(b.planned.total, sign), spent: money(b.spent, sign) })} {t('It leaves out a bill you paid through spending, since the bill is counted already.')}</p>
        </>
      )} />
      {asked.map((g) => <div key={g.id} className="mt-2"><GoalQuestion goal={g} sign={sign} onDone={load} /></div>)}
      {asking.length > 0 && (
        <div className="mt-3" data-goal-asks>
          <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Goals ask this month')}</h3>
          <ul className="divide-y divide-life-100 text-sm dark:divide-life-800">
            {asking.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-2 py-1" data-goal-ask={g.name}>
                <Link to="/money/goals" className="flex min-h-[44px] min-w-0 flex-1 items-center hover:underline"><span className="min-w-0 [overflow-wrap:anywhere]">{g.name}</span></Link>
                <span className="tabular-nums text-gray-700 dark:text-life-100">{money(Math.max(g.ask, g.set_aside), sign)}</span>
                {g.checked ? <span className="inline-flex min-h-[44px] items-center text-green-700 dark:text-green-400">{t('Set aside')}</span>
                  : <button type="button" onClick={() => setAside(g)} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Set aside {amount} for {name}', { amount: money(g.ask, sign), name: g.name })}>{t('Set aside')}</button>}
                {g.raised && <span className="basis-full pb-1 text-xs text-amber-700 dark:text-amber-300">{t('{behind} behind, so each month now asks {ask} instead of {even}.', { behind: money(g.behind, sign), ask: money(g.ask, sign), even: money(g.even, sign) })}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}

      <h3 className="mt-3 text-sm font-semibold text-life-800 dark:text-life-50">{t('Coming in')}</h3>
      {b.income.lines.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing comes in this month.')} <Link to="/money/income" className="underline">{t('Add income')}</Link></p> : (
        <ul className="text-sm">{b.income.lines.map((i) => <li key={i.id} className="flex justify-between gap-2 py-1"><span>{i.name} <span className="text-xs text-gray-500 dark:text-life-300">{everyText(i.every).toLowerCase()}</span></span><span className="tabular-nums">{money(i.cents, sign)}</span></li>)}</ul>
      )}
      <h3 className="mt-3 text-sm font-semibold text-life-800 dark:text-life-50">{t('Bills due')}</h3>
      {b.bills.lines.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('No bills fall in this month.')} <Link to="/money/income" className="underline">{t('Add a bill')}</Link></p> : (
        <ul className="text-sm">{b.bills.lines.map((l, i) => (
          <li key={`${l.job_id}-${i}`} className="flex items-center justify-between gap-2">
            <Link to={`/things/upkeep/${l.job_id}`} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 hover:underline"><span className="w-12 shrink-0 text-xs text-gray-500 dark:text-life-300">{l.day.slice(5).replace('-', '/')}</span><span className="min-w-0 [overflow-wrap:anywhere]">{l.autopay ? t('{name} (pays itself)', { name: l.name }) : l.name}</span></Link>
            <span className="tabular-nums">{money(l.cents, sign)}</span>
          </li>
        ))}</ul>
      )}
      {b.bills.unscheduled.length > 0 && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{rich(t('No date yet, so not counted: {jobs}.'), { jobs: b.bills.unscheduled.map((u, i) => <span key={u.job_id}>{i ? ', ' : ''}<Link to={`/things/upkeep/${u.job_id}`} className="underline">{u.name}</Link></span>) })}</p>}
      <h3 className="mt-3 text-sm font-semibold text-life-800 dark:text-life-50">{t('Put into goals')}</h3>
      {b.saved.goals.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing this month.')} <Link to="/money/goals" className="underline">{t('Goals')}</Link></p> : (
        <ul className="text-sm">{b.saved.goals.map((g) => <li key={g.id} className="flex items-center justify-between gap-2"><Link to="/money/goals" className="flex min-h-[44px] items-center hover:underline">{g.name}</Link><span className="tabular-nums">{money(g.cents, sign)}</span></li>)}</ul>
      )}
      <h3 className="mt-3 text-sm font-semibold text-life-800 dark:text-life-50">{t('Spending by tag')}</h3>
      <ByTag tags={b.by_tag} sign={sign} empty={t('No spending with a tag this month. Add a tag to what you spend and it shows here.')} />
    </section>
  );
}

const yearStep = (year, by) => String(Number(year) + by);

/** Twelve months side by side (a list of months on a phone), with the totals. */
export function YearPage() {
  const [year, setYear] = useState(today().slice(0, 4));
  const [data, setData] = useState(null);
  useEffect(() => { setData(null); axios.get('/api/money/year', { params: { year } }).then(({ data: d }) => setData(d)).catch(() => {}); }, [year]);
  if (!data) return null;
  const sign = data.currency;
  const nowMonth = today().slice(0, 7);
  const rows = [[t('Income'), 'income'], [t('Bills'), 'bills'], [t('Spending'), 'spending'], [t('Projects (in spending)'), 'projects'], [t('Projects coming'), 'coming'], [t('Saving'), 'saved'], [t('Left over'), 'left']];
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('The year')}</h1>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setYear(yearStep(year, -1))} className={`${quietButtonClass} min-h-[44px] min-w-[44px]`} aria-label={t('The year before')}>‹</button>
        <p className="font-medium text-life-800 dark:text-life-50" data-year>{data.year}</p>
        <button type="button" onClick={() => setYear(yearStep(year, 1))} className={`${quietButtonClass} min-h-[44px] min-w-[44px]`} aria-label={t('The year after')}>›</button>
      </div>

      <section className={`${cardClass} hidden md:block`} aria-label={t('The year, month by month')} data-year-table>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs tabular-nums">
            <thead>
              <tr className="text-gray-500 dark:text-life-300">
                <th scope="col" className="py-2 pr-2 text-left font-medium"><span className="sr-only">{t('Money')}</span></th>
                {data.months.map((m) => <th key={m.month} scope="col" className={`px-1 py-2 font-medium ${m.month === nowMonth ? 'text-life-700 dark:text-life-50' : ''}`}>{monthShort(m.month)}</th>)}
                <th scope="col" className="pl-2 py-2 font-semibold text-gray-700 dark:text-life-100">{t('Year')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-life-100 dark:divide-life-700">
              {rows.map(([label, key]) => (
                <tr key={key} className={key === 'left' ? 'font-semibold' : ''}>
                  <th scope="row" className="py-2 pr-2 text-left font-medium text-gray-700 dark:text-life-100">{label}</th>
                  {data.months.map((m) => <td key={m.month} className={`px-1 py-2 ${key === 'left' && m.left < 0 ? 'text-red-600' : 'text-gray-800 dark:text-life-50'}`}>{whole(m[key], sign)}</td>)}
                  <td className={`pl-2 py-2 font-semibold ${key === 'left' && data.totals.left < 0 ? 'text-red-600' : 'text-gray-800 dark:text-life-50'}`}>{whole(data.totals[key], sign)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ul className="space-y-2 md:hidden" aria-label={t('The year, month by month')} data-year-list>
        {data.months.map((m) => (
          <li key={m.month} className={`${cardClass} !p-3`} data-year-month={m.month}>
            <p className="mb-1 font-medium text-life-800 dark:text-life-50">{m.month === nowMonth ? t('{month} (now)', { month: monthLong(m.month) }) : monthLong(m.month)}</p>
            <dl className="grid grid-cols-2 gap-x-3 text-sm">
              {rows.map(([label, key]) => (
                <div key={key} className="flex items-baseline justify-between gap-2 py-0.5"><dt className="text-gray-500 dark:text-life-300">{label}</dt><dd className={`tabular-nums ${key === 'left' && m.left < 0 ? 'font-semibold text-red-600' : 'text-gray-800 dark:text-life-50'}`}>{whole(m[key], sign)}</dd></div>
              ))}
            </dl>
          </li>
        ))}
      </ul>

      <dl className={`${cardClass} grid grid-cols-2 gap-x-3 text-sm sm:grid-cols-4`} data-year-totals>
        {rows.map(([label, key]) => (
          <div key={key} className="py-1"><dt className="text-xs text-gray-500 dark:text-life-300">{t('{label}, whole year', { label })}</dt><dd className={`font-semibold tabular-nums ${key === 'left' && data.totals.left < 0 ? 'text-red-600' : 'text-gray-800 dark:text-life-50'}`}>{money(data.totals[key], sign)}</dd></div>
        ))}
      </dl>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Bills count from the month each was added, and never before its first due day. From this month on, spending counts the larger of what is planned and what was spent, so months to come show your plan. Months gone by count only what was spent.')}</p>

      <section className={cardClass}>
        <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Spending by tag in {year}', { year: data.year })}</h2>
        <ByTag tags={data.by_tag} sign={sign} empty={t('No spending with a tag this year yet.')} />
      </section>
    </div>
  );
}

/** Goals: what is saved, what is left, what a month takes, and the money put toward each. A goal can be for a plan, a project, or nothing. */
export function GoalsPage() {
  const [goals, setGoals] = useState(null);
  const [sign, setSign] = useState('$');
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    axios.get('/api/money/goals').then(({ data }) => setGoals(data)).catch(() => {});
    axios.get('/api/money/budget').then(({ data }) => setSign(data.currency)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!goals) return null;
  const done = () => { setModal(null); load(); };
  const removePut = async (put) => {
    setError('');
    try { await axios.delete(`/api/money/goals/saved/${put.id}`); load(); } catch (err) { setError(errorMessage(err, t("Couldn't remove that"))); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Goals')}</h1>
        <button type="button" onClick={() => setModal({ goal: {} })} className={`${buttonClass} min-h-[44px]`}>{t('+ A goal')}</button>
      </div>
      {goals.length === 0 && <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('No goals yet. Add one for something you are saving toward: a trip, a new roof, a cushion for a rainy day.')}</div>}
      {goals.map((g) => (
        <section key={g.id} className={cardClass} data-goal={g.name}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{g.name}{g.project && <Link to={`/projects/${g.project_id}`} className="ml-2 inline-flex min-h-[44px] items-center text-xs font-normal text-life-600 underline dark:text-life-200">{t('for {name}', { name: g.project })}</Link>}{g.plan && g.plan_id !== null && <Link to={`/plans/${g.plan_id}`} className="ml-2 inline-flex min-h-[44px] items-center text-xs font-normal text-life-600 underline dark:text-life-200">{t('for {name}', { name: g.plan })}</Link>}</h2>
            <span className="text-sm tabular-nums text-gray-600 dark:text-life-100">{t('{spent} of {planned}', { spent: money(g.saved, sign), planned: money(g.target_cents, sign) })}</span>
          </div>
          <GoalProgress progress={g.progress} name={g.name} />
          {g.question && <div className="mt-2"><GoalQuestion goal={g} sign={sign} onDone={load} /></div>}
          <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-goal-left>
            {g.done ? t('Reached.') : <>{t('{amount} left.', { amount: money(g.left, sign) })}</>}
            {g.by_day && !g.done && (g.late ? <> {t('The day, {day}, has passed.', { day: dayText(g.by_day) })}</> : <> {rich(t('To reach it by {day}, put in {amount} a month.', { day: dayText(g.by_day) }), { amount: <span className="font-semibold">{money(g.per_month, sign)}</span> })}{g.raised && <span className="text-amber-700 dark:text-amber-300" data-goal-raised> {t('You are {behind} behind, so this month asks {ask} instead of {even}.', { behind: money(g.behind, sign), ask: money(g.ask, sign), even: money(g.even, sign) })}</span>}</>)}
            {g.by_day && g.done && <> {t('Aimed for {day}.', { day: dayText(g.by_day) })}</>}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => setModal({ put: g })} className={`${buttonClass} min-h-[44px]`}>{t('Put money in')}</button>
            <button type="button" onClick={() => setModal({ take: g })} className={`${quietButtonClass} min-h-[44px]`} disabled={g.saved === 0}>{t('Take money out')}</button>
            <button type="button" onClick={() => setModal({ goal: g })} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Change {label}', { label: g.name })}>{t('Change')}</button>
          </div>
          {g.puts.length > 0 && (
            <ul className="mt-2 divide-y divide-life-100 text-sm dark:divide-life-800">
              {g.puts.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 py-2 text-gray-600 dark:text-life-100">{dayText(p.day)}</span>
                  <span className={`tabular-nums ${p.cents < 0 ? 'text-red-600' : 'text-gray-800 dark:text-life-50'}`}>{p.cents < 0 ? t('out {amount}', { amount: money(Math.abs(p.cents), sign) }) : money(Math.abs(p.cents), sign)}</span>
                  <button type="button" aria-label={t('Remove the {day} entry for {name}', { day: dayText(p.day), name: g.name })} onClick={() => removePut(p)} className="flex h-11 w-11 items-center justify-center text-gray-400 hover:text-red-600">✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <PotsSection />
      {modal?.goal && <Modal title={modal.goal.id ? modal.goal.name : t('A goal')} onClose={() => setModal(null)}><GoalForm goal={modal.goal} onDone={done} /></Modal>}
      {modal?.put && <Modal title={t('Put money toward {name}', { name: modal.put.name })} onClose={() => setModal(null)}><PutForm goal={modal.put} out={false} onDone={done} /></Modal>}
      {modal?.take && <Modal title={t('Take money out of {name}', { name: modal.take.name })} onClose={() => setModal(null)}><PutForm goal={modal.take} out onDone={done} /></Modal>}
    </div>
  );
}

function GoalForm({ goal, onDone }) {
  const [form, setForm] = useState({ name: goal.name || '', target: goal.id ? decimal(goal.target_cents) : '', by_day: goal.by_day || '' });
  const [error, setError] = useState('');
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });
  const send = async (request) => { setError(''); try { await request(); onDone(); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } };
  const submit = (e) => {
    e.preventDefault();
    const typed = readMoney(form.target);
    if (typed.message) { setError(typed.message); return; }
    const body = { name: form.name, target_cents: typed.cents, by_day: form.by_day || null };
    send(() => (goal.id ? axios.put(`/api/money/goals/${goal.id}`, body) : axios.post('/api/money/goals', body)));
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('What for *')}><input required autoFocus={!goal.id} value={form.name} onChange={set('name')} placeholder={t('A trip, a new roof…')} className={inputClass} /></Field>
      <Field label={t('How much it takes *')}><input required inputMode="decimal" value={form.target} onChange={set('target')} className={inputClass} /></Field>
      <Field label={t('Reach it by (if there is a day)')}><input type="date" value={form.by_day} onChange={set('by_day')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-between gap-2">
        {goal.id ? <button type="button" onClick={() => { if (window.confirm(t('Remove the goal {name}? What was put toward it is removed from the record too. No money moves.', { name: goal.name }))) send(() => axios.delete(`/api/money/goals/${goal.id}`)); }} className="min-h-[44px] text-sm text-red-600 hover:underline">{t('Remove')}</button> : <span />}
        <button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

function PutForm({ goal, out, onDone }) {
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(today());
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const typed = readMoney(amount);
    if (typed.message) { setError(typed.message); return; }
    const cents = typed.cents;
    try { await axios.post(`/api/money/goals/${goal.id}/saved`, { day, cents: cents === null ? null : (out ? -cents : cents) }); onDone(); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('How much *')}><input required autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} /></Field>
        <Field label={tIn('date', 'On')}><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={inputClass} /></Field>
      </div>
      {out && <p className="text-xs text-gray-500 dark:text-life-300">{t('This only changes what Life Is says is saved. It does not move any money.')}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={`${buttonClass} min-h-[44px]`}>{out ? t('Take it out') : t('Put it in')}</button></div>
    </form>
  );
}

/** What comes in, and the bills that go out (which are upkeep jobs: this reads them, and can add one). */
export function IncomePage() {
  const [income, setIncome] = useState(null);
  const [bills, setBills] = useState(null);
  const [sign, setSign] = useState('$');
  const [modal, setModal] = useState(null);
  const load = useCallback(() => {
    axios.get('/api/money/income').then(({ data }) => setIncome(data)).catch(() => {});
    axios.get('/api/money/bills').then(({ data }) => setBills(data)).catch(() => {});
    axios.get('/api/money/budget').then(({ data }) => setSign(data.currency)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!income || !bills) return null;
  const done = () => { setModal(null); load(); };
  const incomeMonth = income.reduce((n, i) => n + i.per_month, 0);
  const billsMonth = bills.reduce((n, b) => n + b.per_month, 0);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Income and bills')}</h1>
      <AskReminder />
      <section className={cardClass} data-income>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t('What comes in')}</h2>
          <button type="button" onClick={() => setModal({ income: {} })} className={`${buttonClass} min-h-[44px]`}>{t('+ Income')}</button>
        </div>
        {income.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing yet. Add a paycheck, a pension, or anything else that comes in, and how often.')}</p>}
        <ul className="divide-y divide-life-100 dark:divide-life-800">
          {income.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-sm">
              <button type="button" onClick={() => setModal({ income: i })} aria-label={t('Change {label}', { label: i.name })} className="min-h-[44px] min-w-0 flex-1 py-1 text-left hover:underline">
                <span className="block font-medium text-gray-800 dark:text-life-50">{i.name}</span>
                <span className="block text-xs text-gray-500 dark:text-life-300">{i.start_day && i.end_day ? t('{amount}, {every}, from {start} to {end}', { amount: money(i.cents, sign), every: everyText(i.every).toLowerCase(), start: dayText(i.start_day), end: dayText(i.end_day) }) : i.start_day ? t('{amount}, {every}, from {start}', { amount: money(i.cents, sign), every: everyText(i.every).toLowerCase(), start: dayText(i.start_day) }) : i.end_day ? t('{amount}, {every} to {end}', { amount: money(i.cents, sign), every: everyText(i.every).toLowerCase(), end: dayText(i.end_day) }) : t('{amount}, {every}', { amount: money(i.cents, sign), every: everyText(i.every).toLowerCase() })}</span>
              </button>
              <span className="text-right tabular-nums text-gray-800 dark:text-life-50">{i.every === 'once' ? t('one time') : t('{amount} a month', { amount: money(i.per_month, sign) })}</span>
            </li>
          ))}
        </ul>
        {income.length > 0 && <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-income-month>{rich(t('All of it comes to about {amount} a month.'), { amount: <span className="font-semibold">{money(incomeMonth, sign)}</span> })}</p>}
      </section>

      <section className={cardClass} data-bills>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t('Bills')}</h2>
          <button type="button" onClick={() => setModal({ bill: true })} className={`${buttonClass} min-h-[44px]`}>{t('+ Bill')}</button>
        </div>
        <p className="mb-1 text-xs text-gray-500 dark:text-life-300">{t('Bills are kept in Upkeep, so there is one list. Open one to change it or mark it paid.')}</p>
        {bills.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('No bills yet. Add one here and it is added to Upkeep too.')}</p>}
        <ul className="divide-y divide-life-100 dark:divide-life-800">
          {bills.map((b) => (
            <li key={b.job_id} className="flex items-center gap-2 text-sm">
              <Link to={`/things/upkeep/${b.job_id}`} className="block min-h-[44px] min-w-0 flex-1 py-1 hover:underline">
                <span className="block font-medium text-gray-800 dark:text-life-50">{b.autopay ? t('{name} (pays itself)', { name: b.name }) : b.name}</span>
                <span className="block text-xs text-gray-500 dark:text-life-300">{b.needs_date ? t('{amount}, {every}, no date yet', { amount: b.cents ? money(b.cents, sign) : t('No amount yet'), every: billEvery(b.every) }) : b.next_day ? t('{amount}, {every}, next {day}', { amount: b.cents ? money(b.cents, sign) : t('No amount yet'), every: billEvery(b.every), day: dayText(b.next_day) }) : t('{amount}, {every}', { amount: b.cents ? money(b.cents, sign) : t('No amount yet'), every: billEvery(b.every) })}</span>
              </Link>
              <span className="text-right tabular-nums text-gray-800 dark:text-life-50">{t('{amount} a month', { amount: money(b.per_month, sign) })}</span>
            </li>
          ))}
        </ul>
        {bills.length > 0 && <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-bills-month>{rich(t('Your bills come to about {amount} a month.'), { amount: <span className="font-semibold">{money(billsMonth, sign)}</span> })}</p>}
      </section>
      {modal?.income && <Modal title={modal.income.id ? modal.income.name : t('Something that comes in')} onClose={() => setModal(null)}><IncomeForm income={modal.income} onDone={done} /></Modal>}
      {modal?.bill && <Modal title={t('A bill')} onClose={() => setModal(null)}><BillForm onDone={done} /></Modal>}
    </div>
  );
}

function IncomeForm({ income, onDone }) {
  const [form, setForm] = useState({ name: income.name || '', amount: income.id ? decimal(income.cents) : '', every: income.every || 'monthly', start_day: income.start_day || '', end_day: income.end_day || '' });
  const [error, setError] = useState('');
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });
  const send = async (request) => { setError(''); try { await request(); onDone(); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } };
  const submit = (e) => {
    e.preventDefault();
    const typed = readMoney(form.amount);
    if (typed.message) { setError(typed.message); return; }
    const body = { name: form.name, cents: typed.cents, every: form.every, start_day: form.start_day || null, end_day: form.every === 'once' ? null : (form.end_day || null) };
    send(() => (income.id ? axios.put(`/api/money/income/${income.id}`, body) : axios.post('/api/money/income', body)));
  };
  const once = form.every === 'once';
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('What *')}><input required autoFocus={!income.id} value={form.name} onChange={set('name')} placeholder={t('Paycheck, pension…')} className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('How much *')}><input required inputMode="decimal" value={form.amount} onChange={set('amount')} className={inputClass} /></Field>
        <Field label={t('How often')}><select value={form.every} onChange={set('every')} className={`${inputClass} min-h-[44px]`}>{EVERY.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
      </div>
      <div className={once ? '' : 'grid grid-cols-2 gap-3'}>
        <Field label={once ? t('The day it comes in *') : t('First day')}><input type="date" required={once} value={form.start_day} onChange={set('start_day')} className={inputClass} /></Field>
        {!once && <Field label={t('Last day (if it ends)')}><input type="date" value={form.end_day} onChange={set('end_day')} className={inputClass} /></Field>}
      </div>
      {(form.every === 'weekly' || form.every === 'biweekly') && <p className="text-xs text-gray-500 dark:text-life-300">{t('Give a first payday to count the real paydays in each month. Without one, a month gets the average.')}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-between gap-2">
        {income.id ? <button type="button" onClick={() => send(() => axios.delete(`/api/money/income/${income.id}`))} className="min-h-[44px] text-sm text-red-600 hover:underline">{t('Remove')}</button> : <span />}
        <button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

function BillForm({ onDone }) {
  const [form, setForm] = useState({ name: '', amount: '', n: '1', unit: 'month', first_due: today(), autopay: false });
  const [error, setError] = useState('');
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const typed = readMoney(form.amount);
    if (typed.message) { setError(typed.message); return; }
    try {
      await axios.post('/api/money/bills', { name: form.name, cents: typed.cents, every_n: Number(form.n) || 1, every_unit: form.unit, first_due: form.first_due || null, autopay: form.autopay });
      onDone(); askReminder();
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Which bill *')}><input required autoFocus value={form.name} onChange={set('name')} placeholder={t('Rent, electricity…')} className={inputClass} /></Field>
      <Field label={t('How much each time *')}><input required inputMode="decimal" value={form.amount} onChange={set('amount')} className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Comes every')}><input type="number" min="1" value={form.n} onChange={set('n')} className={inputClass} /></Field>
        <Field label={t('Unit')}><select value={form.unit} onChange={set('unit')} className={`${inputClass} min-h-[44px]`}>{UNITS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
      </div>
      <Field label={t('Next due on')}><input type="date" value={form.first_due} onChange={set('first_due')} className={inputClass} /></Field>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={form.autopay} onChange={(e) => setForm({ ...form, autopay: e.target.checked })} className="accent-life-600" /> {t('It pays itself')}</label>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('This adds the bill to Upkeep. Open it there to change it or mark it paid.')}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Add the bill')}</button></div>
    </form>
  );
}

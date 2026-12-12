import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage, toDateInput, fromDateInput } from './ui';
import { dateLocale, plural, t } from '../lang.js';

/** The Monday of the week a day is in. */
export const mondayOf = (d) => { const day = new Date(d); day.setDate(day.getDate() - ((day.getDay() + 6) % 7)); return day; };
const plusDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dayOf = (d) => d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
const weekName = (d) => t('the week of {day}', { day: dayOf(d) });
const meals = (n) => plural(n, '{n} meal', '{n} meals');

/** What copying or using a template did, in a sentence or two: how many were added, how many days already had something. */
export function copiedMessage(result, weekStart) {
  if (result.added === 0 && result.already === 0 && result.missing?.length === 0) return t('There was nothing to copy.');
  const parts = [result.added === 0 ? t('Nothing was added to {week}', { week: weekName(weekStart) }) : plural(result.added, 'Added {n} meal to {week}', 'Added {n} meals to {week}', { week: weekName(weekStart) })];
  if (result.days_with_meals > 0 && result.added > 0) parts.push(t('{n} of those days already had something, and what was there was kept', { n: result.days_with_meals }));
  if (result.already > 0) parts.push(plural(result.already, '{n} meal was already there, so it was not added twice', '{n} meals were already there, so they were not added twice'));
  if (result.missing?.length) parts.push(plural(result.missing.length, '{list} is not in your recipes any more, so left out', '{list} are not in your recipes any more, so left out', { list: result.missing.join(', ') }));
  return `${parts.join('. ')}.`;
}

/** "Copy this week to…": this week's meals added beside whatever another week already has. */
export function CopyWeek({ start, onDone }) {
  const [pick, setPick] = useState(toDateInput(plusDays(start, 7)));
  const [error, setError] = useState('');
  const target = mondayOf(fromDateInput(pick));
  const same = toDateInput(target) === toDateInput(start);
  const go = async (e) => {
    e.preventDefault();
    try {
      const { data } = await axios.post('/api/kitchen/plan/copy', { from: toDateInput(start), to: toDateInput(target) });
      onDone(copiedMessage(data, target), target);
    } catch (err) { setError(errorMessage(err, t("Couldn't copy the week"))); }
  };
  return (
    <form onSubmit={go} className="space-y-3">
      <p className="text-sm text-gray-700 dark:text-life-100">{t('Every meal of {week} is added to the same days of another week. Meals already there stay, and copies are never marked as cooked.', { week: weekName(start) })}</p>
      <div className="flex flex-wrap gap-2">
        {[[t('Next week'), 7], [t('In two weeks'), 14], [t('Last week'), -7]].map(([label, n]) => (
          <button key={label} type="button" onClick={() => setPick(toDateInput(plusDays(start, n)))} className={`${quietButtonClass} min-h-[44px]`}>{label}</button>
        ))}
      </div>
      <Field label={t('Or any day in the week to copy to')}><input type="date" value={pick} onChange={(e) => setPick(e.target.value)} className={`${inputClass} min-h-[44px]`} /></Field>
      <p className="text-sm text-gray-600 dark:text-life-200">{t('Copying to {week}.', { week: weekName(target) })}</p>
      {same && <p className="text-sm text-red-600">{t('That is the week you are looking at. Choose another.')}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" disabled={same || !pick} className={`${buttonClass} min-h-[44px]`}>{t('Copy the meals')}</button></div>
    </form>
  );
}

/** Weeks kept under a name: save the one shown, use one on any week, rename, delete. */
export function Templates({ start, onDone }) {
  const [list, setList] = useState(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [pick, setPick] = useState(toDateInput(start));
  const [renaming, setRenaming] = useState(null);
  const [asking, setAsking] = useState(null);
  const load = useCallback(() => axios.get('/api/kitchen/plan/templates').then(({ data }) => setList(data)).catch(() => setList([])), []);
  useEffect(() => { load(); }, [load]);
  const target = mondayOf(fromDateInput(pick));
  const fail = (err, what) => setError(errorMessage(err, what));
  const save = async (e) => {
    e.preventDefault(); setError('');
    try { const { data } = await axios.post('/api/kitchen/plan/templates', { start: toDateInput(start), name }); setList(data); setName(''); } catch (err) { fail(err, t("Couldn't save it")); }
  };
  const use = async (tpl) => {
    setError('');
    try { const { data } = await axios.post(`/api/kitchen/plan/templates/${tpl.id}/use`, { start: toDateInput(target) }); onDone(copiedMessage(data, target), target); } catch (err) { fail(err, t("Couldn't use it")); }
  };
  const rename = async (e) => {
    e.preventDefault(); setError('');
    try { const { data } = await axios.put(`/api/kitchen/plan/templates/${renaming.id}`, { name: renaming.name }); setList(data); setRenaming(null); } catch (err) { fail(err, t("Couldn't rename it")); }
  };
  const remove = async (tpl) => { try { const { data } = await axios.delete(`/api/kitchen/plan/templates/${tpl.id}`); setList(data); setAsking(null); } catch (err) { fail(err, t("Couldn't delete it")); } };
  if (!list) return null;
  return (
    <div className="space-y-4">
      <form onSubmit={save} className="space-y-2">
        <Field label={t('Save {week} as a template', { week: weekName(start) })}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('School week, Vacation')} className={`${inputClass} min-h-[44px]`} />
        </Field>
        <button type="submit" disabled={!name.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Save this week as a template')}</button>
      </form>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="border-t border-life-100 pt-3 dark:border-life-700">
        <h3 className="mb-1 text-sm font-semibold text-life-800 dark:text-life-50">{t('Use a template')}</h3>
        {list.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('None yet. Plan a week you like, then save it here to use again.')}</p> : (
          <>
            <Field label={t('On the week of (pick any day in it)')}><input type="date" value={pick} onChange={(e) => setPick(e.target.value)} className={`${inputClass} min-h-[44px]`} /></Field>
            <ul className="mt-2 divide-y divide-life-50 dark:divide-life-700">
              {list.map((tpl) => (
                <li key={tpl.id} className="space-y-1 py-2" data-template={tpl.name}>
                  {renaming?.id === tpl.id ? (
                    <form onSubmit={rename} className="flex gap-2">
                      <input value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} aria-label={t('New name')} className={`${inputClass} min-h-[44px]`} />
                      <button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Save')}</button>
                    </form>
                  ) : (
                    <p className="text-sm"><span className="font-medium text-gray-800 dark:text-life-50">{tpl.name}</span> <span className="text-xs text-gray-500 dark:text-life-300">· {meals(tpl.meals.length)}</span></p>
                  )}
                  {tpl.missing.length > 0 && <p className="text-xs text-honey-700">{plural(tpl.missing.length, '{list} is not in your recipes any more. The rest still goes on the week.', '{list} are not in your recipes any more. The rest still goes on the week.', { list: tpl.missing.join(', ') })}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => use(tpl)} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Use {name}', { name: tpl.name })}>{t('Use it')}</button>
                    <button type="button" onClick={() => setRenaming({ id: tpl.id, name: tpl.name })} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Rename {name}', { name: tpl.name })}>{t('Rename')}</button>
                    {asking === tpl.id
                      ? <button type="button" onClick={() => remove(tpl)} className="min-h-[44px] rounded-lg border border-red-300 px-3 text-sm text-red-700" aria-label={t('Really delete {name}', { name: tpl.name })}>{t('Really delete')}</button>
                      : <button type="button" onClick={() => setAsking(tpl.id)} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Delete {name}', { name: tpl.name })}>{t('Delete')}</button>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

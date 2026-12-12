import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput } from './ui';
import { dateLocale, plural, t } from '../lang.js';

const MEALS = [['dinner', t('Dinner')], ['lunch', t('Lunch')], ['breakfast', t('Breakfast')], ['snack', t('Snack')]];
/** "the cream and the spinach" */
const theList = (names) => {
  const named = names.map((n) => t('the {name}', { name: n.toLowerCase() }));
  return named.length < 2 ? named.join('') : t('{list} and {last}', { list: named.slice(0, -1).join(', '), last: named[named.length - 1] });
};
const nextDays = () => [...Array(14)].map((_, i) => {
  const d = new Date(); d.setDate(d.getDate() + i);
  return [toDateInput(d), t('{weekday}, {date}', { weekday: i === 0 ? t('Today') : i === 1 ? t('Tomorrow') : d.toLocaleDateString(dateLocale(), { weekday: 'long' }), date: d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) })];
});

/** Recipes for what is about to run out (use-by today or within five days, never past), each with a way to put it on the week. */
export default function UseItUp() {
  const [data, setData] = useState(null);
  const [choosing, setChoosing] = useState(null);
  const [form, setForm] = useState({ day: toDateInput(new Date()), meal: 'dinner' });
  const [said, setSaid] = useState('');
  useEffect(() => { axios.get('/api/kitchen/use-it-up', { params: { days: 5 } }).then(({ data: d }) => setData(d)).catch(() => setData({ soon: [], suggestions: [] })); }, []);
  if (!data || data.soon.length === 0) return null;
  const put = async (e, s) => {
    e.preventDefault();
    try {
      await axios.post('/api/kitchen/plan', { day: form.day, meal: form.meal, recipe_id: s.recipe_id, servings: null });
      const label = nextDays().find(([d]) => d === form.day)?.[1] ?? form.day;
      setSaid(t('{title} is on the week for {day}.', { title: s.title, day: label })); setChoosing(null);
    } catch (err) { setSaid(errorMessage(err, t("Couldn't put it on the week. Try again."))); }
  };
  return (
    <section className={cardClass} data-use-it-up>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Use it up')}</h2>
      <p className="mb-2 text-xs text-gray-500 dark:text-life-300">{t('Dates coming up: {list}.', { list: data.soon.map((s) => `${s.name} (${s.days_left === 0 ? t('today') : s.days_left === 1 ? t('tomorrow') : t('{n} days', { n: s.days_left })})`).join(', ') })}</p>
      {said && <p className="mb-2 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" role="status">{said}</p>}
      {data.suggestions.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('None of your recipes uses {list} yet.', { list: theList(data.soon.map((s) => s.name)) })}</p> : (
        <ul className="divide-y divide-life-50 dark:divide-life-700">
          {data.suggestions.map((s) => (
            <li key={s.recipe_id} className="space-y-1 py-2">
              <p className="text-sm"><Link to={`/recipes/${s.recipe_id}`} className="font-medium text-life-800 hover:underline dark:text-life-50">{s.title}</Link></p>
              <p className="text-xs text-gray-600 dark:text-life-200">{s.other_total > 0 ? plural(s.other_total, 'Uses {list}. You have {have} of its {total} other ingredient.', 'Uses {list}. You have {have} of its {total} other ingredients.', { list: theList(s.uses), have: s.have_others, total: s.other_total }) : t('Uses {list}.', { list: theList(s.uses) })}</p>
              {choosing === s.recipe_id ? (
                <form onSubmit={(e) => put(e, s)} className="grid grid-cols-2 gap-2">
                  <Field label={t('Day')}><select value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} className={`${inputClass} min-h-[44px]`}>{nextDays().map(([d, label]) => <option key={d} value={d}>{label}</option>)}</select></Field>
                  <Field label={t('Meal')}><select value={form.meal} onChange={(e) => setForm({ ...form, meal: e.target.value })} className={`${inputClass} min-h-[44px]`}>{MEALS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
                  <div className="col-span-2 flex justify-end gap-2">
                    <button type="button" onClick={() => setChoosing(null)} className={`${quietButtonClass} min-h-[44px]`}>{t('Not now')}</button>
                    <button type="submit" className={`${buttonClass} min-h-[44px]`}>{t('Put it on the week')}</button>
                  </div>
                </form>
              ) : <button type="button" onClick={() => setChoosing(s.recipe_id)} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Put {title} on the week', { title: s.title })}>{t('Put it on the week')}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

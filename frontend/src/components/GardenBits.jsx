import { useState } from 'react';
import axios from 'axios';
import { fromDateInput, errorMessage } from './ui';
import { dateLocale, plural, t, said as sayIt } from '../lang.js';

/** "Thu, Mar 7". A day in another year says its year ("Sun, Apr 14, 2024"), so a late one is never read as coming up. */
export const dayWords = (day) => {
  const when = fromDateInput(day);
  const year = when.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
  return when.toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', ...year });
};

/**
 * What a plant's watering says in words: when it is next due, or that it is late, or why it isn't needed. A late one
 * says the day it was due, never a count of days, like every other everyday late thing.
 */
export function waterWords(water) {
  if (!water) return t('Not watered by hand');
  if (water.due) return water.days_late > 0 ? t('Water now. Was due {day}', { day: dayWords(water.due_on) }) : t('Water today');
  return t('Next watering {day}', { day: dayWords(water.due_on) });
}

/**
 * One plant with its watering: one tap marks it done. When the plant is a child's chore the tap goes to them and
 * earns the points; "Someone else" is for when a grown-up did it. Rain that counted is said right under it.
 */
export function WaterRow({ plant, onWatered, children }) {
  const [by, setBy] = useState(plant.member ? String(plant.member.id) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const water = plant.water;
  const done = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await axios.post(`/api/garden/plants/${plant.id}/water`, by ? { by_member: Number(by) } : { by_me: true });
      onWatered?.(data);
    } catch (err) { setError(errorMessage(err, t("Couldn't mark that as done"))); }
    setBusy(false);
  };
  return (
    <li className="flex flex-wrap items-center gap-2" data-plant={plant.name}>
      <div className="min-w-0 flex-1">
        {children}
        <span className="block text-xs text-gray-600 dark:text-life-200">{plant.place ? `${plant.place} · ` : ''}{waterWords(water)}</span>
        {water?.rain && <span className="block text-xs text-life-700 dark:text-life-200" data-rain>{water.skipped_for_rain ? t('Not needed yet. {says}', { says: sayIt(water.rain.says) }) : sayIt(water.rain.says)}</span>}
        {error && <span className="block text-xs text-red-600">{error}</span>}
      </div>
      {plant.member && (
        <select value={by} onChange={(e) => setBy(e.target.value)} aria-label={t('Who watered {name}', { name: plant.name })} className="min-h-[44px] rounded-xl border border-life-200 bg-card px-2 text-sm dark:border-life-700 dark:bg-life-800">
          <option value={plant.member.id}>{plant.member.name}{plant.points ? ` ${plural(plant.points, '({n} points)', '({n} points)')}` : ''}</option>
          <option value="">{t('Someone else')}</option>
        </select>
      )}
      {water && <button type="button" disabled={busy} onClick={done} aria-label={t('Done: water {name}', { name: plant.name })} className="min-h-[44px] min-w-[64px] rounded-full bg-gradient-to-br from-life-500 to-life-700 px-4 text-sm font-semibold text-white shadow-md hover:from-life-600 hover:to-life-800 disabled:opacity-50">{t('Done')}</button>}
    </li>
  );
}

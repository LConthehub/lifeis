import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Icon from './Icon';
import { buttonClass, cardClass, errorMessage, HowThisWorks, inputClass, quietButtonClass } from './ui';
import { plural, t } from '../lang.js';

const money = (cents, sign) => `${sign}${(cents / 100).toFixed(2)}`;

/**
 * The card after Done at the store: what was spent against the trip budget, what was saved, what went into the pantry,
 * with a use-by day for each, and what was not found (one tap marks those to look for next time). It offers the receipt photo when there is none.
 * It shows on Groceries and on Home until it is dismissed or the day ends. It shows nothing when there is no card.
 * `again` is a number that changes when a trip has just been written down, so the card is fetched again.
 */
export default function TripCard({ again = 0 }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { axios.get('/api/shopping/trips/card').then(({ data }) => setCard(data.card)).catch(() => setCard(null)); }, []);
  useEffect(() => { load(); }, [load, again]);
  // What is in each date box: the saved day, else the suggested one, else empty.
  const [days, setDays] = useState({});
  const [said, setSaid] = useState('');
  useEffect(() => { setDays(Object.fromEntries((card?.items ?? []).map((i) => [i.id, i.use_by ?? i.suggested_on ?? '']))); }, [card]);
  if (!card) return null;
  const items = card.items ?? [];
  const changed = items.filter((i) => (days[i.id] || null) !== i.use_by);
  const saveDays = () => { setSaid(''); say(async () => {
    setCard((await axios.put(`/api/shopping/trips/${card.id}/use-by`, { items: changed.map((i) => ({ id: i.id, use_by: days[i.id] || null })) })).data.card);
    setSaid(t('Saved.'));
  }); };
  const sign = card.currency;
  const say = async (fn) => { setError(''); setBusy(true); try { await fn(); } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); } finally { setBusy(false); } };
  const dismiss = () => say(async () => { await axios.post(`/api/shopping/trips/${card.id}/dismiss`); setCard(null); });
  const keep = () => say(async () => setCard((await axios.post(`/api/shopping/trips/${card.id}/keep`)).data.card));
  const addPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    say(async () => {
      const { receiptPicture } = await import('./readPhoto');
      const photo = await receiptPicture(file);
      setCard((await axios.post(`/api/shopping/trips/${card.id}/photo`, { photo })).data.card);
    });
  };
  const over = card.left_cents !== null && card.left_cents < 0;
  return (
    <section className={cardClass} data-trip-after aria-label={t('After your trip to {store}', { store: card.store })}>
      <div className="flex items-start gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50"><Icon of="receipt" size={18} /> {t('{store}: your trip', { store: card.store })}</h2>
        <button type="button" onClick={dismiss} disabled={busy} aria-label={t('Dismiss this card')} data-trip-after-dismiss
          className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-gray-400 hover:text-life-700 dark:hover:text-life-100">✕</button>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-life-100">
        <dt>{t('Spent')}</dt><dd className="text-right tabular-nums" data-after-spent>{money(card.total_cents, sign)}</dd>
        {card.budget_cents !== null && <><dt>{t('Trip budget')}</dt><dd className="text-right tabular-nums" data-after-budget>{money(card.budget_cents, sign)}</dd></>}
        {card.left_cents !== null && <><dt className="font-medium">{over ? t('Over by') : t('Under by')}</dt><dd className="text-right font-medium tabular-nums" data-after-left>{money(Math.abs(card.left_cents), sign)}</dd></>}
        {card.treat_cents !== null && <><dt>{t('Treat money')}</dt><dd className="text-right tabular-nums" data-after-treat>{t('{spent} of {total}', { spent: money(card.treat_spent_cents, sign), total: money(card.treat_cents, sign) })}</dd></>}
        {card.snap && <><dt data-after-snap-line>SNAP</dt><dd className="text-right tabular-nums" data-after-snap>{money(card.snap.snap_cents, sign)}</dd><dt>{t('Other')}</dt><dd className="text-right tabular-nums" data-after-other>{money(card.snap.other_cents, sign)}</dd></>}
        {card.saved_cents > 0 && <><dt>{t('Saved')}</dt><dd className="text-right tabular-nums" data-after-saved>{money(card.saved_cents, sign)}</dd></>}
      </dl>
      {items.length > 0 ? (
        <div className="mt-2" data-after-pantry>
          <p className="text-sm text-gray-700 dark:text-life-100">{t('Went into the pantry. Add a use-by day as you put each away.')}</p>
          <ul className="mt-1 divide-y divide-life-100 dark:divide-life-700">
            {items.map((i) => {
              const suggested = !i.use_by && i.suggested_on && days[i.id] === i.suggested_on;
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-item={i.label}>
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="break-words text-sm text-gray-800 dark:text-life-50">{i.label}</p>
                    {suggested && <p className="text-xs text-gray-500 dark:text-life-300" data-suggested>{t('Suggested. Change it if the package says.')}</p>}
                    {!i.in_pantry && <p className="text-xs text-gray-500 dark:text-life-300">{t('Not in the pantry.')}</p>}
                  </div>
                  <input type="date" value={days[i.id] ?? ''} onChange={(e) => setDays((d) => ({ ...d, [i.id]: e.target.value }))}
                    aria-label={t('Use by, {name}', { name: i.label })} className={`${inputClass} min-h-[44px] w-40 shrink-0`} data-use-by />
                </li>
              );
            })}
          </ul>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || changed.length === 0} onClick={saveDays} className={`${buttonClass} min-h-[44px]`} data-save-dates>{t('Save dates')}</button>
            {said && <span className="text-sm text-gray-600 dark:text-life-200" role="status">{said}</span>}
          </div>
          <HowThisWorks>
            <p>{t('A day you save also goes on that food in the pantry. If older stock there has a sooner day, the pantry keeps the sooner one.')}</p>
            <p>{t('Suggested days are rough keeping times for food that rarely has a date printed, like bananas and bread.')}</p>
          </HowThisWorks>
        </div>
      ) : (
        <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-pantry>
          {card.put_away.length > 0 ? t('Went into the pantry: {list}.', { list: card.put_away.join(', ') }) : t('Nothing went into the pantry.')}
        </p>
      )}
      {card.moved > 0 && <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-moved>{plural(card.moved, 'Moved {n} food to the pantry at checkout.', 'Moved {n} foods to the pantry at checkout.')}</p>}
      {card.skipped?.length > 0 && <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-skipped>{t('Not put in the pantry: {list}.', { list: card.skipped.map((x) => x.label).join(', ') })}</p>}
      {card.next_trip?.length > 0 && <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-next>{t('Now on the list from your next-trip list: {list}.', { list: card.next_trip.join(', ') })}</p>}
      {card.not_found.length > 0 && (
        <div className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-missing>
          <p>{t('Not found: {list}.', { list: card.not_found.map((g) => g.label).join(', ') })} {card.kept ? t('Marked to look for next time.') : t('They are still on the list.')}</p>
          {!card.kept && <button type="button" onClick={keep} disabled={busy} className={`${quietButtonClass} mt-1`} data-after-keep>{t('Keep for next time')}</button>}
        </div>
      )}
      {!card.receipt && (
        <div className="mt-2" data-after-receipt>
          <label className={`${quietButtonClass} cursor-pointer gap-2`}>
            <Icon of="receipt" size={18} /> {t('Add the receipt photo')}
            <input type="file" accept="image/*" onChange={addPhoto} disabled={busy} className="sr-only" aria-label={t('Choose or take a photo of the receipt')} data-after-photo />
          </label>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Kept with this trip, on this device.')}</p>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      <div className="mt-1 text-right"><button type="button" onClick={dismiss} disabled={busy} className={quietButtonClass} data-after-done>{t('Dismiss')}</button></div>
    </section>
  );
}

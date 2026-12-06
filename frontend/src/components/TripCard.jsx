import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Icon from './Icon';
import { cardClass, quietButtonClass, errorMessage } from './ui';

const money = (cents, sign) => `${sign}${(cents / 100).toFixed(2)}`;

/**
 * The card after Done at the store: what was spent against the trip budget, what was saved, what went into the pantry,
 * and what was not found (one tap marks those to look for next time). It offers the receipt photo when there is none.
 * It shows on Groceries and on Home until it is dismissed or the day ends. It shows nothing when there is no card.
 * `again` is a number that changes when a trip has just been written down, so the card is fetched again.
 */
export default function TripCard({ again = 0 }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { axios.get('/api/shopping/trips/card').then(({ data }) => setCard(data.card)).catch(() => setCard(null)); }, []);
  useEffect(() => { load(); }, [load, again]);
  if (!card) return null;
  const sign = card.currency;
  const say = async (fn) => { setError(''); setBusy(true); try { await fn(); } catch (err) { setError(errorMessage(err, "Couldn't do that")); } finally { setBusy(false); } };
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
    <section className={cardClass} data-trip-after aria-label={`After your trip to ${card.store}`}>
      <div className="flex items-start gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50"><Icon of="receipt" size={18} /> {card.store}: your trip</h2>
        <button type="button" onClick={dismiss} disabled={busy} aria-label="Dismiss this card" data-trip-after-dismiss
          className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-gray-400 hover:text-life-700 dark:hover:text-life-100">✕</button>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-life-100">
        <dt>Spent</dt><dd className="text-right tabular-nums" data-after-spent>{money(card.total_cents, sign)}</dd>
        {card.budget_cents !== null && <><dt>Trip budget</dt><dd className="text-right tabular-nums" data-after-budget>{money(card.budget_cents, sign)}</dd></>}
        {card.left_cents !== null && <><dt className="font-medium">{over ? 'Over by' : 'Under by'}</dt><dd className="text-right font-medium tabular-nums" data-after-left>{money(Math.abs(card.left_cents), sign)}</dd></>}
        {card.treat_cents !== null && <><dt>Treat money</dt><dd className="text-right tabular-nums" data-after-treat>{money(card.treat_spent_cents, sign)} of {money(card.treat_cents, sign)}</dd></>}
        {card.saved_cents > 0 && <><dt>Saved</dt><dd className="text-right tabular-nums" data-after-saved>{money(card.saved_cents, sign)}</dd></>}
      </dl>
      <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-pantry>
        {card.put_away.length > 0 ? <>Went into the pantry: {card.put_away.join(', ')}.</> : 'Nothing went into the pantry.'}
      </p>
      {card.next_trip?.length > 0 && <p className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-next>Now on the list from your next-trip list: {card.next_trip.join(', ')}.</p>}
      {card.not_found.length > 0 && (
        <div className="mt-2 text-sm text-gray-700 dark:text-life-100" data-after-missing>
          <p>Not found: {card.not_found.map((g) => g.label).join(', ')}. {card.kept ? 'Marked to look for next time.' : 'They are still on the list.'}</p>
          {!card.kept && <button type="button" onClick={keep} disabled={busy} className={`${quietButtonClass} mt-1`} data-after-keep>Keep for next time</button>}
        </div>
      )}
      {!card.receipt && (
        <div className="mt-2" data-after-receipt>
          <label className={`${quietButtonClass} cursor-pointer gap-2`}>
            <Icon of="receipt" size={18} /> Add the receipt photo
            <input type="file" accept="image/*" onChange={addPhoto} disabled={busy} className="sr-only" aria-label="Choose or take a photo of the receipt" data-after-photo />
          </label>
          <p className="text-xs text-gray-500 dark:text-life-300">Kept with this trip, on this device.</p>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      <div className="mt-1 text-right"><button type="button" onClick={dismiss} disabled={busy} className={quietButtonClass} data-after-done>Dismiss</button></div>
    </section>
  );
}

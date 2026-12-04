import { useEffect, useState } from 'react';
import axios from 'axios';
import { money } from './Budget';
import { buttonClass, cardClass, errorMessage, HowThisWorks, inputClass, quietButtonClass, shortDay } from './ui';

const MOST_LEFT = 8;

/**
 * After a shopping trip ("Done at" a store on the grocery list), a card at the top of Home: what was got, each with a
 * use-by day to fill in as it is put away, and the trip against the list. It stays until Done. Shows nothing when no
 * card is open. What it does is core/src/afterTrip.ts.
 */
export default function AfterTrip() {
  const [cards, setCards] = useState([]);
  useEffect(() => { axios.get('/api/shopping/after-trip').then(({ data }) => setCards(data)).catch(() => setCards([])); }, []);
  if (cards.length === 0) return null;
  return cards.map((card) => <TripCard key={card.id} card={card} onChanged={setCards} />);
}

function TripCard({ card, onChanged }) {
  const sign = card.currency;
  // What is in each date box: the saved day, else the suggested one, else empty.
  const start = () => Object.fromEntries(card.items.map((i) => [i.id, i.use_by ?? i.suggested_on ?? '']));
  const [days, setDays] = useState(start);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  useEffect(() => { setDays(start()); }, [card]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = card.items.filter((i) => (days[i.id] || null) !== i.use_by);
  const save = async () => {
    setBusy(true); setSaid('');
    try {
      const { data } = await axios.put(`/api/shopping/after-trip/${card.id}`, { items: changed.map((i) => ({ id: i.id, use_by: days[i.id] || null })) });
      setSaid('Saved.');
      onChanged(data);
    } catch (err) { setSaid(errorMessage(err, "The dates didn't save. Try again.")); } finally { setBusy(false); }
  };
  const close = async () => {
    setBusy(true); setSaid('');
    try { const { data } = await axios.post(`/api/shopping/after-trip/${card.id}/close`, {}); onChanged(data); } catch (err) { setSaid(errorMessage(err, "The card didn't close. Try again.")); setBusy(false); }
  };

  const planned = card.items.length + card.left.length;
  const left = card.left.length > MOST_LEFT ? `${card.left.slice(0, MOST_LEFT).join(', ')}, and ${card.left.length - MOST_LEFT} more` : card.left.join(', ');
  const off = card.estimate_cents !== null && card.estimate_cents > 0 ? card.total_cents - card.estimate_cents : null;

  return (
    <section className={cardClass} aria-label={`After your trip to ${card.store}`} data-card="after-trip" data-trip={card.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 className="font-semibold text-life-800 dark:text-life-50">After your trip to {card.store}</h2>
        <span className="text-xs text-gray-500 dark:text-life-300">{shortDay(card.day)}</span>
      </div>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-200">Add a use-by day to each thing as you put it away.</p>

      <ul className="mt-3 divide-y divide-life-100 dark:divide-life-700">
        {card.items.map((i) => {
          const suggested = !i.use_by && i.suggested_on && days[i.id] === i.suggested_on;
          return (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-item={i.label}>
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-words text-sm text-gray-800 dark:text-life-50">{i.label}{i.cents !== null && <span className="text-gray-500 dark:text-life-300"> · {money(i.cents, sign)}</span>}</p>
                {suggested && <p className="text-xs text-gray-500 dark:text-life-300" data-suggested>Suggested. Change it if the package says.</p>}
                {!i.in_pantry && <p className="text-xs text-gray-500 dark:text-life-300">Not in the pantry.</p>}
              </div>
              <input type="date" value={days[i.id] ?? ''} onChange={(e) => setDays((d) => ({ ...d, [i.id]: e.target.value }))}
                aria-label={`Use by, ${i.label}`} className={`${inputClass} min-h-[44px] w-40 shrink-0`} data-use-by />
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || changed.length === 0} onClick={save} className={`${buttonClass} min-h-[44px]`} data-save-dates>Save dates</button>
        <button type="button" disabled={busy} onClick={close} className={`${quietButtonClass} min-h-[44px]`} data-close-card>Done</button>
        {said && <span className="text-sm text-gray-600 dark:text-life-200" role="status">{said}</span>}
      </div>

      <div className="mt-4 space-y-1 text-sm text-gray-700 dark:text-life-100" data-trip-review>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-life-600 dark:text-life-300">The trip</h3>
        <p>Got {card.items.length} of {planned} {planned === 1 ? 'thing' : 'things'} on the list.</p>
        {card.left.length > 0 && <p data-left>Still on the list: {left}.</p>}
        <p>Receipt {money(card.total_cents, sign)}.{off !== null && (off === 0 ? " The same as the list's prices." : ` That's ${money(Math.abs(off), sign)} ${off > 0 ? 'more' : 'less'} than the list's prices.`)}</p>
        {card.saved_cents > 0 && <p>Saved {money(card.saved_cents, sign)}.</p>}
        {card.budget && <p data-budget>{card.budget.name}: {money(card.budget.left_cents, sign)} left of {money(card.budget.planned_cents, sign)} this month.</p>}
      </div>

      <HowThisWorks>
        <p>A day you save also goes on that food in the pantry. If older stock there has a sooner day, the pantry keeps the sooner one.</p>
        <p>Suggested days are rough keeping times for food that rarely has a date printed, like bananas and bread.</p>
        <p>The card opens when you tap Done at a store on the grocery list, and stays until you tap Done here.</p>
      </HowThisWorks>
    </section>
  );
}

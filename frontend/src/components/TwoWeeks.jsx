import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import AiBadge from './AiBadge';
import ListLook from './ListLook';
import { StarBadges } from './RecipeStars';
import { Field, HowThisWorks, buttonClass, errorMessage, fromDateInput, inputClass, quietButtonClass, toDateInput } from './ui';
import { dateLocale } from '../lang.js';

const SHOWN = 8;
const dayWords = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' });
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return toDateInput(d); };

/**
 * "Plan 2 weeks": dinners for 14 days from what is in the pantry. Saved recipes that can be made with what is on hand,
 * best first; tap one to put it on a day. Optionally the person's own AI writes a draft. Nothing lands on the Week until
 * "Put on the Week". Gaps are only pointed out; nothing is added to the grocery list here.
 */
export default function TwoWeeks({ onPut, onGroceries }) {
  const [start, setStart] = useState(tomorrow);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState({});              // day -> { recipe_id, title, ai }
  const [picked, setPicked] = useState(null);            // the day the next recipe goes to
  const [gaps, setGaps] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [ai, setAi] = useState(null);                    // the assistant's status, or null while off
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(null);                // what the last draft was built from and who got it
  const [putting, setPutting] = useState(false);
  const [done, setDone] = useState(null);
  const [listing, setListing] = useState(false);

  const load = useCallback(() => {
    setData(null);
    axios.get('/api/kitchen/two-weeks', { params: { start } }).then(({ data: d }) => setData(d)).catch((err) => { setData({ days: [], recipes: [], soon: [], pantry_count: 0, recipe_count: 0 }); setError(errorMessage(err, "Couldn't work out the list. Try again.")); });
  }, [start]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { axios.get('/api/assistant').then(({ data: d }) => setAi(d?.enabled && d?.available ? d : null)).catch(() => setAi(null)); }, []);

  const open = useMemo(() => (data ? data.days.filter((d) => !d.taken).map((d) => d.day) : []), [data]);
  // Days that were taken when the list was made stay out of what is chosen.
  const mine = useMemo(() => Object.entries(chosen).filter(([day]) => open.includes(day)).sort(([a], [b]) => (a < b ? -1 : 1)), [chosen, open]);
  const ids = mine.map(([, c]) => c.recipe_id ?? 0).join(',');
  useEffect(() => {
    if (mine.length === 0) { setGaps(null); return; }
    axios.post('/api/kitchen/two-weeks/gaps', { recipe_ids: ids.split(',').map(Number) }).then(({ data: g }) => setGaps(g)).catch(() => setGaps(null));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = (recipe) => {
    const day = picked && open.includes(picked) && !chosen[picked] ? picked : open.find((d) => !chosen[d]);
    if (!day) { setError('Every open day has a dinner. Remove one to make room.'); return; }
    setError(''); setPicked(null);
    setChosen({ ...chosen, [day]: { recipe_id: recipe.recipe_id, title: recipe.title, ai: false } });
  };
  const remove = (day) => { const { [day]: _gone, ...rest } = chosen; setChosen(rest); };

  const write = async () => {
    setError(''); setAsking(true);
    try {
      const { data: d } = await axios.post('/api/assistant/two-weeks', { start });
      // The draft fills days that have no dinner yet. What the person chose by hand stays.
      const next = Object.fromEntries(Object.entries(chosen).filter(([, c]) => !c.ai));
      for (const one of d.draft) if (!next[one.day]) next[one.day] = { recipe_id: one.recipe_id, title: one.title, ai: true };
      setChosen(next); setSent({ to: d.to, given: d.given });
    } catch (err) { setError(errorMessage(err, "The assistant couldn't write a plan just now. Nothing was changed.")); }
    setAsking(false);
  };

  const put = async () => {
    setError(''); setPutting(true);
    try {
      const { data: r } = await axios.post('/api/kitchen/two-weeks/put', { dinners: mine.map(([day, c]) => ({ day, recipe_id: c.recipe_id, title: c.recipe_id ? null : c.title })) });
      setDone(r); setChosen({}); onPut?.(start);
    } catch (err) { setError(errorMessage(err, "Couldn't put them on the Week. Nothing was changed.")); }
    setPutting(false);
  };

  if (listing) return <ListLook start={start} days={14} onDone={onGroceries} />;
  if (done) {
    return (
      <div className="space-y-3" data-two-weeks-done>
        <p role="status" className="text-sm text-gray-800 dark:text-life-50">
          {done.added === 0 ? 'Nothing was put on the Week.' : `Put ${done.added} ${done.added === 1 ? 'dinner' : 'dinners'} on the Week.`}
          {done.skipped.length > 0 && ` Left alone, because they already had a dinner: ${done.skipped.map(dayWords).join(', ')}.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setListing(true)} className={buttonClass}>Make the grocery list</button>
          <button type="button" onClick={() => { setDone(null); load(); }} className={quietButtonClass}>Plan more</button>
        </div>
        <p className="text-xs text-gray-500 dark:text-life-300">The grocery list is made only if you tap that button, and you look it over first.</p>
      </div>
    );
  }
  if (data === null) return <p className="text-sm text-gray-500 dark:text-life-300">Looking at your pantry…</p>;

  const list = showAll ? data.recipes : data.recipes.slice(0, SHOWN);
  // Recipes and gaps come first so the list to pick from is near the top on a phone; the 14 days follow.
  const gapsBox = gaps && (
        <section className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" data-gaps aria-label="What is short">
          <p className="font-medium">Gaps</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {gaps.no_protein > 0 && <li>{gaps.no_protein} {gaps.no_protein === 1 ? 'dinner has' : 'dinners have'} no protein{gaps.from_recipes < gaps.dinners ? ` (of ${gaps.from_recipes} from saved recipes)` : ''}.</li>}
            {gaps.short.slice(0, 6).map((s) => <li key={s.name}>Short on: {s.name} ({s.recipes} {s.recipes === 1 ? 'recipe needs' : 'recipes need'} it)</li>)}
            {gaps.no_protein === 0 && gaps.short.length === 0 && <li>Nothing is short for these dinners.</li>}
          </ul>
          <p className="mt-1 text-xs">Nothing is added to your grocery list.</p>
        </section>
      );
  const recipesBox = (
<section className="space-y-2" aria-label="Recipes you can make">
        <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">Recipes you can make</h3>
        {data.soon.length > 0 && <p className="text-xs text-gray-600 dark:text-life-200" data-soon>Use soon: {data.soon.map((s) => s.name).join(', ')}.</p>}
        {data.recipes.length === 0 && <p className="text-sm text-gray-600 dark:text-life-200">{data.recipe_count === 0 ? 'No recipes yet. Add one in Recipes first.' : 'No saved recipe fits what is in your pantry yet. Add food to the pantry, or add dinners by hand on the Week.'}</p>}
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.recipe_id} data-recipe={r.recipe_id} className="rounded-lg border border-life-200 p-2 dark:border-life-700">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="break-words text-sm font-medium text-life-800 dark:text-life-50">{r.title}</p>
                  <StarBadges recipe={{ go_to: r.star === 'household', starred: r.star === 'mine' }} />
                  <p className="break-words text-xs text-gray-600 dark:text-life-200">{r.ready ? 'You have everything.' : `Short on: ${r.missing.join(', ')}.`}</p>
                  {r.uses.length > 0 && <p className="break-words text-xs text-gray-600 dark:text-life-200">Uses food to use soon: {r.uses.join(', ')}.</p>}
                </div>
                <button type="button" onClick={() => place(r)} aria-label={`Put ${r.title} on a day`} className={`${quietButtonClass} shrink-0`}>Add</button>
              </div>
            </li>
          ))}
        </ul>
        {!showAll && data.recipes.length > SHOWN && <button type="button" onClick={() => setShowAll(true)} className={quietButtonClass}>Show all {data.recipes.length}</button>}
      </section>
  );
  const aiBox = ai && (
        <section className="space-y-2 rounded-lg border border-life-200 p-3 dark:border-life-700" data-ai-plan aria-label="Write a plan with AI">
          <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">Write a plan <AiBadge /></h3>
          <p className="break-words text-sm text-gray-700 dark:text-life-100" data-ai-sends>
            Tapping Write a plan sends this to {ai.source === 'phone' ? `${ai.phone?.name ?? 'the built-in AI'} on this device` : `${ai.model || 'the default model'} at ${ai.url}`}: the days to fill, your {data.pantry_count} pantry {data.pantry_count === 1 ? 'food' : 'foods'} with amounts, the names of food to use soon, and the names of your {data.recipe_count} saved {data.recipe_count === 1 ? 'recipe' : 'recipes'}. Nothing else.{' '}
            {ai.local ? 'It stays at home.' : 'It leaves this computer.'}
          </p>
          <button type="button" onClick={write} disabled={asking || open.length === 0} className={buttonClass}>{asking ? 'Asking…' : 'Write a plan'}</button>
          {sent && (
            <details className="text-xs text-gray-600 dark:text-life-200" data-ai-given>
              <summary className="min-h-[44px] cursor-pointer py-3">What was sent to {sent.to}</summary>
              <p className="break-words">Days: {sent.given.days_to_fill.map(dayWords).join(', ')}.</p>
              <p className="break-words">Pantry: {sent.given.pantry.map((p) => (p.amount ? `${p.name} (${p.amount})` : p.name)).join(', ') || 'nothing'}.</p>
              <p className="break-words">Use soon: {sent.given.use_soon.join(', ') || 'nothing'}.</p>
              <p className="break-words">Recipes: {sent.given.saved_recipes.join(', ') || 'none'}.</p>
            </details>
          )}
        </section>
      );

  return (
    <div className="space-y-4" data-two-weeks>
      <p className="text-sm text-gray-600 dark:text-life-100">Dinners for 14 days, from what you have. Nothing goes on the Week until you tap Put on the Week.</p>
      <Field label="First day">
        <input type="date" value={start} min={toDateInput(new Date())} onChange={(e) => { if (e.target.value) { setStart(e.target.value); setChosen({}); setPicked(null); } }} className={`${inputClass} min-h-[44px]`} data-start />
      </Field>
      <HowThisWorks>
        <p>The list shows saved recipes you can make with what is in your pantry. A line counts as had when its food is there in any amount, it is marked as a staple, or, for a line with choices, one choice is there. Amounts are not compared.</p>
        <p>Best first: ready ones, then those using food that needs using soon (use-by in 5 days or less), then fewer missing foods, then your stars.</p>
        <p>"No protein" is a plain count. A dinner counts as having protein when an ingredient is meat, fish, eggs, beans, lentils or tofu. It is not health advice. Dinners that are only words are not counted.</p>
        <p>No store prices, and no check of what a store has. Days that already have a dinner are left alone.</p>
      </HowThisWorks>

      {gapsBox}
      {recipesBox}
      {aiBox}

      <section aria-label="The 14 days" data-days>
        <h3 className="mb-1 text-sm font-semibold text-life-800 dark:text-life-50">The 14 days</h3>
        {data.days.map((d) => {
          const c = chosen[d.day];
          return (
            <div key={d.day} data-day-row={d.day} className={`flex min-h-[44px] flex-wrap items-center gap-x-2 rounded-lg px-2 text-sm ${picked === d.day ? 'bg-life-100 ring-2 ring-life-500 dark:bg-life-700' : ''}`}>
              <span className="w-24 shrink-0 text-xs text-gray-500 dark:text-life-300">{dayWords(d.day)}</span>
              {d.taken ? <span className="min-w-0 flex-1 break-words text-gray-500 dark:text-life-300" data-taken>Already planned: {d.taken.title}</span>
                : c ? (
                  <>
                    <span className="min-w-0 flex-1 break-words font-medium text-life-800 dark:text-life-50" data-chosen>{c.title}{c.ai && <> <AiBadge className="ml-1" /></>}</span>
                    <button type="button" onClick={() => remove(d.day)} aria-label={`Take ${c.title} off ${dayWords(d.day)}`} className="min-h-[44px] min-w-[44px] px-2 text-sm text-gray-500 hover:text-red-600 dark:text-life-300">Remove</button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-gray-400">Open</span>
                    <button type="button" onClick={() => setPicked(picked === d.day ? null : d.day)} aria-pressed={picked === d.day} aria-label={`Use ${dayWords(d.day)} for the next dinner you add`} className="min-h-[44px] min-w-[44px] px-2 text-sm text-life-600 hover:underline dark:text-life-200">{picked === d.day ? 'Chosen' : 'Pick'}</button>
                  </>
                )}
            </div>
          );
        })}
      </section>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-2 bg-card px-1 py-2 dark:bg-life-800">
        <button type="button" onClick={put} disabled={putting || mine.length === 0} className={buttonClass} data-put>Put on the Week</button>
        <span className="text-xs text-gray-500 dark:text-life-300">{mine.length} of {open.length} open days</span>
      </div>
    </div>
  );
}

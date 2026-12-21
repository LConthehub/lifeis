import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import AiBadge from './AiBadge';
import { visibleAi } from './useAi';
import AccessNote from './AccessNote';
import ListLook from './ListLook';
import { StarBadges } from './RecipeStars';
import { Field, HowThisWorks, buttonClass, errorMessage, fromDateInput, inputClass, quietButtonClass, toDateInput } from './ui';
import { dateLocale, plural, t } from '../lang.js';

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
  const [length, setLength] = useState(14);              // 7 or 14 days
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
    axios.get('/api/kitchen/two-weeks', { params: { start, days: length } }).then(({ data: d }) => setData(d)).catch((err) => { setData({ days: [], recipes: [], soon: [], pantry_count: 0, recipe_count: 0 }); setError(errorMessage(err, t("Couldn't work out the list. Try again."))); });
  }, [start, length]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { axios.get('/api/assistant').then(({ data: d }) => setAi(visibleAi(d)?.enabled && d?.available ? d : null)).catch(() => setAi(null)); }, []);

  const open = useMemo(() => (data ? data.days.filter((d) => !d.taken).map((d) => d.day) : []), [data]);
  // Days that were taken when the list was made stay out of what is chosen.
  const mine = useMemo(() => Object.entries(chosen).filter(([day]) => open.includes(day)).sort(([a], [b]) => (a < b ? -1 : 1)), [chosen, open]);
  const ids = mine.map(([, c]) => c.recipe_id ?? 0).join(',');
  useEffect(() => {
    if (mine.length === 0) { setGaps(null); return; }
    // quiet: this only works something out as dinners are picked, so on the iPhone it never opens the trial screen. Saving the plan does.
    axios.post('/api/kitchen/two-weeks/gaps', { recipe_ids: ids.split(',').map(Number) }, { quiet: true }).then(({ data: g }) => setGaps(g)).catch(() => setGaps(null));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where a dinner goes when no day is picked. In a 2 week plan, a recipe with fresh food goes early in a shopping
  // week (its first 4 days), and one without goes late, so early days stay free for fresh food.
  const place = (recipe) => {
    const free = open.filter((d) => !chosen[d]);
    const spot = (d) => data.days.findIndex((x) => x.day === d) % 7;
    const early = (d) => spot(d) < 4;
    const want = length === 14 ? free.find((d) => (recipe.fresh.length > 0 ? early(d) : !early(d))) : undefined;
    const day = picked && open.includes(picked) && !chosen[picked] ? picked : (want ?? free[0]);
    if (!day) { setError(t('Every open day has a dinner. Remove one to make room.')); return; }
    setError(''); setPicked(null);
    setChosen({ ...chosen, [day]: { recipe_id: recipe.recipe_id, title: recipe.title, ai: false } });
  };
  const remove = (day) => { const { [day]: _gone, ...rest } = chosen; setChosen(rest); };

  const write = async () => {
    setError(''); setAsking(true);
    try {
      const { data: d } = await axios.post('/api/assistant/two-weeks', { start, days: length });
      // The draft fills days that have no dinner yet. What the person chose by hand stays.
      const next = Object.fromEntries(Object.entries(chosen).filter(([, c]) => !c.ai));
      for (const one of d.draft) if (!next[one.day]) next[one.day] = { recipe_id: one.recipe_id, title: one.title, ai: true };
      setChosen(next); setSent({ to: d.to, given: d.given });
    } catch (err) { setError(errorMessage(err, t("The assistant couldn't write a plan just now. Nothing was changed."))); }
    setAsking(false);
  };

  const put = async () => {
    setError(''); setPutting(true);
    try {
      const { data: r } = await axios.post('/api/kitchen/two-weeks/put', { dinners: mine.map(([day, c]) => ({ day, recipe_id: c.recipe_id, title: c.recipe_id ? null : c.title })) });
      // The Week opens on the first dinner put there, which may be later than the plan's first day.
      const first = mine.map(([day]) => day).sort()[0] ?? start;
      setDone(r); setChosen({}); onPut?.(first);
    } catch (err) { setError(errorMessage(err, t("Couldn't put them on the Week. Nothing was changed."))); }
    setPutting(false);
  };

  if (listing) return <ListLook start={start} days={length} trip={length === 14 ? 'first' : 'all'} onDone={onGroceries} />;
  if (done) {
    return (
      <div className="space-y-3" data-two-weeks-done>
        <p role="status" className="text-sm text-gray-800 dark:text-life-50">
          {done.added === 0 ? t('Nothing was put on the Week.') : plural(done.added, 'Put {n} dinner on the Week.', 'Put {n} dinners on the Week.')}
          {done.skipped.length > 0 && ` ${t('Left alone, because they already had a dinner: {days}.', { days: done.skipped.map(dayWords).join(', ') })}`}
        </p>
        {length === 14 && <p className="text-sm text-gray-700 dark:text-life-100" data-second-trip>{t('The first list buys fresh food for the first week only. On {day}, make the grocery list on the Week again for the fresh food.', { day: dayWords(data.days[7].day) })}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setListing(true)} className={buttonClass}>{t('Make the grocery list')}</button>
          <button type="button" onClick={() => { setDone(null); load(); }} className={quietButtonClass}>{t('Plan more')}</button>
        </div>
        <p className="text-xs text-gray-500 dark:text-life-300">{t('The grocery list is made only if you tap that button, and you look it over first.')}</p>
      </div>
    );
  }
  if (data === null) return <p className="text-sm text-gray-500 dark:text-life-300">{t('Looking at your pantry…')}</p>;

  const list = showAll ? data.recipes : data.recipes.slice(0, SHOWN);
  // Recipes and gaps come first so the list to pick from is near the top on a phone; the 14 days follow.
  const gapsBox = gaps && (
        <section className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" data-gaps aria-label={t('What is short')}>
          <p className="font-medium">{t('Gaps')}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {gaps.no_protein > 0 && <li>{gaps.from_recipes < gaps.dinners ? plural(gaps.no_protein, '{n} dinner has no protein (of {from} from saved recipes).', '{n} dinners have no protein (of {from} from saved recipes).', { from: gaps.from_recipes }) : plural(gaps.no_protein, '{n} dinner has no protein.', '{n} dinners have no protein.')}</li>}
            {gaps.short.slice(0, 6).map((s) => <li key={s.name}>{plural(s.recipes, 'Short on: {name} ({n} recipe needs it)', 'Short on: {name} ({n} recipes need it)', { name: s.name })}</li>)}
            {gaps.no_protein === 0 && gaps.short.length === 0 && <li>{t('Nothing is short for these dinners.')}</li>}
          </ul>
          <p className="mt-1 text-xs">{t('Nothing is added to your grocery list.')}</p>
        </section>
      );
  const recipesBox = (
<section className="space-y-2" aria-label={t('Recipes you can make')}>
        <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Recipes you can make')}</h3>
        {data.soon.length > 0 && <p className="text-xs text-gray-600 dark:text-life-200" data-soon>{t('Use soon: {list}.', { list: data.soon.map((s) => s.name).join(', ') })}</p>}
        {data.recipes.length === 0 && <p className="text-sm text-gray-600 dark:text-life-200">{data.recipe_count === 0 ? t('No recipes yet. Add one in Recipes first.') : t('No saved recipe fits what is in your pantry yet. Add food to the pantry, or add dinners by hand on the Week.')}</p>}
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.recipe_id} data-recipe={r.recipe_id} className="rounded-lg border border-life-200 p-2 dark:border-life-700">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="break-words text-sm font-medium text-life-800 dark:text-life-50">{r.title}</p>
                  <StarBadges recipe={{ go_to: r.star === 'household', starred: r.star === 'mine' }} />
                  <p className="break-words text-xs text-gray-600 dark:text-life-200">{r.ready ? t('You have everything.') : t('Short on: {list}.', { list: r.missing.join(', ') })}</p>
                  {r.fresh.length > 0 && <p className="break-words text-xs text-gray-600 dark:text-life-200" data-fresh>{t('Fresh: {list}.', { list: r.fresh.join(', ') })}</p>}
                  {r.uses.length > 0 && <p className="break-words text-xs text-gray-600 dark:text-life-200">{t('Uses food to use soon: {list}.', { list: r.uses.join(', ') })}</p>}
                </div>
                <button type="button" onClick={() => place(r)} aria-label={t('Put {title} on a day', { title: r.title })} className={`${quietButtonClass} shrink-0`}>{t('Add')}</button>
              </div>
            </li>
          ))}
        </ul>
        {!showAll && data.recipes.length > SHOWN && <button type="button" onClick={() => setShowAll(true)} className={quietButtonClass}>{t('Show all {n}', { n: data.recipes.length })}</button>}
      </section>
  );
  const aiBox = ai && (
        <section className="space-y-2 rounded-lg border border-life-200 p-3 dark:border-life-700" data-ai-plan aria-label={t('Write a plan with AI')}>
          <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Write a plan')} <AiBadge /></h3>
          <p className="break-words text-sm text-gray-700 dark:text-life-100" data-ai-sends>
            {t('Tapping Write a plan sends this to {to}: the days to fill, your {pantry} with amounts, the names of food to use soon, the names of your {recipes}, and which of them use fresh food. Nothing else.', {
              to: ai.source === 'phone' ? t('{name} on this device', { name: ai.phone?.name ?? t('the built-in AI') }) : t('{model} at {url}', { model: ai.model || t('the default model'), url: ai.url }),
              pantry: plural(data.pantry_count, '{n} pantry food', '{n} pantry foods'),
              recipes: plural(data.recipe_count, '{n} saved recipe', '{n} saved recipes'),
            })}{' '}
            {ai.local ? t('It stays at home.') : t('It leaves this computer.')}
          </p>
          <button type="button" onClick={write} disabled={asking || open.length === 0} className={buttonClass}>{asking ? t('Asking…') : t('Write a plan')}</button>
          {sent && (
            <details className="text-xs text-gray-600 dark:text-life-200" data-ai-given>
              <summary className="min-h-[44px] cursor-pointer py-3">{t('What was sent to {to}', { to: sent.to })}</summary>
              <p className="break-words">{t('Days: {list}.', { list: sent.given.days_to_fill.map(dayWords).join(', ') })}</p>
              <p className="break-words">{t('Pantry: {list}.', { list: sent.given.pantry.map((p) => (p.amount ? `${p.name} (${p.amount})` : p.name)).join(', ') || t('nothing') })}</p>
              <p className="break-words">{t('Use soon: {list}.', { list: sent.given.use_soon.join(', ') || t('nothing') })}</p>
              <p className="break-words">{t('Recipes: {list}.', { list: sent.given.saved_recipes.join(', ') || t('none') })}</p>
              <p className="break-words">{t('Use fresh food: {list}.', { list: (sent.given.fresh_recipes ?? []).join(', ') || t('none') })}</p>
            </details>
          )}
        </section>
      );

  return (
    <div className="space-y-4" data-two-weeks>
      <AccessNote show kitchen pathname="two-weeks" />
      <p className="text-sm text-gray-600 dark:text-life-100">{t('Dinners from what you have. Nothing goes on the Week until you tap Put on the Week.')}</p>
      <div className="flex gap-2" role="group" aria-label={t('How long')} data-length>
        {[[7, t('1 week')], [14, t('2 weeks')]].map(([n, label]) => (
          <button key={n} type="button" aria-pressed={length === n} onClick={() => { if (length !== n) { setLength(n); setChosen({}); setPicked(null); } }}
            className={`${length === n ? buttonClass : quietButtonClass} min-h-[44px]`}>{label}</button>
        ))}
      </div>
      <Field label={t('First day')}>
        <input type="date" value={start} min={toDateInput(new Date())} onChange={(e) => { if (e.target.value) { setStart(e.target.value); setChosen({}); setPicked(null); } }} className={`${inputClass} min-h-[44px]`} data-start />
      </Field>
      <HowThisWorks>
        <p>{t('The list shows saved recipes you can make with what is in your pantry. A line counts as had when its food is there in any amount, it is marked as a staple, or, for a line with choices, one choice is there. Amounts are not compared.')}</p>
        <p>{t('Best first: ready ones, then those using food that needs using soon (use-by in 5 days or less), then fewer missing foods, then your stars.')}</p>
        <p>{t('"No protein" is a plain count. A dinner counts as having protein when an ingredient is meat, fish, eggs, beans, lentils or tofu. It is not health advice. Dinners that are only words are not counted.')}</p>
        <p>{t('Fresh food spoils within about a week (lettuce, berries, bread). In a 2 week plan, dinners with fresh food go in the first days of each week, and the first grocery list buys fresh food for the first week only.')}</p>
        <p>{t('No store prices, and no check of what a store has. Days that already have a dinner are left alone.')}</p>
      </HowThisWorks>

      {gapsBox}
      {recipesBox}
      {aiBox}

      <section aria-label={t('The days')} data-days>
        <h3 className="mb-1 text-sm font-semibold text-life-800 dark:text-life-50">{length === 7 ? t('The 7 days') : t('The 14 days')}</h3>
        {data.days.map((d, i) => {
          const c = chosen[d.day];
          return (
            <div key={d.day} className="contents">
            {i === 7 && <p className="mt-2 border-t border-life-200 pt-2 text-xs font-medium text-life-700 dark:border-life-700 dark:text-life-200" data-trip-two>{t('Second week: shop for fresh food')}</p>}
            <div data-day-row={d.day} className={`flex min-h-[44px] flex-wrap items-center gap-x-2 rounded-lg px-2 text-sm ${picked === d.day ? 'bg-life-100 ring-2 ring-life-500 dark:bg-life-700' : ''}`}>
              <span className="w-24 shrink-0 text-xs text-gray-500 dark:text-life-300">{dayWords(d.day)}</span>
              {d.taken ? <span className="min-w-0 flex-1 break-words text-gray-500 dark:text-life-300" data-taken>{t('Already planned: {title}', { title: d.taken.title })}</span>
                : c ? (
                  <>
                    <span className="min-w-0 flex-1 break-words font-medium text-life-800 dark:text-life-50" data-chosen>{c.title}{!c.recipe_id && <span className="block text-xs font-normal text-gray-500 dark:text-life-300" data-idea>{t('Idea, not a saved recipe')}</span>}</span>
                    <button type="button" onClick={() => remove(d.day)} aria-label={t('Take {title} off {day}', { title: c.title, day: dayWords(d.day) })} className="min-h-[44px] min-w-[44px] px-2 text-sm text-gray-500 hover:text-red-600 dark:text-life-300">{t('Remove')}</button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-gray-400">{t('Open')}</span>
                    <button type="button" onClick={() => setPicked(picked === d.day ? null : d.day)} aria-pressed={picked === d.day} aria-label={t('Use {day} for the next dinner you add', { day: dayWords(d.day) })} className="min-h-[44px] min-w-[44px] px-2 text-sm text-life-600 hover:underline dark:text-life-200">{picked === d.day ? t('Chosen') : t('Pick')}</button>
                  </>
                )}
            </div>
            </div>
          );
        })}
      </section>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-2 bg-card px-1 py-2 dark:bg-life-800">
        <button type="button" onClick={put} disabled={putting || mine.length === 0} className={buttonClass} data-put>{t('Put on the Week')}</button>
        <span className="text-xs text-gray-500 dark:text-life-300">{t('{n} of {total} open days', { n: mine.length, total: open.length })}</span>
      </div>
    </div>
  );
}

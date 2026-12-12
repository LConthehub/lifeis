import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { StepTimer } from './CookTimers';
import UnlockButtons from './UnlockButtons';
import { t } from '../lang.js';

/**
 * One dish on the cooking screen, in its two layouts, and the small form that fixes a step's amounts.
 *
 * "One big step": the open step in large type, the amounts it uses under it, the whole ingredient list beside it (above it on a
 * tablet held upright; one tap away on a phone). The buttons are in a footer that never moves: only the step's words scroll. The
 * words of the recipe do nothing when touched here.
 * "All steps": every step beside the ingredients, with a large box to tick on each, as the cooking view always looked.
 *
 * `act` holds what the buttons do (the cooking screen owns the dish, keeps its place and the undo).
 */

const boxClass = (done) => `flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 text-xl font-bold ${done ? 'border-life-600 bg-life-600 text-white' : 'border-life-400 text-transparent dark:border-life-300'}`;
const quiet = 'min-h-[48px] rounded-2xl border-2 border-life-500 px-3 text-base font-semibold text-life-700 disabled:opacity-40 dark:border-life-300 dark:text-life-100';
// The bottom pills: 48px tall, and at least 7rem wide so three wrap to a second line on a narrow phone instead of crowding.
const smallClass = 'min-h-[48px] min-w-[7rem] flex-1 rounded-full border-2 border-life-500 px-3 text-sm font-semibold text-life-700 dark:border-life-300 dark:text-life-100';

/** The steps that are not headings, and where the open one is among them. */
export function stepsOf(dish) {
  const real = (dish.data?.steps ?? []).filter((s) => !s.is_heading);
  const at = Math.max(0, real.findIndex((s) => s.position === dish.step));
  return { real, at, cur: real[at] ?? null };
}
const headingBefore = (steps, position) => {
  for (let i = position - 1; i >= 0; i -= 1) if (steps[i]?.is_heading) return steps[i].text;
  return '';
};
const timerMinutes = (dish, position) => dish.recipe?.steps?.[position]?.timer_minutes ?? null;

function IngredientsOne({ dish, used, act }) {
  const ticked = new Set(dish.ci);
  return (
    <ul className="space-y-1">
      {dish.recipe.ingredients.map((l, i) => (l.is_heading
        ? <li key={`h${l.id}`} className="px-1 pt-3 text-sm font-semibold uppercase tracking-wide text-life-600 dark:text-life-300">{l.text}</li>
        : (
          <li key={`i${l.id}`} data-used={used.has(i) ? '1' : undefined}
            className={`flex items-start gap-2 rounded-xl px-1 ${used.has(i) ? 'bg-honey-100 dark:bg-honey-700' : ''}`}>
            <button type="button" role="checkbox" aria-checked={ticked.has(i)} aria-label={l.text} onClick={() => act.toggleIngredient(i)}
              className="flex h-11 w-11 shrink-0 items-center justify-center">
              <span aria-hidden="true" className={boxClass(ticked.has(i))}><Icon of="done" size={22} /></span>
            </button>
            <span className={`min-w-0 flex-1 break-words py-2 text-lg leading-snug text-gray-900 dark:text-life-50 ${ticked.has(i) ? 'line-through opacity-50' : ''}`}>
              {l.text}{l.scaled && <span className="ml-2 whitespace-nowrap rounded bg-honey-100 px-1.5 text-base text-honey-700">{l.scaled}</span>}
            </span>
          </li>
        )))}
    </ul>
  );
}

export function OneStep({ dish, adult, cook, act, showIng, undoReady }) {
  const { real, at, cur } = stepsOf(dish);
  const used = new Set((cur?.uses ?? []).map((u) => u.line).filter((n) => n !== null));
  const differs = dish.servings && dish.data?.recipe_servings && dish.servings !== dish.data.recipe_servings;
  const last = at >= real.length - 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col md:portrait:flex-col md:landscape:flex-row">
      <aside aria-label={t('Ingredients')} className={`${showIng ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col md:flex md:flex-none md:landscape:order-2 md:landscape:w-[38%] md:landscape:border-l md:portrait:max-h-[32vh] md:portrait:border-b border-life-200 px-4 pt-3 dark:border-life-600`}>
        <div className="mb-1 flex items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold text-life-700 dark:text-life-200">
            {t('Ingredients')}{dish.servings ? <span className="ml-2 text-sm font-normal text-gray-600 dark:text-life-200">{t('for {n}', { n: dish.servings })}</span> : null}
          </h2>
          <button type="button" onClick={() => act.setShowIng(false)} className={`${smallClass} !min-w-0 !flex-none px-4 md:hidden`}>{t('Hide ingredients')}</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-3"><IngredientsOne dish={dish} used={used} act={act} /></div>
      </aside>
      <div className={`${showIng ? 'hidden md:flex' : 'flex'} min-h-0 min-w-0 flex-1 flex-col`}>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" data-step-area>
          <h1 className="break-words text-sm font-semibold text-life-700 dark:text-life-200">{dish.title}</h1>
          {cur ? (
            <>
              <p className="text-sm text-gray-600 dark:text-life-200" data-step-count>{t('Step {n} of {total}', { n: at + 1, total: real.length })}</p>
              {headingBefore(dish.data.steps, cur.position) && <p className="mt-2 text-sm font-semibold uppercase tracking-wide text-life-600 dark:text-life-300">{headingBefore(dish.data.steps, cur.position)}</p>}
              <p className="mt-2 whitespace-pre-wrap break-words text-3xl leading-snug text-gray-900 dark:text-life-50 md:text-4xl" data-step-text>{cur.text}</p>
              {cur.uses.length > 0 && (
                <div className="mt-4 rounded-2xl bg-honey-100 px-4 py-3 text-gray-900 dark:bg-honey-700 dark:text-white" data-uses>
                  <ul className="space-y-1 text-xl">{cur.uses.map((u) => <li key={`${u.line}-${u.name}`}>{u.text}</li>)}</ul>
                  <p className="mt-2 text-sm">{t('These are the recipe’s full amounts.')}</p>
                </div>
              )}
              {cur.fixed && <p className="mt-2 text-sm text-gray-600 dark:text-life-200">{t('The amounts here are your fix.')}</p>}
              {differs && <p className="mt-2 text-sm text-gray-600 dark:text-life-200" data-servings-line>{t('Numbers written inside a step’s words are not changed.')}</p>}
              {last && <p className="mt-3 text-base text-gray-700 dark:text-life-100">{t('That is the last step.')}</p>}
            </>
          ) : <p className="mt-3 text-lg text-gray-700 dark:text-life-100">{t('This recipe has no steps.')}</p>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-life-200 px-4 pb-4 pt-3 dark:border-life-600" data-footer>
          <button type="button" onClick={act.next} disabled={!cur || last}
            className="min-h-[72px] w-full rounded-2xl bg-gradient-to-br from-life-500 to-life-700 px-4 text-2xl font-bold text-white shadow-md disabled:opacity-40 md:min-h-[96px] md:text-3xl">{t('Next step')}</button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={act.back} disabled={at <= 0} className={quiet}>{t('Back')}</button>
            <button type="button" onClick={act.undo} disabled={!undoReady} tabIndex={undoReady ? 0 : -1} aria-hidden={undoReady ? undefined : 'true'}
              className={`${quiet} ${undoReady ? '' : 'invisible'}`}>{t('Undo')}</button>
          </div>
          <div className="min-h-[44px]">
            {cur && <StepTimer step={{ timer_minutes: timerMinutes(dish, cur.position) }} name={cur.text} cook={cook} recipeId={dish.id} bare />}
          </div>
          <div className="flex flex-wrap gap-2">
            {!showIng && <button type="button" onClick={() => act.setShowIng(true)} className={`${smallClass} md:hidden`}>{t('Ingredients')}</button>}
            {adult && cur && <button type="button" onClick={act.openFix} className={smallClass}>{t('Fix amounts')}</button>}
            <button type="button" onClick={act.finish} className={smallClass}>{t('Done cooking')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AllSteps({ dish, adult, cook, act }) {
  const body = useRef(null);
  const ticked = new Set(dish.ci);
  const doneSteps = new Set(dish.cs);
  const steps = dish.data?.steps ?? [];
  const real = steps.filter((s) => !s.is_heading);
  const differs = dish.servings && dish.data?.recipe_servings && dish.servings !== dish.data.recipe_servings;
  const row = (key, done, onTap, children, after) => (
    <li key={key} data-key={key}>
      <button type="button" role="checkbox" aria-checked={done} onClick={onTap}
        className={`flex min-h-[64px] w-full items-start gap-4 rounded-2xl px-3 py-3 text-left transition-opacity hover:bg-life-50 dark:hover:bg-life-700 ${done ? 'opacity-40' : ''}`}>
        <span aria-hidden="true" className={`mt-0.5 ${boxClass(done)}`}><Icon of="done" size={22} /></span>
        <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words text-xl leading-snug text-gray-900 dark:text-life-50 ${done ? 'line-through' : ''}`}>
          {children}
        </span>
      </button>
      {after}
    </li>
  );
  const tick = (position) => {
    const turningOn = !doneSteps.has(position);
    act.toggleStep(position);
    if (turningOn) {
      // Bring the next step that is not done yet to the middle of the screen.
      const here = real.findIndex((s) => s.position === position);
      const next = real.slice(here + 1).find((s) => !doneSteps.has(s.position) && s.position !== position);
      if (next) requestAnimationFrame(() => body.current?.querySelector(`[data-key="s${next.position}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    }
  };
  let n = 0;
  return (
    <div ref={body} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-all-steps>
      <div className="mx-auto max-w-2xl gap-8 px-4 pb-6 pt-3 md:landscape:grid md:landscape:max-w-6xl md:landscape:grid-cols-[2fr_3fr]">
        <div className="space-y-4">
          <h1 className="break-words text-2xl font-semibold text-life-800 dark:text-life-50">{dish.title}</h1>
          <section aria-label={t('Ingredients')}>
            <h2 className="mb-1 text-lg font-semibold text-life-700 dark:text-life-200">
              {t('Ingredients')}{dish.servings ? <span className="ml-2 text-sm font-normal text-gray-600 dark:text-life-200">{t('for {n}', { n: dish.servings })}</span> : null}
            </h2>
            <ul className="space-y-1">
              {dish.recipe.ingredients.map((l, i) => (l.is_heading
                ? <li key={`h${l.id}`} className="px-3 pt-3 text-sm font-semibold uppercase tracking-wide text-life-600 dark:text-life-300">{l.text}</li>
                : row(`i${i}`, ticked.has(i), () => act.toggleIngredient(i), <>{l.text}{l.scaled && <span className="ml-2 whitespace-nowrap rounded bg-honey-100 px-1.5 text-base text-honey-700">{l.scaled}</span>}</>)))}
            </ul>
          </section>
        </div>
        <section aria-label={t('Method')} className="mt-6 md:landscape:mt-0">
          <h2 className="mb-1 text-lg font-semibold text-life-700 dark:text-life-200">{t('Method')}</h2>
          <p className="mb-1 px-3 text-sm text-gray-600 dark:text-life-200">{t('The amounts under a step are the recipe’s full amounts.')}</p>
          {differs && <p className="mb-1 px-3 text-sm text-gray-600 dark:text-life-200" data-servings-line>{t('Numbers written inside a step’s words are not changed.')}</p>}
          <ol className="space-y-1">
            {steps.map((s) => (s.is_heading
              ? <li key={`h${s.position}`} className="px-3 pt-3 text-sm font-semibold uppercase tracking-wide text-life-600 dark:text-life-300">{s.text}</li>
              : row(`s${s.position}`, doneSteps.has(s.position), () => tick(s.position),
                <><span className="mr-2 font-semibold text-life-600 dark:text-life-300">{++n}.</span>{s.text}</>,
                <>
                  {s.uses.length > 0 && <p className="px-3 pl-16 pb-1 text-base text-gray-700 dark:text-life-100" data-uses>{s.uses.map((u) => u.text).join('. ')}</p>}
                  <StepTimer step={{ timer_minutes: timerMinutes(dish, s.position) }} name={s.text} cook={cook} recipeId={dish.id} />
                </>)))}
          </ol>
        </section>
      </div>
    </div>
  );
}

// ---------- fixing a step's amounts ----------

const UNITS = /^(cups?|c|tbsp|tbs|tablespoons?|tsp|teaspoons?|g|grams?|kg|ml|l|oz|lbs?|pounds?|ounces?|cloves?|cans?|tins?|jars?|pinch(?:es)?|dash(?:es)?|quarts?|pints?|gallons?|fl oz)\b\.?\s*/i;
/** The ingredient's name out of a line like "2 tbsp butter, softened". Only for the label of a fix. */
export function nameOf(text) {
  const bare = text.replace(/^[\d\s/.¼-¾⅐-⅞–-]+(?:\([^)]*\)\s*)?/, '').replace(UNITS, '').replace(/,.*$/, '').trim();
  const name = bare || text.trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function FixAmounts({ dish, step, onSave, onClear, onClose, ended = false, price = '' }) {
  const lines = dish.recipe.ingredients.map((l, index) => ({ l, index })).filter(({ l }) => !l.is_heading);
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const [rows, setRows] = useState(() => lines.map(({ l, index }) => {
    const name = nameOf(l.text);
    const use = step.uses.find((u) => u.line === index || same(u.name, name));
    return { index, text: l.text, name: use?.name ?? name, on: Boolean(use), amount: use?.amount ?? '' };
  }));
  const extras = step.uses.filter((u) => u.from === 'fix' && !lines.some(({ l, index }) => u.line === index || same(u.name, nameOf(l.text))));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  const set = (i, patch) => setRows((before) => before.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const go = async (what) => {
    setBusy(true); setProblem('');
    const said = await what();
    setBusy(false);
    if (said) setProblem(said);
  };
  const save = () => go(() => onSave([
    ...rows.filter((r) => r.on).map((r) => ({ name: r.name, ...(r.amount.trim() ? { amount: r.amount.trim() } : {}) })),
    ...extras.map((u) => ({ name: u.name, ...(u.amount ? { amount: u.amount } : {}) })),
  ]));
  return (
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" data-fix>
      <div role="group" aria-label={t('Fix amounts for this step')} className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-card p-4 text-gray-900 shadow-xl dark:bg-life-800 dark:text-life-50 sm:max-w-lg sm:rounded-2xl">
        <h2 className="text-lg font-semibold text-life-800 dark:text-life-50">{t('Fix amounts')}</h2>
        <p className="mt-1 break-words text-sm text-gray-700 dark:text-life-100">{step.text}</p>
        <p className="mt-2 text-sm text-gray-600 dark:text-life-200">{t('Check what this step uses. Add an amount if you like. Everyone who cooks this recipe sees it.')}</p>
        {ended && (
          <div role="note" data-fix-ended className="mt-3 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">
            <p>{t("The free trial has ended, so fixes can't be saved. Unlock Life Is to change them.")}</p>
            <UnlockButtons price={price} />
          </div>
        )}
        <ul className="mt-3 space-y-2">
          {rows.map((r, i) => (
            <li key={r.index} className="rounded-xl border border-life-200 px-3 py-2 dark:border-life-600">
              <label className="flex min-h-[44px] items-center gap-3 text-base">
                <input ref={i === 0 ? first : null} type="checkbox" disabled={ended} checked={r.on} onChange={(e) => set(i, { on: e.target.checked })} className="h-6 w-6 shrink-0 accent-life-600" />
                <span className="min-w-0 break-words">{r.text}</span>
              </label>
              {r.on && <input value={r.amount} disabled={ended} onChange={(e) => set(i, { amount: e.target.value })} maxLength={80} aria-label={t('Amount for {text}', { text: r.text })} placeholder={t('Amount (optional)')}
                className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-life-300 bg-card px-3 text-base text-gray-900 dark:border-life-500 dark:bg-life-900 dark:text-life-50" />}
            </li>
          ))}
        </ul>
        {problem && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{problem}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busy || ended} onClick={save} className="min-h-[48px] rounded-full bg-life-700 px-6 text-base font-semibold text-white disabled:opacity-50">{t('Save fix')}</button>
          {step.fixed && <button type="button" disabled={busy || ended} onClick={() => go(onClear)} className="min-h-[48px] rounded-full border-2 border-life-500 px-5 text-base font-semibold text-life-700 dark:border-life-300 dark:text-life-100">{t('Clear my fix')}</button>}
          <button type="button" onClick={onClose} className="min-h-[48px] rounded-full px-5 text-base font-semibold text-life-700 underline dark:text-life-100">{t('Never mind')}</button>
        </div>
      </div>
    </div>
  );
}

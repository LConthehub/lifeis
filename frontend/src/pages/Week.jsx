import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { CopyWeek, Templates, copiedMessage, mondayOf } from '../components/WeekTools';
import { MealPrep } from '../components/PrepSteps';
import { useSignInKind } from '../components/signInKind';
import { RecipePicker } from '../components/ListPicker';
import { StarBadges } from '../components/RecipeStars';
import ListLook from '../components/ListLook';
import CookLook from '../components/CookLook';
import { MealWeekSheet, clockWords } from '../print/FilledSheets';
import { PrintMenu } from '../print/PrintFrame';
import CookingView from '../components/CookingView';
import { COOKED } from '../components/QuickButtons';
import TwoWeeks from '../components/TwoWeeks';
import { useFeatureGate } from '../components/PaidGate';
import { LeftoverAsk } from '../components/Leftovers';
import { MoveDayPicker, draggableClass, useDragToDay } from '../components/DragToDay';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput, fromDateInput, WeekNav, MoreTools } from '../components/ui';
import { dateLocale, plural, t } from '../lang.js';
import { saidAmount } from '../saidThings.js';
import { LineFlags, RecipeFound, useFlaggedRecipes, useMealFlags } from '../components/Allergies';
import { DinnerVote, cardsOffered } from '../components/SendCard';
import AskReminder, { askReminder } from '../components/AskReminder';
import AskMyApp from '../components/AskMyApp';
import { useAi } from '../components/useAi';
import NoteText from '../components/NoteText';

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** What a planned meal is called on the week: Any time, one of the person's own names, or the built-in meal. */
const mealLabel = (m) => (m.any_time ? t('Any time') : m.meal_name || t(cap(m.meal)));

function startOfWeek(d) {
  const day = new Date(d);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));    // weeks start on Monday
  return day;
}

/** The week's meals, a day at a time, and the button that turns them into a grocery list. */
export default function Week() {
  const [start, setStart] = useState(() => startOfWeek(new Date()));
  const [meals, setMeals] = useState(null);
  const mealFlags = useMealFlags(meals);
  const flaggedRecipes = useFlaggedRecipes();
  const [adding, setAdding] = useState(null);
  const gate = useFeatureGate();
  const [tool, setTool] = useState(null);                  // 'copy', 'templates', 'list', 'names', 'plan' or 'app'
  // A kid looks at the week and does not change it, so the controls that change meal names and meals are not shown to them.
  const adult = useSignInKind() === 'adult';
  const ai = useAi();
  const [names, setNames] = useState([]);                  // the four meals and the person's own meal names
  const [changing, setChanging] = useState(null);          // the planned meal being changed
  const [message, setMessage] = useState('');
  // The grocery list as it stands, for the printed sheet that has it beside the meals.
  const [groceries, setGroceries] = useState([]);
  // Meals whose recipes need more of a pan or dish than there is.
  const [short, setShort] = useState([]);
  // Prep still to come for these meals ("Thaw the chicken: tonight 8 pm"), and the meal whose prep is being changed.
  const [prepList, setPrepList] = useState([]);
  const [prepFor, setPrepFor] = useState(null);
  // The meal being cooked: one dish for each recipe on it, each remembering the meal it came from.
  const [cookingMeal, setCookingMeal] = useState(null);
  const navigate = useNavigate();
  const startText = toDateInput(start);
  const load = useCallback(() => {
    axios.get('/api/kitchen/plan', { params: { start: startText, days: 7 } }).then(({ data }) => setMeals(data)).catch(() => setMeals([]));
    axios.get('/api/kitchen/equipment', { params: { start: startText, days: 7 } }).then(({ data }) => setShort(data)).catch(() => setShort([]));
    axios.get('/api/kitchen/grocery').then(({ data }) => setGroceries(data.filter((g) => !g.done))).catch(() => setGroceries([]));
    axios.get('/api/prep/coming', { params: { meals_from: startText, days: 7 } }).then(({ data }) => setPrepList(data)).catch(() => setPrepList([]));
  }, [startText]);
  useEffect(() => { load(); window.addEventListener(COOKED, load); return () => window.removeEventListener(COOKED, load); }, [load]);
  // Calories and protein for one serving of each recipe on the week, worked out from its ingredients (part of the unlock).
  const [numbers, setNumbers] = useState({});
  const recipeIds = [...new Set((meals ?? []).map((m) => m.recipe_id).filter(Boolean))].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!recipeIds || gate.ended) { setNumbers({}); return; }
    axios.get('/api/kitchen/nutrition/recipes', { params: { ids: recipeIds } }).then(({ data }) => setNumbers(data)).catch(() => setNumbers({}));
  }, [recipeIds, gate.ended]);
  const loadNames = useCallback(() => axios.get('/api/kitchen/meal-names').then(({ data }) => setNames(data)).catch(() => {}), []);
  useEffect(() => { loadNames(); }, [loadNames]);
  const move = (days) => { const d = new Date(start); d.setDate(d.getDate() + days); setStart(d); };
  const days = [...Array(7)].map((_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const today = toDateInput(new Date());
  // This week starts with today, and the days already gone by come after the rest. Any other week is Monday to Sunday.
  const gone = startText === toDateInput(startOfWeek(new Date())) ? days.filter((d) => toDateInput(d) < today) : [];
  const ahead = days.filter((d) => !gone.includes(d));
  // Cooking is looked over first (CookLook). What came out is kept until the next thing happens, so it can be put back.
  const [cooking, setCooking] = useState(null);            // the meal being looked over
  const [cookTarget, setCookTarget] = useState(null);
  const [undo, setUndo] = useState(null);                  // { meal_id, taken }
  const [askFor, setAskFor] = useState(null);                // the recipe just cooked, for "Save leftovers"
  const cooked = (m) => { setCookTarget({ meal_id: m.id }); setCooking(m); };
  const cookDone = (data) => {
    const taken = data.taken.length;
    const said = `${taken === 0 ? t('Marked as cooked. Nothing came out of the pantry.') : plural(taken, 'Marked as cooked. {n} thing came out of the pantry.', 'Marked as cooked. {n} things came out of the pantry.')}${data.check_by_hand.length ? ` ${t('Check these by hand: {list}.', { list: data.check_by_hand.join(', ') })}` : ''}`;
    setMessage(said);
    setUndo({ meal_id: cooking.id, taken: data.taken, said });
    setAskFor(cooking.recipe_id ? { key: Date.now(), id: cooking.recipe_id, title: cooking.recipe_title } : null);
    setCooking(null);
    load();
  };
  const undoCook = async () => {
    try {
      const { data } = await axios.post('/api/kitchen/cook/undo', { meal_id: undo.meal_id, taken: undo.taken });
      setMessage(data.not_put_back.length ? t('Put back, except {list}. Change those by hand.', { list: data.not_put_back.join(', ') }) : t('Put back. The meal is not marked as cooked.'));
    } catch (err) { setMessage(errorMessage(err, t("Couldn't put it back"))); }
    setUndo(null);
    load();
  };
  // A planned leftover that was eaten: the meal is cooked, and the leftover is closed as eaten.
  const ate = async (m) => {
    try {
      await axios.post(`/api/kitchen/plan/${m.id}/cooked`);
      const said = t('Ate it: {title}.', { title: m.title });
      setAskFor(null); setUndo({ meal_id: m.id, taken: [], said }); setMessage(said);
    } catch (err) { setMessage(errorMessage(err, t("Couldn't save that. Try again."))); }
    load();
  };
  // Moving a meal to another day: by dragging it, or with its Move button. Only the day changes (the meal, servings and note stay).
  const [moving, setMoving] = useState(null);          // the meal whose Move picker is open
  const [movedBack, setMovedBack] = useState(null);    // { id, day, said }: what Undo puts back
  const dayWords = (key, style = 'long') => fromDateInput(key).toLocaleDateString(dateLocale(), { weekday: style, month: 'short', day: 'numeric' });
  const moveMeal = async (m, to) => {
    setMoving(null);
    try {
      await axios.put(`/api/kitchen/plan/${m.id}`, { day: to });
      const said = t('Moved {title} to {day}.', { title: m.recipe_title || m.title, day: dayWords(to) });
      setUndo(null); setAskFor(null); setMovedBack({ id: m.id, day: m.day, said }); setMessage(said);
    } catch (err) { setMovedBack(null); setMessage(errorMessage(err, t("Couldn't move it. It is still on its day."))); }
    load();
  };
  const undoMove = async () => {
    const back = movedBack;
    setMovedBack(null);
    try { await axios.put(`/api/kitchen/plan/${back.id}`, { day: back.day }); setMessage(t('Put back on {day}.', { day: dayWords(back.day) })); } catch (err) { setMessage(errorMessage(err, t("Couldn't put it back"))); }
    load();
  };
  const drag = useDragToDay((id, from, to) => { const m = (meals || []).find((x) => x.id === id); if (m) moveMeal(m, to); });
  const canMove = (m) => adult && !m.cooked_on;
  const remove = async (m) => { await axios.delete(`/api/kitchen/plan/${m.id}`).catch(() => {}); load(); };
  // A copy or a template used: say what happened, and show the week it went to.
  const copied = (said, target) => { setTool(null); setMessage(said); setStart(mondayOf(target)); load(); };
  const copyLast = async () => {
    const from = new Date(start); from.setDate(from.getDate() - 7);
    try {
      const { data } = await axios.post('/api/kitchen/plan/copy', { from: toDateInput(from), to: startText });
      setMessage(data.added === 0 && data.already === 0 ? t('Last week has nothing planned, so there was nothing to copy.') : copiedMessage(data, start));
      load();
    } catch (err) { setMessage(errorMessage(err, t("Couldn't copy last week"))); }
  };
  // The list is looked over first (ListLook), then made from what was decided there.
  const shop = () => setTool('list');
  const listMade = (data) => navigate('/groceries', { state: { check: data.check, added: data.added } });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('The week')}</h1>
        {adult && <button type="button" onClick={() => setTool('plan')} className={quietButtonClass} data-plan-two-weeks>{t('Plan 2 weeks')}</button>}
        <button type="button" onClick={shop} className={buttonClass}>{t('Make the grocery list')}</button>
      </div>
      <AskReminder />
      {/* One row of controls, so the meals show sooner: the week, then More for copying, templates, meal names and printing. */}
      <div className="flex flex-wrap items-center gap-2">
        <WeekNav onBefore={() => move(-7)} onNow={() => setStart(startOfWeek(new Date()))} onAfter={() => move(7)} />
        <MoreTools>
          <button type="button" onClick={copyLast} className={`${quietButtonClass} min-h-[44px]`}>{t('Copy last week')}</button>
          <button type="button" onClick={() => setTool('copy')} className={`${quietButtonClass} min-h-[44px]`}>{t('Copy this week to…')}</button>
          <button type="button" onClick={() => setTool('templates')} className={`${quietButtonClass} min-h-[44px]`}>{t('Templates')}</button>
          {adult && <button type="button" onClick={() => setTool('names')} className={`${quietButtonClass} min-h-[44px]`}>{t('Meal names')}</button>}
          {cardsOffered() && <button type="button" onClick={() => setTool('vote')} className={`${quietButtonClass} min-h-[44px]`} data-dinner-vote-open>{t('Dinner vote')}</button>}
          {adult && ai.canShow && <button type="button" onClick={() => setTool('app')} className={quietButtonClass} data-dinners-from-app>{t('Dinners from my AI app')}</button>}
          <PrintMenu inline ways={[['meals', t('Print meals and groceries')]]} onPrint={gate.run(t('Printing the week'), () => setTimeout(() => window.print(), 60))}>
            <p className="text-sm text-gray-600 dark:text-life-100">{t('One letter page: the week\'s meals with the grocery list beside them, a box to check on each grocery line. Too many lines show "and 4 more". Empty parts are blank lines to write on.')}</p>
          </PrintMenu>
        </MoreTools>
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">{t("The grocery list is what these meals need, for the servings you planned, minus what's in your pantry.")}</p>
      {message && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-100">
          <span className="min-w-0 flex-1">{message}</span>
          {movedBack && movedBack.said === message && <button type="button" onClick={undoMove} className="min-h-[44px] px-2 font-medium underline">{t('Undo')}</button>}
          {undo && undo.said === message && <button type="button" onClick={undoCook} className="min-h-[44px] px-2 font-medium underline">{t('Undo')}</button>}
          {askFor && undo && undo.said === message && <LeftoverAsk key={askFor.key} recipe={{ id: askFor.id, title: askFor.title }} onSaved={() => { setAskFor(null); setUndo(null); setMessage(t('Leftovers saved.')); }} />}
        </p>
      )}
      {short.length > 0 && (
        <div className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">
          <p className="font-medium">{t('Not enough to cook these at once:')}</p>
          <ul className="mt-1 space-y-0.5">
            {short.map((s) => (
              <li key={`${s.day}-${s.meal}-${s.label}`}>
                {s.have === null
                  ? t("{day} {meal}: {need} × {label}, which isn't in your things ({recipes})", { day: fromDateInput(s.day).toLocaleDateString(dateLocale(), { weekday: 'long' }), meal: t(s.meal), need: saidAmount(s.need), label: s.label, recipes: s.recipes.join(', ') })
                  : t('{day} {meal}: {need} × {label}, and you have {have} ({recipes})', { day: fromDateInput(s.day).toLocaleDateString(dateLocale(), { weekday: 'long' }), meal: t(s.meal), need: saidAmount(s.need), label: s.label, have: saidAmount(s.have), recipes: s.recipes.join(', ') })}
              </li>
            ))}
          </ul>
        </div>
      )}
      {[ahead, gone].map((part) => part.length > 0 && (
      <div key={part === gone ? 'gone' : 'ahead'} className="space-y-3">
      {part === gone && (
        <>
          <button type="button" onClick={() => move(7)} className={quietButtonClass} data-next-week>{t('Next week')} <span aria-hidden="true">→</span></button>
          <h2 className="pt-2 text-sm font-semibold text-life-800 dark:text-life-50" data-earlier>{t('Earlier this week')}</h2>
        </>
      )}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {part.map((d) => {
          const key = toDateInput(d);
          const todays = (meals || []).filter((m) => m.day === key);
          return (
            <section key={key} data-day={key} className={`${cardClass} ${drag.over === key && drag.from !== key ? 'ring-4 ring-life-600 bg-life-50 dark:bg-life-700' : key === today ? 'ring-2 ring-life-400' : ''}`}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold text-life-800 dark:text-life-50">{d.toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
                <button type="button" onClick={() => setAdding(key)} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add')}</button>
              </div>
              {todays.length === 0 ? <p className="text-xs text-gray-400">{t('Nothing planned.')}</p> : (
                <ul className="space-y-2">
                  {todays.map((m) => (
                    <li key={m.id} {...(canMove(m) ? drag.grab(m.id, m.recipe_title || m.title, key) : {})}
                      className={`border-b border-life-100 pb-1 last:border-b-0 dark:border-life-700 ${canMove(m) ? draggableClass : ''} ${drag.dragging === m.id ? 'opacity-40' : ''}`}>
                      <div className="flex items-start gap-2">
                        <span className="w-20 shrink-0 break-words pt-0.5 text-xs text-gray-500 dark:text-life-300" data-meal-label>{mealLabel(m)}</span>
                        <span className="min-w-0 flex-1 text-sm">
                          {m.recipe_id ? <Link to={`/recipes/${m.recipe_id}`} className="font-medium text-life-800 hover:underline dark:text-life-50">{m.recipe_title}</Link> : <span className="text-gray-800 dark:text-life-50">{m.title}</span>}
                          {m.servings && <span className="text-xs text-gray-500 dark:text-life-300"> · {t('{n} servings', { n: m.servings })}</span>}
                          {m.recipe_id && numbers[m.recipe_id]?.kcal != null && <span className="block text-xs text-gray-500 dark:text-life-300" data-meal-numbers>{t('{kcal} calories, {protein} g protein a serving', { kcal: numbers[m.recipe_id].kcal, protein: Math.round(numbers[m.recipe_id].protein) })}</span>}
                          {m.leftover && <span className="ml-1 text-xs text-gray-500 dark:text-life-300" data-leftover>· {t('Leftovers')}</span>}
                          {m.cooked_on && <span className="ml-1 text-xs text-life-600 dark:text-life-300">· {m.leftover_id ? t('eaten') : t('cooked')} ✓</span>}
                          {m.note && <span className="block whitespace-pre-wrap break-words text-xs text-gray-500 dark:text-life-300" data-meal-note><NoteText of={m.note} /></span>}
                          {m.recipe_id && flaggedRecipes.ids.includes(m.recipe_id) && <RecipeFound found={flaggedRecipes.found?.[m.recipe_id]} />}
                          {!m.recipe_id && <LineFlags flags={mealFlags[m.id]} />}
                        </span>
                      </div>
                      {prepList.filter((p) => p.meal_id === m.id).map((p) => (
                        p.thaw ? (
                          <p key={p.key} data-thaw-line className="pl-[5.5rem] text-xs text-gray-600 dark:text-life-200">{p.words}.{p.thaw.cold_water ? ` ${p.thaw.cold_water}` : ''}</p>
                        ) : (
                          <p key={p.key} data-prep-line className="pl-[5.5rem] text-xs text-gray-600 dark:text-life-200">{p.words}: {p.label}</p>
                        )
                      ))}
                      {(() => {
                        const small = 'min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm text-life-600 hover:underline dark:text-life-200';
                        const move = canMove(m) && <button key="move" type="button" onClick={() => setMoving(m)} data-move-meal aria-label={t('Move {title} to another day', { title: m.recipe_title || m.title })} className={small}>{t('Move')}</button>;
                        const change = adult && <button key="change" type="button" onClick={() => setChanging(m)} className={small} aria-label={t('Change {title}', { title: m.recipe_title || m.title })}>{t('Change')}</button>;
                        const prep = !m.cooked_on && <button key="prep" type="button" onClick={() => setPrepFor(m)} className={small} title={t('When you eat it, and things to do ahead')}>{t('Prep')}</button>;
                        const cookMeal = cookable(todays, m).length > 0 && todays.findIndex((x) => x.meal === m.meal) === todays.indexOf(m)
                          && <button key="cook" type="button" onClick={() => setCookingMeal(cookable(todays, m))} aria-label={t('Cook this meal: {meal} on {day}', { meal: mealLabel(m), day: d.toLocaleDateString(dateLocale(), { weekday: 'long' }) })}
                            className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm font-semibold text-life-700 hover:underline dark:text-life-100">{t('Cook this meal')}</button>;
                        const ateIt = m.leftover_id && !m.cooked_on && <button key="ate" type="button" onClick={() => ate(m)} className={small} title={t('Close it as eaten')}>{t('Ate it')}</button>;
                        const cookedIt = m.recipe_id && !m.cooked_on && <button key="cooked" type="button" onClick={() => cooked(m)} className={small} title={t('Take what it used out of the pantry')}>{t('Cooked')}</button>;
                        const removeIt = <button key="remove" type="button" onClick={() => remove(m)} className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm text-gray-500 hover:text-red-600 dark:text-life-300" aria-label={t('Remove')}>{t('Remove')}</button>;
                        // One main action for the meal's state; everything else is under More.
                        const first = ateIt || cookMeal || cookedIt || null;
                        return <MealActions title={m.recipe_title || m.title} main={first} more={[move, change, prep, cookMeal, ateIt, cookedIt, removeIt].filter((b) => b && b !== first)} />;
                      })()}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      </div>
      ))}
      {drag.ghost}
      {moving && (
        <MoveDayPicker title={t('Move {title}', { title: moving.recipe_title || moving.title })} from={moving.day} hint={t('Now on {day}. Pick the day it goes to.', { day: dayWords(moving.day) })}
          days={days.map((d) => ({ key: toDateInput(d), text: d.toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' }) }))}
          onPick={(to) => moveMeal(moving, to)} onClose={() => setMoving(null)} />
      )}
      {gate.note}
      {meals && <MealWeekSheet start={start} meals={meals} groceries={groceries} />}
      {tool === 'list' && <Modal title={t('Before the list')} onClose={() => { setTool(null); load(); }}><ListLook start={startText} onDone={listMade} /></Modal>}
      {cooking && <Modal title={t('Cooked: {title}', { title: cooking.recipe_title })} onClose={() => setCooking(null)}><CookLook target={cookTarget} onDone={cookDone} /></Modal>}
      {tool === 'plan' && adult && <Modal title={t('Plan 2 weeks')} wide onClose={() => { setTool(null); load(); }}><TwoWeeks onPut={(first) => { setStart(mondayOf(fromDateInput(first))); load(); }} onGroceries={listMade} /></Modal>}
      {tool === 'vote' && <Modal title={t('Dinner vote')} onClose={() => setTool(null)}><DinnerVote planned={(meals || []).map((m) => m.recipe_title || m.title)} /></Modal>}
      {tool === 'app' && adult && ai.canShow && <AskMyApp kind="dinners" onClose={() => setTool(null)} onAdded={(first) => { if (first) setStart(mondayOf(fromDateInput(first))); load(); }} />}
      {tool === 'copy' && <Modal title={t('Copy this week to…')} onClose={() => setTool(null)}><CopyWeek start={start} onDone={copied} /></Modal>}
      {tool === 'names' && <Modal title={t('Meal names')} onClose={() => { setTool(null); load(); }}><MealNames names={names} onChange={(list) => setNames(list)} /></Modal>}
      {tool === 'templates' && <Modal title={t('Week templates')} onClose={() => setTool(null)}><Templates start={start} onDone={copied} /></Modal>}
      {cookingMeal && <CookingView starts={cookingMeal} onDone={() => { setCookingMeal(null); load(); }} />}
      {prepFor && (
        <Modal title={t('Prep for {title}', { title: prepFor.recipe_title || prepFor.title })} onClose={() => setPrepFor(null)}>
          <MealPrep meal={prepFor} onDone={() => { setPrepFor(null); load(); }} />
        </Modal>
      )}
      {adding && (
        <Modal title={fromDateInput(adding).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric' })} onClose={() => setAdding(null)}>
          <MealForm day={adding} names={names} onDone={() => { setAdding(null); load(); }} />
        </Modal>
      )}
      {changing && (
        <Modal title={t('Change {title}', { title: changing.recipe_title || changing.title })} onClose={() => setChanging(null)}>
          <MealForm day={changing.day} meal={changing} names={names} onDone={() => { setChanging(null); load(); }} />
        </Modal>
      )}
    </div>
  );
}

/** A meal row's actions: the one main button for the meal's state, and a More button that holds the rest. It closes on a tap outside and on Escape. */
function MealActions({ main, more, title }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const escape = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <div ref={box} className="flex flex-wrap items-center gap-1 pl-[5.5rem]" data-meal-actions>
      {main}
      {more.length > 0 && <button type="button" aria-expanded={open} aria-label={t('More for {title}', { title })} onClick={() => setOpen(!open)} className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm text-life-600 hover:underline dark:text-life-200" data-meal-more>{t('More')} <span aria-hidden="true">{open ? '▴' : '▾'}</span></button>}
      {open && <div role="group" aria-label={t('More')} className="flex basis-full flex-wrap items-center gap-1" onClick={() => setOpen(false)}>{more}</div>}
    </div>
  );
}

/** The recipes on one meal of one day that are still to cook, as what the cooking view opens. */
const cookable = (day, m) => day.filter((x) => x.meal === m.meal && x.recipe_id && !x.cooked_on).map((x) => ({ recipeId: x.recipe_id, servings: x.servings ?? null, mealPlanId: x.id }));

/** Which meal a planned meal sits under, as a choice in the list: a built-in meal, one of your own names, or any time. */
const choiceOf = (m) => (!m ? 'b:dinner' : m.any_time ? 'any' : m.meal_name_id ? `n:${m.meal_name_id}` : `b:${m.meal}`);
const placeOf = (choice) => (choice === 'any' ? { any_time: true } : choice.startsWith('n:') ? { any_time: false, meal_name_id: Number(choice.slice(2)) } : { any_time: false, meal_name_id: null, meal: choice.slice(2) });

/** Add a meal to a day, or (with `meal`) change one already planned: which meal, servings, leftovers and a note. */
function MealForm({ day, meal, names, onDone }) {
  const [recipes, setRecipes] = useState([]);
  const [leftovers, setLeftovers] = useState([]);
  const [form, setForm] = useState({ choice: choiceOf(meal), recipe_id: '', leftover_id: '', title: meal?.recipe_id ? '' : meal?.title || '', servings: meal?.servings ?? '', leftover: Boolean(meal?.leftover), note: meal?.note || '' });
  const [error, setError] = useState('');
  // Ideas, only when asked: the household's go-tos first, then your own stars, then the rest.
  const [ideas, setIdeas] = useState(null);
  const suggest = () => axios.get('/api/kitchen/suggest-meals', { params: { limit: 6 } }).then(({ data }) => setIdeas(data)).catch(() => setError(t("Couldn't get ideas. Try again.")));
  useEffect(() => { if (!meal) axios.get('/api/kitchen/recipes').then(({ data }) => setRecipes(data)).catch(() => {}); }, [meal]);
  useEffect(() => { if (!meal) axios.get('/api/kitchen/leftovers').then(({ data }) => setLeftovers(data)).catch(() => {}); }, [meal]);
  const submit = async (e) => {
    e.preventDefault();
    const servings = form.servings === '' ? null : Number(form.servings);
    try {
      if (meal) {
        await axios.put(`/api/kitchen/plan/${meal.id}`, { ...placeOf(form.choice), leftover: form.leftover, note: form.note.trim() || null, servings, ...(meal.recipe_id ? {} : { title: form.title }) });
      } else {
        await axios.post('/api/kitchen/plan', { day, ...placeOf(form.choice), recipe_id: form.recipe_id ? Number(form.recipe_id) : null, leftover_id: form.leftover_id ? Number(form.leftover_id) : null, title: form.title, servings, leftover: form.leftover, note: form.note.trim() || null });
      }
      onDone(); if (!meal) askReminder();
    } catch (err) {
      setError(errorMessage(err, meal ? t("Couldn't change it") : t("Couldn't add it")));
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Meal')}>
          <select value={form.choice} onChange={(e) => setForm({ ...form, choice: e.target.value })} className={`${inputClass} min-h-[44px]`}>
            {names.length === 0 && MEALS.map((m) => <option key={m} value={`b:${m}`}>{t(cap(m))}</option>)}
            {names.map((n) => <option key={n.id ?? n.meal} value={n.id ? `n:${n.id}` : `b:${n.meal}`}>{n.id ? n.name : t(n.name)}</option>)}
            <option value="any">{t('Any time')}</option>
          </select>
        </Field>
        <Field label={t('Servings')}><input type="number" min="0.5" step="0.5" value={form.servings} onChange={(e) => setForm({ ...form, servings: e.target.value })} placeholder={t('As written')} className={`${inputClass} min-h-[44px]`} /></Field>
      </div>
      {!meal && (
        <Field label={t('A recipe')}>
          <RecipePicker value={form.recipe_id} recipes={recipes} onChange={(id) => setForm({ ...form, recipe_id: id })} />
        </Field>
      )}
      {!meal && !form.recipe_id && (
        <div className="space-y-2" data-suggest>
          <button type="button" onClick={suggest} className={`${quietButtonClass} min-h-[44px]`}>{t('Suggest a meal')}</button>
          {ideas && ideas.length === 0 && <p className="text-sm text-gray-600 dark:text-life-200">{t('No recipes yet. Add one in Recipes first.')}</p>}
          {ideas && ideas.length > 0 && (
            <ul className="space-y-1" aria-label={t('Meal ideas')}>
              {ideas.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setForm({ ...form, recipe_id: String(r.id), title: '', leftover_id: '' })} data-idea={r.id}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-life-200 px-3 py-2 text-left text-sm text-life-800 hover:bg-life-50 dark:border-life-700 dark:text-life-50 dark:hover:bg-life-800">
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                    {r.star && <StarBadges recipe={r} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!meal && leftovers.length > 0 && !form.recipe_id && (
        <Field label={t('Or a leftover')}>
          <select value={form.leftover_id} onChange={(e) => setForm({ ...form, leftover_id: e.target.value, title: '' })} className={`${inputClass} min-h-[44px]`} data-leftover-pick>
            <option value="">{t('None')}</option>
            {leftovers.map((l) => <option key={l.id} value={l.id}>{t('{label} (eat by {day})', { label: l.label, day: fromDateInput(l.eat_by).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) })}</option>)}
          </select>
        </Field>
      )}
      {!(meal ? meal.recipe_id : form.recipe_id) && !(!meal && form.leftover_id) && <Field label={meal ? t('What it is') : t('Or just say what it is')}><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('Leftovers, eating out, takeout')} className={`${inputClass} min-h-[44px]`} /></Field>}
      {!(!meal && form.leftover_id) && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={form.leftover} onChange={(e) => setForm({ ...form, leftover: e.target.checked })} className="h-5 w-5" /> {t('Leftovers')}
        </label>
      )}
      <Field label={t('Note (optional)')}><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`${inputClass} min-h-[44px]`} /></Field>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={`${buttonClass} min-h-[44px]`}>{meal ? t('Save') : t('Add')}</button></div>
    </form>
  );
}

/** Your own meal names ("Meal prep") beside the four usual meals, each with a time. Every change answers with the whole list. */
function MealNames({ names, onChange }) {
  const [error, setError] = useState('');
  const [fresh, setFresh] = useState({ name: '', eat_time: '12:00' });
  const [edits, setEdits] = useState({});            // id -> { name, eat_time } while being changed
  const [asking, setAsking] = useState(null);
  const own = names.filter((n) => n.id);
  const run = async (what, call) => {
    setError('');
    try { onChange((await call()).data); return true; } catch (err) { setError(errorMessage(err, what)); return false; }
  };
  const add = async (e) => {
    e.preventDefault();
    if (await run(t("Couldn't add it"), () => axios.post('/api/kitchen/meal-names', fresh))) setFresh({ name: '', eat_time: fresh.eat_time });
  };
  const draft = (n) => edits[n.id] ?? { name: n.name, eat_time: n.eat_time };
  const save = async (n) => { if (await run(t("Couldn't save it"), () => axios.put(`/api/kitchen/meal-names/${n.id}`, draft(n)))) setEdits(({ [n.id]: _gone, ...left }) => left); };
  return (
    <div className="space-y-4">
      <ul className="text-sm text-gray-700 dark:text-life-100" aria-label={t('The usual meals')}>
        {names.filter((n) => !n.id).map((n) => <li key={n.meal} className="flex justify-between py-1"><span>{t(n.name)}</span><span className="text-gray-500 dark:text-life-300">{clockWords(n.eat_time)}</span></li>)}
      </ul>
      <div className="border-t border-life-100 pt-3 dark:border-life-700">
        <h3 className="mb-1 text-sm font-semibold text-life-800 dark:text-life-50">{t('Your own')}</h3>
        {own.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('None yet. Add one, like Meal prep, with the time you usually have it.')}</p>}
        <ul className="divide-y divide-life-50 dark:divide-life-700">
          {own.map((n) => (
            <li key={n.id} className="space-y-2 py-2" data-meal-name={n.name}>
              <div className="flex flex-wrap items-center gap-2">
                <input value={draft(n).name} onChange={(e) => setEdits({ ...edits, [n.id]: { ...draft(n), name: e.target.value } })} aria-label={t('Name of {name}', { name: n.name })} className={`${inputClass} min-h-[44px] min-w-0 flex-1`} />
                <input type="time" value={draft(n).eat_time} onChange={(e) => setEdits({ ...edits, [n.id]: { ...draft(n), eat_time: e.target.value } })} aria-label={t('Time of {name}', { name: n.name })} className={`${inputClass} min-h-[44px] w-auto`} />
              </div>
              <div className="flex flex-wrap gap-2">
                {edits[n.id] && <button type="button" onClick={() => save(n)} className={`${buttonClass} min-h-[44px]`} aria-label={t('Save {name}', { name: n.name })}>{t('Save')}</button>}
                {asking === n.id
                  ? <button type="button" onClick={async () => { await run(t("Couldn't delete it"), () => axios.delete(`/api/kitchen/meal-names/${n.id}`)); setAsking(null); }} className="min-h-[44px] rounded-lg border border-red-300 px-3 text-sm text-red-700" aria-label={t('Really delete {name}', { name: n.name })}>{t('Really delete')}</button>
                  : <button type="button" onClick={() => setAsking(n.id)} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Delete {name}', { name: n.name })}>{t('Delete')}</button>}
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('Deleting a name keeps its meals. They show under the usual meal nearest its time.')}</p>
      </div>
      <form onSubmit={add} className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700">
        <Field label={t('A new meal name')}><input value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} placeholder={t('Meal prep')} className={`${inputClass} min-h-[44px]`} /></Field>
        <Field label={t('Usually at')}><input type="time" value={fresh.eat_time} onChange={(e) => setFresh({ ...fresh, eat_time: e.target.value })} className={`${inputClass} min-h-[44px] w-auto`} /></Field>
        <button type="submit" disabled={!fresh.name.trim() || !fresh.eat_time} className={`${buttonClass} min-h-[44px]`}>{t('Add the name')}</button>
      </form>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

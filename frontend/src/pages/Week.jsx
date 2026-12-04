import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { CopyWeek, Templates, copiedMessage, mondayOf } from '../components/WeekTools';
import { MealPrep } from '../components/PrepSteps';
import { RecipePicker } from '../components/ListPicker';
import ListLook from '../components/ListLook';
import CookLook from '../components/CookLook';
import { MealWeekSheet } from '../print/FilledSheets';
import { PrintMenu } from '../print/PrintFrame';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput, fromDateInput } from '../components/ui';

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

function startOfWeek(d) {
  const day = new Date(d);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));    // weeks start on Monday
  return day;
}

/** The week's meals, a day at a time, and the button that turns them into a grocery list. */
export default function Week() {
  const [start, setStart] = useState(() => startOfWeek(new Date()));
  const [meals, setMeals] = useState(null);
  const [adding, setAdding] = useState(null);
  const [tool, setTool] = useState(null);                  // 'copy' or 'templates'
  const [message, setMessage] = useState('');
  // The grocery list as it stands, for the printed sheet that has it beside the meals.
  const [groceries, setGroceries] = useState([]);
  // Meals whose recipes need more of a pan or dish than there is.
  const [short, setShort] = useState([]);
  // Prep still to come for these meals ("Thaw the chicken: tonight 8 pm"), and the meal whose prep is being changed.
  const [prepList, setPrepList] = useState([]);
  const [prepFor, setPrepFor] = useState(null);
  const navigate = useNavigate();
  const startText = toDateInput(start);
  const load = useCallback(() => {
    axios.get('/api/kitchen/plan', { params: { start: startText, days: 7 } }).then(({ data }) => setMeals(data)).catch(() => setMeals([]));
    axios.get('/api/kitchen/equipment', { params: { start: startText, days: 7 } }).then(({ data }) => setShort(data)).catch(() => setShort([]));
    axios.get('/api/kitchen/grocery').then(({ data }) => setGroceries(data.filter((g) => !g.done))).catch(() => setGroceries([]));
    axios.get('/api/prep/coming', { params: { meals_from: startText, days: 7 } }).then(({ data }) => setPrepList(data)).catch(() => setPrepList([]));
  }, [startText]);
  useEffect(() => { load(); }, [load]);
  const move = (days) => { const d = new Date(start); d.setDate(d.getDate() + days); setStart(d); };
  const days = [...Array(7)].map((_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const today = toDateInput(new Date());
  // Cooking is looked over first (CookLook). What came out is kept until the next thing happens, so it can be put back.
  const [cooking, setCooking] = useState(null);            // the meal being looked over
  const [cookTarget, setCookTarget] = useState(null);
  const [undo, setUndo] = useState(null);                  // { meal_id, taken }
  const cooked = (m) => { setCookTarget({ meal_id: m.id }); setCooking(m); };
  const cookDone = (data) => {
    const taken = data.taken.length;
    const said = `${taken === 0 ? 'Marked as cooked. Nothing came out of the pantry.' : `Marked as cooked. ${taken} ${taken === 1 ? 'thing' : 'things'} came out of the pantry.`}${data.check_by_hand.length ? ` Check these by hand: ${data.check_by_hand.join(', ')}.` : ''}`;
    setMessage(said);
    setUndo({ meal_id: cooking.id, taken: data.taken, said });
    setCooking(null);
    load();
  };
  const undoCook = async () => {
    try {
      const { data } = await axios.post('/api/kitchen/cook/undo', { meal_id: undo.meal_id, taken: undo.taken });
      setMessage(data.not_put_back.length ? `Put back, except ${data.not_put_back.join(', ')}. Change those by hand.` : 'Put back. The meal is not marked as cooked.');
    } catch (err) { setMessage(errorMessage(err, "Couldn't put it back")); }
    setUndo(null);
    load();
  };
  const remove = async (m) => { await axios.delete(`/api/kitchen/plan/${m.id}`).catch(() => {}); load(); };
  // A copy or a template used: say what happened, and show the week it went to.
  const copied = (said, target) => { setTool(null); setMessage(said); setStart(mondayOf(target)); load(); };
  const copyLast = async () => {
    const from = new Date(start); from.setDate(from.getDate() - 7);
    try {
      const { data } = await axios.post('/api/kitchen/plan/copy', { from: toDateInput(from), to: startText });
      setMessage(data.added === 0 && data.already === 0 ? 'Last week has nothing planned, so there was nothing to copy.' : copiedMessage(data, start));
      load();
    } catch (err) { setMessage(errorMessage(err, "Couldn't copy last week")); }
  };
  // The list is looked over first (ListLook), then made from what was decided there.
  const shop = () => setTool('list');
  const listMade = (data) => navigate('/groceries', { state: { check: data.check, added: data.added } });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">The week</h1>
        <button type="button" onClick={() => move(-7)} className={quietButtonClass} aria-label="Week before">←</button>
        <button type="button" onClick={() => setStart(startOfWeek(new Date()))} className={quietButtonClass}>This week</button>
        <button type="button" onClick={() => move(7)} className={quietButtonClass} aria-label="Week after">→</button>
        <button type="button" onClick={shop} className={buttonClass}>Make the grocery list</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={copyLast} className={`${quietButtonClass} min-h-[44px]`}>Copy last week</button>
        <button type="button" onClick={() => setTool('copy')} className={`${quietButtonClass} min-h-[44px]`}>Copy this week to…</button>
        <button type="button" onClick={() => setTool('templates')} className={`${quietButtonClass} min-h-[44px]`}>Templates</button>
      </div>
      <PrintMenu ways={[['meals', 'Print meals and groceries']]} onPrint={() => setTimeout(() => window.print(), 60)}>
        <p className="text-sm text-gray-600 dark:text-life-100">One letter page: the week's meals with the grocery list beside them, a box to check on each grocery line. Too many lines show "and 4 more". Empty parts are blank lines to write on.</p>
      </PrintMenu>
      <p className="text-xs text-gray-500 dark:text-life-300">The grocery list is what these meals need, for the servings you planned, minus what's in your pantry.</p>
      {message && (
        <p className="flex flex-wrap items-center gap-x-3 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-100">
          <span className="min-w-0 flex-1">{message}</span>
          {undo && undo.said === message && <button type="button" onClick={undoCook} className="min-h-[44px] px-2 font-medium underline">Undo</button>}
        </p>
      )}
      {short.length > 0 && (
        <div className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">
          <p className="font-medium">Not enough to cook these at once:</p>
          <ul className="mt-1 space-y-0.5">
            {short.map((s) => (
              <li key={`${s.day}-${s.meal}-${s.label}`}>
                {fromDateInput(s.day).toLocaleDateString(undefined, { weekday: 'long' })} {s.meal}: {s.need} × {s.label}
                {s.have === null ? ", which isn't in your things" : `, and you have ${s.have}`} ({s.recipes.join(', ')})
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {days.map((d) => {
          const key = toDateInput(d);
          const todays = (meals || []).filter((m) => m.day === key);
          return (
            <section key={key} className={`${cardClass} ${key === today ? 'ring-2 ring-life-400' : ''}`}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold text-life-800 dark:text-life-50">{d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
                <button type="button" onClick={() => setAdding(key)} className="text-sm text-life-600 hover:underline dark:text-life-200">+ Add</button>
              </div>
              {todays.length === 0 ? <p className="text-xs text-gray-400">Nothing planned.</p> : (
                <ul className="space-y-2">
                  {todays.map((m) => (
                    <li key={m.id} className="border-b border-life-100 pb-1 last:border-b-0 dark:border-life-700">
                      <div className="flex items-start gap-2">
                        <span className="w-16 shrink-0 pt-0.5 text-xs text-gray-500 dark:text-life-300">{cap(m.meal)}</span>
                        <span className="flex-1 text-sm">
                          {m.recipe_id ? <Link to={`/recipes/${m.recipe_id}`} className="font-medium text-life-800 hover:underline dark:text-life-50">{m.recipe_title}</Link> : <span className="text-gray-800 dark:text-life-50">{m.title}</span>}
                          {m.servings && <span className="text-xs text-gray-500 dark:text-life-300"> · {m.servings} servings</span>}
                          {m.cooked_on && <span className="ml-1 text-xs text-life-600 dark:text-life-300">· cooked ✓</span>}
                        </span>
                      </div>
                      {prepList.filter((p) => p.meal_id === m.id).map((p) => (
                        <p key={p.key} data-prep-line className="pl-[4.5rem] text-xs text-gray-600 dark:text-life-200">{p.words}: {p.label}</p>
                      ))}
                      <div className="flex flex-wrap items-center gap-1 pl-[4.5rem]">
                        {!m.cooked_on && <button type="button" onClick={() => setPrepFor(m)} className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm text-life-600 hover:underline dark:text-life-200" title="When you eat it, and things to do ahead">Prep</button>}
                        {m.recipe_id && !m.cooked_on && <button type="button" onClick={() => cooked(m)} className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm text-life-600 hover:underline dark:text-life-200" title="Take what it used out of the pantry">Cooked</button>}
                        <button type="button" onClick={() => remove(m)} className="min-h-[44px] min-w-[44px] rounded-lg px-3 text-sm text-gray-500 hover:text-red-600 dark:text-life-300" aria-label="Remove">Remove</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      {meals && <MealWeekSheet start={start} meals={meals} groceries={groceries} />}
      {tool === 'list' && <Modal title="Before the list" onClose={() => { setTool(null); load(); }}><ListLook start={startText} onDone={listMade} /></Modal>}
      {cooking && <Modal title={`Cooked: ${cooking.recipe_title}`} onClose={() => setCooking(null)}><CookLook target={cookTarget} onDone={cookDone} /></Modal>}
      {tool === 'copy' && <Modal title="Copy this week to…" onClose={() => setTool(null)}><CopyWeek start={start} onDone={copied} /></Modal>}
      {tool === 'templates' && <Modal title="Week templates" onClose={() => setTool(null)}><Templates start={start} onDone={copied} /></Modal>}
      {prepFor && (
        <Modal title={`Prep for ${prepFor.recipe_title || prepFor.title}`} onClose={() => setPrepFor(null)}>
          <MealPrep meal={prepFor} onDone={() => { setPrepFor(null); load(); }} />
        </Modal>
      )}
      {adding && (
        <Modal title={fromDateInput(adding).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} onClose={() => setAdding(null)}>
          <AddMeal day={adding} onDone={() => { setAdding(null); load(); }} />
        </Modal>
      )}
    </div>
  );
}

function AddMeal({ day, onDone }) {
  const [recipes, setRecipes] = useState([]);
  const [form, setForm] = useState({ meal: 'dinner', recipe_id: '', title: '', servings: '' });
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/kitchen/recipes').then(({ data }) => setRecipes(data)).catch(() => {}); }, []);
  const submit = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/kitchen/plan', { day, meal: form.meal, recipe_id: form.recipe_id ? Number(form.recipe_id) : null, title: form.title,
        servings: form.servings === '' ? null : Number(form.servings) });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Couldn't add it"));
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Meal">
          <select value={form.meal} onChange={(e) => setForm({ ...form, meal: e.target.value })} className={inputClass}>
            {MEALS.map((m) => <option key={m} value={m}>{cap(m)}</option>)}
          </select>
        </Field>
        <Field label="Servings"><input type="number" min="0.5" step="0.5" value={form.servings} onChange={(e) => setForm({ ...form, servings: e.target.value })} placeholder="As written" className={inputClass} /></Field>
      </div>
      <Field label="A recipe">
        <RecipePicker value={form.recipe_id} recipes={recipes} onChange={(id) => setForm({ ...form, recipe_id: id })} />
      </Field>
      {!form.recipe_id && <Field label="Or just say what it is"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Leftovers, eating out, takeout" className={inputClass} /></Field>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>Add</button></div>
    </form>
  );
}

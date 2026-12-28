import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { onDevice } from '../where';
import { useDialogFocus, errorMessage } from './ui';
import { useSignInKind } from './signInKind';
import { TimerNote, TimerStrip, minutesWords, shortName, useCookTimers } from './CookTimers';
import { AllSteps, FixAmounts, MealAlone, OneStep, stepsOf } from './CookingDish';
import UnlockButtons from './UnlockButtons';
import { PaidNote } from './PaidGate';
import { useAboveKeyboard } from '../keyboard.js';
import { t } from '../lang.js';
import { useCookShape, withoutNumber, saidUse } from '../cookShape';
import { listenToTvButtons, pushCooking } from '../tvScreen.js';
import { askToStart } from '../trialStart';
import { cookShown, nothingCooking, onWatch, showOnWatch, takeWatchPending, watchOffered, watchPicture } from '../device/watchCook';
import { cookVoiceCan, cookVoiceOn, setCookVoiceOn, startCookVoice } from '../device/cookVoice';
import { forgetPlace, getLayout, heldDishes, keepNow, leaveCooking, readPlace, readPlaces, rememberPlace, setLayout, touchHeld } from '../cookingKeep';

/** Keeps the screen on while this is open (Screen Wake Lock). Returns false where the browser has no such thing. */
function useScreenOn() {
  const [able] = useState(() => typeof navigator !== 'undefined' && !!navigator.wakeLock?.request);
  useEffect(() => {
    if (!able) return undefined;
    let lock = null;
    let gone = false;
    const hold = async () => {
      try {
        const got = await navigator.wakeLock.request('screen');
        if (gone) { got.release().catch(() => {}); return; }
        lock = got;
      } catch { /* refused (low battery, hidden page): the quiet line is not needed, the kitchen goes on */ }
    };
    // The browser lets go of the lock when the page is hidden; ask again when it is back.
    const back = () => { if (document.visibilityState === 'visible' && (!lock || lock.released)) hold(); };
    hold();
    document.addEventListener('visibilitychange', back);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', back);
      if (lock) lock.release().catch(() => {});
    };
  }, [able]);
  return able;
}

const nowIso = () => new Date().toISOString();
const when = (iso) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? ms : 0; };
const toggled = (list, n) => (list.includes(n) ? list.filter((x) => x !== n) : [...list, n].sort((a, b) => a - b));
const added = (list, n) => (list.includes(n) ? list : [...list, n].sort((a, b) => a - b));
const without = (list, n) => list.filter((x) => x !== n);

/** Who is cooking: the key their places are kept under on this device, and whether they are an adult (kids may not fix amounts or add notes). */
async function whoAmI() {
  if (onDevice()) return { user: 'device', adult: true };
  try {
    const { data } = await axios.get('/api/auth/status', { headers: { 'X-Background': '1' } });
    const u = data.user;
    return { user: u ? String(u.id) : 'device', adult: Boolean(u) && (!u.kind || u.kind === 'adult') };
  } catch { return { user: 'device', adult: false }; }
}

/** A dish's recipe (with the amounts for these servings) and its steps with what each uses. Steps still show when the amounts can't be had. */
async function fetchDish(id, servings) {
  const params = servings ? { servings } : undefined;
  const recipe = (await axios.get(`/api/kitchen/recipes/${id}`, { params })).data;
  let data;
  try { data = (await axios.get(`/api/cooking/recipes/${id}/steps`, { params })).data; } catch {
    data = { recipe_id: id, title: recipe.title, recipe_servings: recipe.servings, servings: servings ?? recipe.servings,
      steps: recipe.steps.map((s, position) => ({ position, text: s.text, is_heading: Boolean(s.is_heading), uses: [], fixed: false })) };
  }
  return { recipe, data };
}

/** What a start opens is known by its recipe's id, or for a planned meal with no recipe, by "meal-12". */
const startId = (s) => s.recipeId ?? `meal-${s.mealPlanId}`;
/** A planned meal with no recipe (`alone`): its name and note, a timer and Done cooking. It has no steps, so no place is kept for it. */
const mealAlone = (s) => ({
  id: startId(s), alone: true, title: s.title, note: s.note ?? '', recipe: { ingredients: [], steps: [] }, data: { steps: [] },
  servings: s.servings ?? null, step: 0, ci: [], cs: [], mealPlanId: s.mealPlanId, updatedAt: nowIso(),
});

/** The first step that is not a heading, from `from` on (or the last one there is). */
const stepFrom = (steps, from) => (steps.find((s) => !s.is_heading && s.position >= from) ?? [...steps].reverse().find((s) => !s.is_heading))?.position ?? 0;

const placeOf = (d) => ({
  recipe_id: d.id, title: d.title, step: d.step, servings: d.servings ?? null,
  checked_ingredients: d.ci, checked_steps: d.cs, meal_plan_id: d.mealPlanId ?? null, updated_at: d.updatedAt,
});

/**
 * A full-screen cooking view for the kitchen. One tab for each dish that is open; each shows its open step, big, with a very tall
 * Next step button, or every step at once. The place in each dish is kept for the person (and on this device, for no connection).
 *
 * `starts` is what opens: [{ recipeId, servings, mealPlanId }], or { title, note, servings, mealPlanId } for a planned meal with no
 * recipe (weekCook.js). `signedOut` is the screen that stays up after the idle sign-out: the
 * dishes come from memory, nothing is asked of or sent to Life Is, and private things are hidden.
 */
export default function CookingView(props) {
  const { starts = [], onDone, signedOut = false } = props;
  // On the phone app only, and only when it opens: once the trial has ended, cooking mode is part of the unlock. It is never
  // checked again while cooking, so nobody is cut off in the middle of a dish, and a kept session (signed out) always opens.
  const [asked, setAsked] = useState(() => (onDevice() && !signedOut && starts.length > 0 ? { wait: true } : { go: true }));
  useEffect(() => {
    if (!asked.wait) return undefined;
    let live = true;
    axios.get('/api/access').then(async ({ data: first }) => {
      let data = first;
      // On the iPhone the trial starts with a tap: asked here, before anything is on the stove, because keeping your place is a covered change.
      if (data.asks_first) {
        if (!(await askToStart())) { if (live) onDone(); return; }
        // After a reinstall the trial carries on from its first day, so it can be over already.
        data = (await axios.get('/api/access')).data;
      }
      if (live) setAsked(data.state === 'ended' ? { ended: true, price: data.price } : { go: true });
    }).catch(() => { if (live) setAsked({ go: true }); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (asked.wait) return null;
  if (asked.ended) return <PaidNote feature={t('Cooking mode')} price={asked.price} onClose={onDone} />;
  return <Cooking {...props} />;
}

function Cooking({ starts = [], onDone, signedOut = false }) {
  const held = useMemo(() => (signedOut ? heldDishes() : null), [signedOut]);
  const [dishes, setDishes] = useState(() => held?.dishes ?? []);
  const dishesRef = useRef(dishes);
  const [activeId, setActiveId] = useState(() => held?.active ?? null);
  const [layout, setLayoutState] = useState(() => held?.layout ?? getLayout());
  const [who, setWho] = useState(() => (signedOut ? { user: 'out', adult: false } : null));
  const whoRef = useRef(who);
  const [loading, setLoading] = useState(!signedOut);
  const [problem, setProblem] = useState('');
  const [showIng, setShowIng] = useState(false);
  const [undo, setUndo] = useState(null);
  const undoTimer = useRef(null);
  const [askOff, setAskOff] = useState(null);               // a dish with a timer running: asked about before it is taken off
  const [tookOff, setTookOff] = useState(null);             // the dish just taken off, for Put back
  const offTimer = useRef(null);
  const [fixing, setFixing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [more, setMore] = useState(false);                  // a phone: the buttons that are not needed at every step
  const shape = useCookShape();
  const phone = shape !== 'tablet';
  const tabRow = useRef(null);
  const [finished, setFinished] = useState(null);
  const box = useRef(null);
  const startsRef = useRef(starts);
  useDialogFocus(box);
  const able = useScreenOn();
  const cook = useCookTimers({ signedOut, initial: held ? { timers: held.timers ?? [], done: held.done ?? [] } : null });
  const [ended, setEnded] = useState(false);   // the phone app's free trial of this part is over: places stay on this device, fixes are locked
  const [price, setPrice] = useState('');
  const [noteSeen, setNoteSeen] = useState(() => { try { return localStorage.getItem('lifeis.cooking.kept-note') === '1'; } catch { return false; } });
  const blocked = useRef(signedOut);        // saving stopped: signed out, or the free trial is over
  const latest = useRef({});                // the newest buttons, for what arrives from the watch or by voice
  const [voiceCan, setVoiceCan] = useState(false);          // this device can hear "Next step" by itself (the iPhone app only)
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceAsk, setVoiceAsk] = useState(false);          // the first-time note, before the microphone is ever asked for
  const [voiceSaid, setVoiceSaid] = useState('');
  const sending = useRef(new Set());

  const setList = (list) => { dishesRef.current = list; setDishes(list); };
  const active = dishes.find((d) => d.id === activeId) ?? null;

  // ---------- keeping the place ----------

  const adopt = useCallback((id, place) => {
    const was = dishesRef.current.find((d) => d.id === id);
    if (!was || when(place.updated_at) <= when(was.updatedAt)) return;
    const next = { ...was, step: place.step, ci: place.checked_ingredients, cs: place.checked_steps, mealPlanId: place.meal_plan_id ?? was.mealPlanId, updatedAt: place.updated_at };
    setList(dishesRef.current.map((d) => (d.id === id ? next : d)));
    if (place.servings && place.servings !== was.servings) {
      fetchDish(id, place.servings).then(({ recipe, data }) => {
        setList(dishesRef.current.map((d) => (d.id === id ? { ...d, recipe, data, servings: place.servings } : d)));
      }).catch(() => {});
    }
  }, []);

  /** Sends the latest place of a dish, one request at a time. Offline or refused: it stays kept here, quietly, and goes when it can. */
  const sync = useCallback(async (id) => {
    const me = whoRef.current;
    if (!me || blocked.current || sending.current.has(id)) return;
    sending.current.add(id);
    try {
      for (;;) {
        const record = readPlace(me.user, id);
        if (!record || !record.pending) break;
        const p = record.place;
        let answer;
        try {
          answer = (await axios.put(`/api/cooking/places/${id}`, {
            step: p.step, servings: p.servings, checked_ingredients: p.checked_ingredients, checked_steps: p.checked_steps, meal_plan_id: p.meal_plan_id, updated_at: p.updated_at,
          }, { quiet: true })).data; // quiet: kept on the device and sent later, so the shared "can't be reached" bar stays out of it (reach.js)
        } catch (err) {
          const status = err?.response?.status;
          if (status === 402) { blocked.current = true; setEnded(true); }   // the free trial is over: keep cooking; one small note says the place stays here
          else if (status && status < 500 && status !== 408 && status !== 428 && status !== 429 && status !== 401) rememberPlace(me.user, id, { ...record, pending: false });
          break;                                                            // no connection or a busy server: it is sent later
        }
        const now = readPlace(me.user, id);
        if (!now) { axios.delete(`/api/cooking/places/${id}`, { quiet: true }).catch(() => {}); break; } // finished or taken off while this was going: it must not come back
        if (now.place.updated_at !== p.updated_at) continue;                // changed again meanwhile: send that one
        if (answer && answer.saved === false && answer.place) { rememberPlace(me.user, id, { place: answer.place, title: now.title, pending: false }); adopt(id, answer.place); } else rememberPlace(me.user, id, { ...now, pending: false });
        break;
      }
    } finally { sending.current.delete(id); }
  }, [adopt]);

  const seeNote = () => { setNoteSeen(true); try { localStorage.setItem('lifeis.cooking.kept-note', '1'); } catch { /* the note may show again */ } };

  const flushAll = useCallback(() => {
    const me = whoRef.current;
    if (!me) return;
    for (const { recipe, record } of readPlaces(me.user)) if (record.pending) sync(recipe);
  }, [sync]);

  // On the phone app only: whether the free trial has ended, so the fix form can say so before anyone types.
  // Cooking never waits on this: a short timeout, one more try when the connection comes back.
  // Once access is back, saving starts again and the places that waited are sent.
  useEffect(() => {
    if (!onDevice() || signedOut) return undefined;
    let live = true;
    const look = () => axios.get('/api/access', { headers: { 'X-Background': '1' }, timeout: 4000 }).then(({ data }) => {
      if (!live) return;
      const over = data.state === 'ended';
      setEnded(over); setPrice(data.price ?? '');
      if (!over && blocked.current) { blocked.current = false; flushAll(); }
    }).catch(() => {});
    look();
    window.addEventListener('lifeis-access', look);
    window.addEventListener('online', look);
    return () => { live = false; window.removeEventListener('lifeis-access', look); window.removeEventListener('online', look); };
  }, [signedOut, flushAll]);

  /**
   * Changes a dish, keeps its place, and sends it. The time on a place only goes forward for a dish, even when a change came
   * from a device whose clock is ahead (`at`, the time a watch made it), so the newest change always wins everywhere.
   */
  const change = (id, make, at = null) => {
    const was = dishesRef.current.find((d) => d.id === id);
    if (!was) return;
    const made = Math.max(at ?? Date.now(), when(was.updatedAt) + 1);
    const next = { ...was, ...make(was), updatedAt: new Date(made).toISOString() };
    setList(dishesRef.current.map((d) => (d.id === id ? next : d)));
    if (signedOut || !whoRef.current || next.alone) return;
    rememberPlace(whoRef.current.user, id, { place: placeOf(next), title: next.title, pending: true });
    sync(id);
  };

  // ---------- opening ----------

  /** `reachable`: Life Is answered about this dish. A place kept here that it already has is then not needed; one it has not got yet (pending) still counts. */
  const openOne = useCallback(async (id, start, serverPlace, me, reachable) => {
    let place = serverPlace ?? null;
    const local = readPlace(me.user, id);
    if (local && (local.pending || !reachable) && (!place || when(local.place.updated_at) > when(place.updated_at))) place = local.place;
    const servings = place?.servings ?? start?.servings ?? null;
    const { recipe, data } = await fetchDish(id, servings);
    const first = stepFrom(data.steps, 0);
    const step = place ? stepFrom(data.steps, place.step) : first;
    return {
      id, title: recipe.title, recipe, data, servings: servings ?? recipe.servings ?? null, step,
      ci: place?.checked_ingredients ?? [], cs: place?.checked_steps ?? [], mealPlanId: place?.meal_plan_id ?? start?.mealPlanId ?? null,
      updatedAt: place?.updated_at ?? nowIso(),
    };
  }, []);

  useEffect(() => {
    if (signedOut) return undefined;
    let live = true;
    (async () => {
      const me = await whoAmI();
      if (!live) return;
      whoRef.current = me; setWho(me);
      const asked = startsRef.current;
      const listed = await axios.get('/api/cooking/places').then((r) => r.data).catch(() => null);
      const places = listed ?? readPlaces(me.user).map(({ record }) => record.place);
      const ids = [...new Set(asked.map(startId))];
      for (const p of places) if (!ids.includes(p.recipe_id)) ids.push(p.recipe_id);
      for (const { recipe, record } of readPlaces(me.user)) if (record.pending && !ids.includes(recipe)) ids.push(recipe);
      const list = [];
      for (const id of ids) {
        const start = asked.find((s) => startId(s) === id);
        if (start && !start.recipeId) { list.push(mealAlone(start)); continue; }
        try {
          let reachable = Boolean(listed);
          let onServer = listed ? listed.find((p) => p.recipe_id === id) ?? null : null;
          if (!listed) { try { onServer = (await axios.get(`/api/cooking/places/${id}`)).data.place; reachable = true; } catch { /* no connection: the place kept here is used */ } }
          list.push(await openOne(id, start, onServer, me, reachable));
        } catch (err) {
          if (start) setProblem(errorMessage(err, t("That recipe couldn't be opened.")));
        }
      }
      if (!live) return;
      setList(list);
      setActiveId(asked.length ? (list.find((d) => d.id === startId(asked[0]))?.id ?? list[0]?.id ?? null) : list[0]?.id ?? null);
      setLoading(false);
      flushAll();
    })();
    return () => { live = false; };
  }, [signedOut, openOne, flushAll]);

  useEffect(() => {
    if (signedOut) return undefined;
    window.addEventListener('online', flushAll);
    return () => window.removeEventListener('online', flushAll);
  }, [signedOut, flushAll]);

  // ---------- what the signed-out screen needs, and the end of the held screen ----------

  useEffect(() => { keepNow({ dishes, active: activeId, layout, timers: cook.timers, done: cook.done }); }, [dishes, activeId, layout, cook.timers, cook.done]);
  useEffect(() => () => leaveCooking(), []);
  // The TV (if one is paired and on) shows the open step and the timers. The timers and the alarm stay on this phone.
  useEffect(() => {
    if (signedOut) return;
    const info = active && !active.alone ? stepsOf(active) : null;
    pushCooking(active ? {
      title: active.title, n: info ? info.at + 1 : 0, of: info ? info.real.length : 0,
      step: info?.cur ? withoutNumber(info.cur.text) : (active.note ?? ''),
      uses: (info?.cur?.uses ?? []).map(saidUse).slice(0, 6),
      timers: cook.timers.map((tm) => ({ label: tm.label, endsAt: tm.endsAt })),
      done: cook.done.map((d) => d.label),
    } : null);
  }, [active, cook.timers, cook.done, signedOut]);
  useEffect(() => () => pushCooking(null), []);
  // The TV's remote: right and left go to the next and the last step, OK clears a timer that has ended. Kept in a ref so the polling is not restarted at each step.
  const remote = useRef(null);
  useEffect(() => {
    if (signedOut) return undefined;
    return listenToTvButtons((b) => remote.current?.(b));
  }, [signedOut]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !fixing && !adding && !finished) { if (askOff) setAskOff(null); else if (more) setMore(false); else onDone(); } };
    document.addEventListener('keydown', onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = was; };
  }, [onDone, fixing, adding, finished, more, askOff]);

  // The dishes are one row that slides on a phone: the open one is brought into sight. Turning to a tablet's size closes More.
  useEffect(() => { tabRow.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [activeId, shape, dishes.length]);
  useEffect(() => { if (!phone) setMore(false); }, [phone]);

  useEffect(() => {
    if (!signedOut) return undefined;
    const touch = () => touchHeld();
    document.addEventListener('pointerdown', touch, true);
    return () => document.removeEventListener('pointerdown', touch, true);
  }, [signedOut]);

  // ---------- the buttons ----------

  const drop = () => { clearTimeout(undoTimer.current); setUndo(null); };
  useEffect(() => () => { clearTimeout(undoTimer.current); clearTimeout(offTimer.current); }, []);
  const stepInfo = active ? stepsOf(active) : null;

  const act = {
    setShowIng,
    toggleIngredient: (i) => { if (active) change(active.id, (d) => ({ ci: toggled(d.ci, i) })); },
    toggleStep: (position) => {
      if (!active) return;
      change(active.id, (d) => {
        if (d.cs.includes(position)) return { cs: without(d.cs, position), step: position };
        const next = d.data.steps.find((s) => !s.is_heading && s.position > position && !d.cs.includes(s.position));
        return { cs: added(d.cs, position), step: next ? next.position : d.step };
      });
    },
    next: () => {
      if (!active || !stepInfo?.cur || stepInfo.at >= stepInfo.real.length - 1) return;
      const before = { step: active.step, cs: active.cs, ci: active.ci };
      const here = stepInfo.cur.position;
      const to = stepInfo.real[stepInfo.at + 1].position;
      change(active.id, (d) => ({ step: to, cs: added(d.cs, here) }));
      setShowIng(false);
      clearTimeout(undoTimer.current);
      setUndo({ id: active.id, before });
      undoTimer.current = setTimeout(() => setUndo(null), 6000);
    },
    back: () => {
      if (!active || !stepInfo || stepInfo.at <= 0) return;
      drop();
      const to = stepInfo.real[stepInfo.at - 1].position;
      change(active.id, (d) => ({ step: to, cs: without(d.cs, to) }));
    },
    undo: () => {
      if (!undo || !active || undo.id !== active.id) return;
      const { before } = undo;
      drop();
      change(active.id, () => ({ ...before }));
    },
    openFix: () => setFixing(true),
    openMore: () => setMore(true),
    finish: () => { if (active) finishDish(active); },
  };
  remote.current = (b) => { if (b === "next") act.next(); else if (b === "back") act.back(); else if (b === "ok" && cook.done[0]) cook.dismiss(cook.done[0].id); };

  const switchTo = (id) => { drop(); setShowIng(false); setActiveId(id); };
  const flip = () => { const next = layout === 'one' ? 'all' : 'one'; setLayout(next); setLayoutState(next); };

  /** Done cooking one dish: its place is forgotten (this dish only). Then a screen that can be skipped, for an adult who is signed in. */
  const finishDish = (dish) => {
    drop();
    if (!signedOut && whoRef.current && !dish.alone) {
      forgetPlace(whoRef.current.user, dish.id);
      axios.post(`/api/cooking/places/${dish.id}/done`, {}, { quiet: true }).catch(() => {}); // offline or refused: the dish just stays kept
    }
    const rest = dishesRef.current.filter((d) => d.id !== dish.id);
    setList(rest);
    setFixing(false);
    if (!signedOut && whoRef.current?.adult) setFinished({ id: dish.id, title: dish.title, alone: Boolean(dish.alone), mealPlanId: dish.mealPlanId, rest: rest[0]?.id ?? null, none: rest.length === 0 });
    else if (rest.length === 0) onDone();
    else setActiveId(rest[0].id);
  };
  /** Takes a dish off this screen: its place is forgotten, the recipe is not touched. Put back brings it back as it was for a few seconds. */
  const takeOff = (dish) => {
    drop(); setAskOff(null); setShowIng(false); setFixing(false);
    cook.timers.filter((tm) => tm.recipeId === dish.id).forEach((tm) => cook.stop(tm.id));
    const at = dishesRef.current.findIndex((d) => d.id === dish.id);
    const rest = dishesRef.current.filter((d) => d.id !== dish.id);
    if (!dish.alone) forgetPlace(whoRef.current.user, dish.id);
    const request = dish.alone ? Promise.resolve() : axios.delete(`/api/cooking/places/${dish.id}`, { quiet: true }).catch(() => {}); // offline or refused: the dish just stays kept
    setList(rest);
    if (dish.id === activeId) setActiveId(rest[Math.min(at, rest.length - 1)]?.id ?? null);
    clearTimeout(offTimer.current);
    setTookOff({ dish, at, request });
    offTimer.current = setTimeout(() => setTookOff(null), 8000);
    box.current?.focus();
  };
  const askTakeOff = (dish) => { if (cook.timers.some((tm) => tm.recipeId === dish.id)) setAskOff(dish); else takeOff(dish); };
  const putBack = () => {
    const { dish, at, request } = tookOff;
    clearTimeout(offTimer.current); setTookOff(null);
    if (!dishesRef.current.some((d) => d.id === dish.id)) {
      const list = [...dishesRef.current];
      list.splice(at, 0, dish);
      setList(list);
      request.then(() => latest.current.change(dish.id, () => ({})));   // after it was forgotten, so the newer place is the one kept
    }
    switchTo(dish.id);
    box.current?.focus();
  };

  const adult = useSignInKind() === 'adult' && !signedOut; // signed out, nobody knows who is cooking
  const afterDone = (trouble) => {
    const was = finished;
    setFinished(null);
    if (!was) return;
    if (was.none) onDone(); else setActiveId(was.rest);
    // Finished, with nothing else on the go: the phone app may ask an adult for a rating now (device/askReview.js). Nothing else listens.
    if (adult && was.none && !trouble && cook.timers.length === 0) window.dispatchEvent(new Event('lifeis-cooked'));
  };

  // ---------- fixing a step ----------

  const putStep = (id, step) => setList(dishesRef.current.map((d) => (d.id === id ? { ...d, data: { ...d.data, steps: d.data.steps.map((s) => (s.position === step.position ? step : s)) } } : d)));
  const saveFix = async (uses) => {
    const { cur } = stepsOf(active);
    try {
      const { data } = await axios.put(`/api/cooking/recipes/${active.id}/steps/${cur.position}/fix`, { uses });
      putStep(active.id, data); setFixing(false); return null;
    } catch (err) { return errorMessage(err, t("The fix couldn't be saved.")); }
  };
  const clearFix = async () => {
    const { cur } = stepsOf(active);
    try {
      const { data } = await axios.delete(`/api/cooking/recipes/${active.id}/steps/${cur.position}/fix`);
      putStep(active.id, data); setFixing(false); return null;
    } catch (err) { return errorMessage(err, t("The fix couldn't be cleared.")); }
  };

  // ---------- timers lead back to their dish ----------

  const titleOf = (id) => dishesRef.current.find((d) => d.id === id)?.title ?? '';
  const goTo = (timer) => {
    const dish = dishesRef.current.find((d) => d.id === timer.recipeId);
    if (!dish) return;
    drop(); setShowIng(false); setActiveId(dish.id);
    const hit = dish.data.steps.find((s) => !s.is_heading && shortName(s.text) === timer.label);
    if (hit && hit.position !== dish.step) change(dish.id, () => ({ step: hit.position }));
  };

  // ---------- the watch, voice, and following another device ----------

  // A meal with no recipe has no steps to show there, so only its timers go along.
  const pictureNow = () => (signedOut || loading ? nothingCooking() : watchPicture(dishesRef.current.filter((d) => !d.alone), active?.alone ? null : activeId, cook.timers, (m) => t('Start {time} timer', { time: minutesWords(m) })));
  latest.current = { act, change, drop, cook, setShowIng, setActiveId, pictureNow };

  // The iPhone app hands the watch and the Lock Screen what is showing, each time it changes. Signed out, or on leaving, they are
  // cleared; on leaving, timers that are still running stay (they still go off).
  useEffect(() => {
    if (!cookShown()) return;
    showOnWatch(pictureNow());
  }, [dishes, activeId, cook.timers, signedOut, loading]);
  useEffect(() => () => { if (cookShown()) showOnWatch(nothingCooking(signedOut ? [] : latest.current.cook.timers)); }, [signedOut]);

  // What the person did on the watch: a step moved there is followed here (the newer place wins), and a step's timer is started.
  const fromWatch = (m) => {
    const now = latest.current;
    const dish = dishesRef.current.find((d) => d.id === Number(m?.id));
    if (!dish) return;
    if (m.kind === 'place') {
      // Not followed (older than what is here, or a step the recipe does not have): the watch is shown what is here again.
      if (!(Number(m.at) > when(dish.updatedAt)) || !dish.data.steps.some((s) => !s.is_heading && s.position === m.step)) { showOnWatch(now.pictureNow()); return; }
      const cs = Array.isArray(m.cs) ? m.cs.filter((n) => Number.isInteger(n) && n >= 0).sort((a, b) => a - b) : dish.cs;
      now.drop(); now.setShowIng(false); now.setActiveId(dish.id);
      now.change(dish.id, () => ({ step: m.step, cs }), Number(m.at));
    } else if (m.kind === 'timer') {
      const step = dish.data.steps.find((s) => !s.is_heading && s.position === m.p);
      const minutes = dish.recipe?.steps?.[m.p]?.timer_minutes;
      if (step && minutes) now.cook.start(step.text, minutes, dish.id);
    }
  };
  latest.current.fromWatch = fromWatch;
  useEffect(() => {
    if (signedOut) return undefined;
    return onWatch((m) => latest.current.fromWatch(m), { cooking: true });
  }, [signedOut]);
  // Things done on the watch while cooking mode was closed are followed once the dishes are here.
  useEffect(() => {
    if (signedOut || loading || !watchOffered()) return;
    takeWatchPending().forEach((m) => latest.current.fromWatch(m));
  }, [signedOut, loading, dishes]);

  // Voice: "Next step" and "Go back", heard on the device itself. Listening stops when the app is hidden and on leaving.
  useEffect(() => { let live = true; if (!signedOut) cookVoiceCan().then((can) => { if (live) { setVoiceCan(can); if (can && cookVoiceOn()) setVoiceOn(true); } }); return () => { live = false; }; }, [signedOut]);
  useEffect(() => {
    if (!voiceOn || signedOut) return undefined;
    let stop = null;
    let gone = false;
    let turn = 0;        // each start has a number: an answer from an older start is ended, never kept
    let starting = false;
    const off = (words) => { if (gone) return; setVoiceOn(false); setCookVoiceOn(false); setVoiceSaid(words); };
    const begin = () => {
      if (stop || starting || gone || document.visibilityState !== 'visible') return;
      starting = true;
      turn += 1;
      const mine = turn;
      startCookVoice(
        (what) => { if (mine !== turn) return; const { act: a } = latest.current; if (what === 'next') a.next(); else a.back(); },
        () => { if (mine === turn) { stop = null; off(t('Voice stopped. Tap Voice to turn it on again.')); } },   // the microphone was taken (a call, another app)
      ).then((end) => {
        starting = false;
        if (gone || mine !== turn || document.visibilityState !== 'visible') { end(); if (!gone && document.visibilityState === 'visible') begin(); return; }
        stop = end; setVoiceSaid('');
      }).catch((err) => { starting = false; if (mine === turn) off(err?.message || t("Voice couldn't be started on this device.")); });
    };
    const seen = () => { if (document.visibilityState === 'visible') begin(); else { turn += 1; if (stop) { stop(); stop = null; } } };
    begin();
    document.addEventListener('visibilitychange', seen);
    return () => { gone = true; turn += 1; document.removeEventListener('visibilitychange', seen); if (stop) stop(); };
  }, [voiceOn, signedOut]);
  const voiceTap = () => {
    setVoiceSaid('');
    if (voiceOn) { setVoiceOn(false); setCookVoiceOn(false); return; }
    setVoiceAsk(true);
  };
  const voiceYes = () => { setVoiceAsk(false); setCookVoiceOn(true); setVoiceOn(true); };

  // A Life Is you host: the same dish open on another device (the tablet on the counter, the phone with the watch) follows
  // along. Every few seconds the places are read again and a newer one is used. It is not the person using Life Is (X-Background).
  useEffect(() => {
    if (signedOut || onDevice()) return undefined;
    const look = () => {
      if (document.visibilityState !== 'visible' || !whoRef.current) return;
      axios.get('/api/cooking/places', { headers: { 'X-Background': '1' }, quiet: true, timeout: 4000 }).then(({ data }) => {
        if (!Array.isArray(data)) return;
        for (const place of data) {
          const mine = readPlace(whoRef.current.user, place.recipe_id);
          if (mine?.pending) continue;   // a change made here is still on its way: it is newer
          adopt(place.recipe_id, place);
        }
      }).catch(() => {});
    };
    const beat = setInterval(look, 4000);
    return () => clearInterval(beat);
  }, [signedOut, adopt]);

  // ---------- adding a dish ----------

  const addDish = async (recipe) => {
    setAdding(false);
    if (dishesRef.current.some((d) => d.id === recipe.id)) { switchTo(recipe.id); return; }
    try {
      const me = whoRef.current;
      let reachable = false; let onServer = null;
      try { onServer = (await axios.get(`/api/cooking/places/${recipe.id}`)).data.place; reachable = true; } catch { /* no connection */ }
      const dish = await openOne(recipe.id, null, onServer, me, reachable);
      setList([...dishesRef.current, dish]);
      if (me && !readPlace(me.user, dish.id)) change(dish.id, () => ({}));
      switchTo(dish.id);
    } catch (err) { setProblem(errorMessage(err, t("That recipe couldn't be opened."))); }
  };

  const title = active?.title ?? '';
  const undoReady = Boolean(undo && active && undo.id === active.id);
  const small = 'min-h-[44px] rounded-full border-2 border-life-500 px-4 text-base font-semibold text-life-700 dark:border-life-300 dark:text-life-100';
  // Drawn on the page itself, not inside the app, so the sticky header cannot cover it.
  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('Cooking {title}', { title })} {...(signedOut ? { 'data-cooking-kept': '' } : { 'data-cooking': '' })}
      className="safe-top safe-sides fixed inset-0 z-50 flex flex-col overflow-hidden bg-card text-gray-900 focus:outline-none dark:bg-life-800 dark:text-life-50">
      <header className={`shrink-0 space-y-2 border-b border-life-200 px-3 dark:border-life-600 ${shape === 'wide' ? 'py-1.5' : phone ? 'pb-2 pt-2' : 'pb-2 pt-3'}`}>
        <div className={phone ? 'flex items-center gap-2' : ''}>
        <div ref={tabRow} role="tablist" aria-label={t('Dishes')} className={phone ? 'mr-auto flex min-w-0 gap-2 overflow-x-auto' : 'flex flex-wrap gap-2'}>
          {dishes.map((d) => {
            const { real, at } = stepsOf(d);
            const open = d.id === activeId;
            const canGo = open && !signedOut && !loading;
            return (
              <div key={d.id} role="presentation" className={`flex min-w-0 max-w-full items-stretch rounded-2xl border-2 ${phone ? 'shrink-0' : ''} ${open ? 'border-life-600 bg-life-700 text-white' : 'border-life-300 text-life-800 dark:border-life-500 dark:text-life-50'}`}>
              <button type="button" role="tab" aria-selected={open} onClick={() => switchTo(d.id)} data-dish={d.id}
                className={`min-w-0 rounded-2xl text-left leading-tight ${canGo ? 'pl-3 pr-1' : 'px-3'} ${shape === 'wide' ? 'flex min-h-[44px] items-center gap-2' : 'min-h-[48px] py-1'}`}>
                <span className={`block truncate ${phone ? 'max-w-[11rem]' : 'max-w-[15rem]'} text-base font-semibold`}>{d.title}</span>
                <span className="block text-sm">{real.length ? t('{n} of {total}', { n: at + 1, total: real.length }) : t('No steps')}</span>
              </button>
              {canGo && <button type="button" onClick={() => askTakeOff(d)} aria-label={t('Take {title} off', { title: d.title })} data-take-off className="flex min-h-[44px] w-11 shrink-0 items-center justify-center rounded-2xl text-xl"><span aria-hidden="true">✕</span></button>}
              </div>
            );
          })}
        </div>
        {phone && signedOut && <button type="button" onClick={onDone} className={`${small} shrink-0 bg-life-700 !text-white`}>{t('Sign in')}</button>}
        {phone && <button type="button" onClick={onDone} className={`${small} shrink-0`}>{signedOut ? t('Close') : t('Leave')}</button>}
        </div>
        {!phone && <div className="flex flex-wrap items-center gap-2">
          {!signedOut && <button type="button" onClick={() => setAdding(true)} className={small}>{t('Add a dish')}</button>}
          {!active?.alone && <button type="button" onClick={flip} className={small}>{layout === 'one' ? t('All steps') : t('One big step')}</button>}
          {voiceCan && !signedOut && <button type="button" onClick={voiceTap} aria-pressed={voiceOn} data-voice className={`${small} ${voiceOn ? 'bg-life-700 !text-white' : ''}`}>{voiceOn ? t('Voice on') : t('Voice')}</button>}
          {signedOut && <button type="button" onClick={onDone} className={`${small} bg-life-700 !text-white`}>{t('Sign in')}</button>}
          <button type="button" onClick={onDone} className={`${small} ml-auto`}>{signedOut ? t('Close') : t('Leave')}</button>
        </div>}
        {signedOut && <p role="note" className="text-sm text-gray-700 dark:text-life-100" data-signed-out-note>{t('You were signed out because nobody was using Life Is.')} {t('Your open dishes stay here. Private notes are hidden, and nothing is saved until you sign in.')}</p>}
        {ended && !noteSeen && !signedOut && (
          <p role="note" data-kept-here className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
            <span>{t('The free trial has ended, so your place is kept on this device only.')}</span>
            <button type="button" onClick={seeNote} className="min-h-[44px] rounded-full px-3 font-semibold text-life-700 underline dark:text-life-100">{t('Got it')}</button>
          </p>
        )}
        {voiceOn && !signedOut && <p role="note" data-voice-note className="text-sm text-gray-700 dark:text-life-100">{t('Listening for “Next step” and “Go back”. The sound stays on this device.')}</p>}
        {voiceSaid && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{voiceSaid}</p>}
        {!able && <p className="text-sm text-gray-600 dark:text-life-200" role="note">{t('This screen may dim on its own; tap now and then to keep it on.')}</p>}
      </header>
      {tookOff && (
        <div role="status" data-took-off className="flex shrink-0 items-center gap-3 border-b border-life-200 bg-life-50 px-4 py-1.5 dark:border-life-600 dark:bg-life-700">
          <span className="mr-auto min-w-0 truncate text-base text-gray-900 dark:text-life-50">{t('Took off {title}.', { title: tookOff.dish.title })}</span>
          <button type="button" onClick={putBack} className={`${small} shrink-0`}>{t('Put back')}</button>
        </div>
      )}
      <TimerStrip cook={cook} titleOf={titleOf} onGo={goTo} shape={shape} />
      <div className="flex min-h-0 flex-1 flex-col">
        {loading && <p className="p-4 text-lg text-gray-700 dark:text-life-100">{t('Getting your dishes ready.')}</p>}
        {!loading && problem && <p role="alert" className="p-4 text-lg text-red-700 dark:text-red-300">{problem}</p>}
        {!loading && !active && !problem && <p className="p-4 text-lg text-gray-700 dark:text-life-100">{t('No dish is open. Choose Add a dish.')}</p>}
        {!loading && !active && phone && !signedOut && <div className="px-4"><button type="button" onClick={() => setAdding(true)} className={small}>{t('Add a dish')}</button></div>}
        {active?.alone && <MealAlone dish={active} cook={cook} act={act} shape={shape} signedOut={signedOut} onAdd={phone && !signedOut ? () => setAdding(true) : null} />}
        {active && !active.alone && layout === 'one' && <OneStep dish={active} adult={who?.adult && !signedOut} cook={cook} act={act} showIng={showIng} undoReady={undoReady} shape={shape} />}
        {active && !active.alone && layout === 'all' && (
          <>
            <AllSteps dish={active} cook={cook} act={act} shape={shape} />
            <div className="flex shrink-0 gap-2 border-t border-life-200 px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 dark:border-life-600">
              <button type="button" onClick={act.finish} className="min-h-[56px] w-full rounded-full border-2 border-life-500 px-8 text-lg font-semibold text-life-700 dark:text-life-100">{t('Done cooking')}</button>
              {phone && <button type="button" onClick={() => setMore(true)} className={`${small} shrink-0`}>{t('More')}</button>}
            </div>
          </>
        )}
      </div>
      {more && phone && (
        <MoreSheet onClose={() => setMore(false)} note={cook.timers.length > 0 ? <TimerNote cook={cook} /> : null} rows={[
          active && [layout === 'one' ? t('All steps') : t('One big step'), flip],
          active && layout === 'one' && stepInfo?.cur && who?.adult && !signedOut && [t('Fix amounts'), act.openFix],
          !signedOut && [t('Add a dish'), () => setAdding(true)],
          voiceCan && !signedOut && [voiceOn ? t('Turn off Voice') : t('Voice'), voiceTap],
          active && layout === 'one' && stepInfo && stepInfo.at < stepInfo.real.length - 1 && [t('Done cooking'), act.finish],
        ].filter(Boolean)} />
      )}
      {fixing && active && stepInfo?.cur && who?.adult && <FixAmounts ended={ended} price={price} dish={active} step={stepInfo.cur} onSave={saveFix} onClear={clearFix} onClose={() => setFixing(false)} />}
      {adding && <DishPicker open={dishes.map((d) => d.id)} onPick={addDish} onClose={() => setAdding(false)} />}
      {finished && <DoneScreen finished={finished} onClose={afterDone} />}
      {askOff && <TakeOffAsk title={askOff.title} onYes={() => takeOff(askOff)} onClose={() => setAskOff(null)} />}
      {voiceAsk && <VoiceNote onYes={voiceYes} onClose={() => setVoiceAsk(false)} />}
    </div>
  , document.body);
}

/** On a phone, what is not needed at every step: a short list from the bottom, so the step keeps its room. */
function MoreSheet({ rows, note, onClose }) {
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  return (
    <div className="safe-sides fixed inset-0 z-[55] flex items-end justify-center bg-black/40" data-more onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="group" aria-label={t('More')} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-card p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-gray-900 shadow-xl dark:bg-life-800 dark:text-life-50">
        {rows.map(([words, go], i) => (
          <button key={words} ref={i === 0 ? first : null} type="button" onClick={() => { onClose(); go(); }}
            className="block min-h-[48px] w-full rounded-xl px-3 text-left text-lg font-semibold text-life-800 hover:bg-life-50 dark:text-life-50 dark:hover:bg-life-700">{words}</button>
        ))}
        {note && <div className="px-3 py-2">{note}</div>}
        <button type="button" onClick={onClose} className="mt-1 min-h-[48px] w-full rounded-full border-2 border-life-500 px-5 text-base font-semibold text-life-700 dark:border-life-300 dark:text-life-100">{t('Never mind')}</button>
      </div>
    </div>
  );
}

/** Before a dish with a timer running is taken off the screen: its timer stops with it. */
function TakeOffAsk({ title, onYes, onClose }) {
  const first = useRef(null);
  useEffect(() => { first.current?.focus(); }, []);
  return (
    <div className="safe-over fixed inset-0 z-[55] flex items-end justify-center bg-black/40 sm:items-center" data-take-off-ask>
      <div role="group" aria-label={t('Take {title} off', { title })} className="w-full space-y-3 rounded-t-2xl bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-gray-900 shadow-xl dark:bg-life-800 dark:text-life-50 sm:max-w-lg sm:rounded-2xl">
        <h2 className="break-words text-lg font-semibold text-life-800 dark:text-life-50">{t('Take {title} off?', { title })}</h2>
        <p className="text-base">{t('Its timer is still running and will stop. The recipe stays in Life Is.')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onYes} className="min-h-[48px] rounded-full bg-life-700 px-6 text-base font-semibold text-white">{t('Take it off')}</button>
          <button ref={first} type="button" onClick={onClose} className="min-h-[48px] rounded-full px-5 text-base font-semibold text-life-700 underline dark:text-life-100">{t('Never mind')}</button>
        </div>
      </div>
    </div>
  );
}

/** Before Voice is turned on the first time: what it hears, and that the sound stays on the device. */
function VoiceNote({ onYes, onClose }) {
  return (
    <div className="safe-over fixed inset-0 z-[55] flex items-end justify-center bg-black/40 sm:items-center" data-voice-ask>
      <div role="group" aria-label={t('Voice')} className="max-h-[92vh] w-full space-y-3 overflow-y-auto rounded-t-2xl bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-gray-900 shadow-xl dark:bg-life-800 dark:text-life-50 sm:max-w-lg sm:rounded-2xl">
        <h2 className="text-lg font-semibold text-life-800 dark:text-life-50">{t('Voice')}</h2>
        <p className="text-base">{t('Say “Next step” or “Go back” while you cook, and the open dish moves.')}</p>
        <p className="text-base">{t('The microphone is on only while cooking mode is open with Voice on. The sound stays on this device. Nothing is sent or kept.')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onYes} className="min-h-[48px] rounded-full bg-life-700 px-6 text-base font-semibold text-white">{t('Turn on Voice')}</button>
          <button type="button" onClick={onClose} className="min-h-[48px] rounded-full px-5 text-base font-semibold text-life-700 underline dark:text-life-100">{t('Not now')}</button>
        </div>
      </div>
    </div>
  );
}

/** A searchable list of the recipes, to open another dish. */
function DishPicker({ open, onPick, onClose }) {
  const [recipes, setRecipes] = useState(null);
  const [query, setQuery] = useState('');
  const box = useRef(null);
  const hidden = useAboveKeyboard(box);
  useEffect(() => { axios.get('/api/kitchen/recipes').then(({ data }) => setRecipes(data)).catch(() => setRecipes([])); }, []);
  const shown = (recipes ?? []).filter((r) => r.title.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="safe-over fixed inset-0 z-[55] flex items-end justify-center bg-black/40 sm:items-center" style={hidden} data-picker>
      <div ref={box} role="group" aria-label={t('Add a dish')} className="flex max-h-[min(92vh,100%)] w-full flex-col rounded-t-2xl bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-gray-900 shadow-xl dark:bg-life-800 dark:text-life-50 sm:max-w-lg sm:rounded-2xl">
        <h2 className="mb-2 text-lg font-semibold text-life-800 dark:text-life-50">{t('Add a dish')}</h2>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('Find a recipe')} placeholder={t('Find a recipe')} autoFocus
          className="mb-2 min-h-[48px] w-full rounded-xl border-2 border-life-300 bg-card px-3 text-base text-gray-900 dark:border-life-500 dark:bg-life-900 dark:text-life-50" />
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {recipes === null && <li className="py-2 text-base text-gray-700 dark:text-life-100">{t('Looking.')}</li>}
          {recipes !== null && shown.length === 0 && <li className="py-2 text-base text-gray-700 dark:text-life-100">{recipes.length ? t('No recipe has those words.') : t('No recipes yet. Add one on the Recipes page first.')}</li>}
          {shown.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onPick(r)} className="min-h-[48px] w-full rounded-xl px-3 text-left text-lg hover:bg-life-50 dark:hover:bg-life-700">
                {r.title}{open.includes(r.id) && <span className="ml-2 text-sm text-gray-600 dark:text-life-200">{t('open')}</span>}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onClose} className="mt-3 min-h-[48px] self-start rounded-full px-5 text-base font-semibold text-life-700 underline dark:text-life-100">{t('Not now')}</button>
      </div>
    </div>
  );
}

/** After Done cooking: a screen that can be skipped. A note for next time (kept with the recipe, so not for a meal with none), and marking the meal cooked when the dish came from The week. */
function DoneScreen({ finished, onClose }) {
  const [note, setNote] = useState('');
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooked, setCooked] = useState(false);
  const [noted, setNoted] = useState(false);
  const saveNote = async () => {
    setBusy(true); setProblem('');
    try { await axios.post(`/api/cooking/recipes/${finished.id}/note`, { note: note.trim() }); setNoted(true); setSaid(t('Saved to the recipe’s notes.')); setNote(''); } catch (err) { setProblem(errorMessage(err, t("The note couldn't be saved."))); }
    setBusy(false);
  };
  const markCooked = async () => {
    setBusy(true); setProblem('');
    try {
      const { data } = await axios.post(`/api/kitchen/plan/${finished.mealPlanId}/cooked`);
      setCooked(true);
      setSaid(finished.alone ? t('Marked as cooked.') : data.check_by_hand?.length ? `${t('Taken out of the pantry.')} ${t('Check these by hand: {foods}.', { foods: data.check_by_hand.join(', ') })}` : t('Taken out of the pantry.'));
    } catch (err) { setProblem(errorMessage(err, t("Couldn't save"))); }
    setBusy(false);
  };
  const started = noted || cooked;
  return (
    <div className="safe-top safe-sides safe-bottom fixed inset-0 z-[56] overflow-y-auto bg-card dark:bg-life-800" data-done-screen>
      <div role="group" aria-label={t('Done cooking')} className="mx-auto max-w-lg space-y-4 px-4 pb-10 pt-8">
        <h2 className="break-words text-2xl font-semibold text-life-800 dark:text-life-50">{t('{title} is done', { title: finished.title })}</h2>
        {!finished.alone && <p className="text-base text-gray-700 dark:text-life-100">{t('Its place is cleared. You can skip the rest.')}</p>}
        {!finished.alone && <section className="space-y-2">
          <label htmlFor="cook-note" className="block text-lg font-semibold text-life-700 dark:text-life-200">{t('A note for next time')}</label>
          <textarea id="cook-note" value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1000}
            className="w-full rounded-xl border-2 border-life-300 bg-card px-3 py-2 text-base text-gray-900 dark:border-life-500 dark:bg-life-900 dark:text-life-50" />
          <button type="button" disabled={busy || !note.trim()} onClick={saveNote} className="min-h-[48px] rounded-full bg-life-700 px-6 text-base font-semibold text-white disabled:opacity-50">{t('Save note')}</button>
        </section>}
        {finished.mealPlanId && !cooked && (
          <section className="space-y-2">
            <p className="text-base text-gray-700 dark:text-life-100">{finished.alone ? t('This meal is from The week.') : t('This dish is from The week. Marking it cooked takes what it used out of the pantry.')}</p>
            <button type="button" disabled={busy} onClick={markCooked} className="min-h-[48px] rounded-full border-2 border-life-500 px-6 text-base font-semibold text-life-700 disabled:opacity-50 dark:border-life-300 dark:text-life-100">{t('Mark meal cooked')}</button>
          </section>
        )}
        {said && <p role="status" className="rounded-lg bg-life-50 px-3 py-2 text-base text-life-800 dark:bg-life-700 dark:text-life-100">{said}</p>}
        {problem && <p role="alert" className="text-base text-red-700 dark:text-red-300">{problem}</p>}
        <button type="button" onClick={() => onClose(Boolean(problem))} className="min-h-[56px] w-full rounded-full bg-gradient-to-br from-life-500 to-life-700 px-8 text-lg font-semibold text-white shadow-md">{started ? t('Close') : t('Skip')}</button>
      </div>
    </div>
  );
}

/**
 * Cooking on the Lock Screen of an Android phone, from the pages' side: a card that stays while a dish is open, with the
 * step and the timer that ends next. On Android 16 and up Android may also put the timer at the top of the screen (a "Live
 * Update"); before that it is a quiet notification. Drawn by CookCard.java, through the plugin in LifeIsCooking.java.
 * The iPhone has its own (LifeIsWatch.swift). watchCook.js decides when either is shown.
 *
 * Off until the person turns on "Cooking on the Lock Screen" in Settings (LOCK_ANDROID says what shows and where). Other
 * people can see it, so with "Show the dish and step" unchecked the card has only "Step 3 of 8" and the timer.
 *
 * In a browser a walk-through can hand in a stand-in for the plugin as window.lifeisTryCookCard (show and clear).
 * Never run on a real phone yet.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export const LOCK_ANDROID = {
  sends: "While you cook, Life Is shows the dish, your step and your timers on this phone's Lock Screen and at the top of the screen, where others can see them. Android may also show them on a watch paired with this phone. You can hide the dish and step.",
};

let plugin = null;
/** The plugin (or a walk-through's stand-in), or null anywhere but the Android app. */
export function reachCard() {
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() !== 'android') return null;
    if (!plugin) plugin = registerPlugin('LifeIsCooking');
    return plugin;
  }
  return (typeof window !== 'undefined' ? window.lifeisTryCookCard : undefined) ?? null;
}

const cut = (words, most) => { const s = String(words ?? ''); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };

/**
 * What the card says, made from the cooking picture (watchPicture in watchCook.js), or null when nothing is cooking.
 * Without `names` there is no dish, step or timer name in it at all. `timers` are the times they end, soonest first.
 */
export function cookCard(picture, names, color, now = Date.now()) {
  const dish = picture.dishes.find((d) => d.id === picture.active) ?? picture.dishes[0];
  const at = Math.max(0, dish?.steps.findIndex((s) => s.p === dish.step) ?? 0);
  const step = dish?.steps[at];
  const timers = picture.timers.filter((tm) => tm.ends > now).sort((a, b) => a.ends - b.ends).slice(0, 3);
  if (!step && !timers.length) return null;
  const w = picture.words;
  return {
    title: step ? w.stepOf.replace('{n}', at + 1).replace('{total}', dish.steps.length) : w.cooking,
    text: names ? cut(step ? step.text : timers[0].label, 160) : '',
    dish: names && step ? cut(dish.title, 60) : '',
    chip: step ? `${at + 1}/${dish.steps.length}` : '',
    cooking: Boolean(step),
    timers: timers.map((tm) => tm.ends),
    done: w.done,
    channel: w.channel,
    color,
  };
}

/** Shows the card, changes it, or takes it away (null). */
export function showCard(card) {
  const phone = reachCard();
  if (!phone) return;
  try { Promise.resolve(card ? phone.show({ card: JSON.stringify(card) }) : phone.clear()).catch(() => {}); } catch { /* no card: cooking goes on */ }
}

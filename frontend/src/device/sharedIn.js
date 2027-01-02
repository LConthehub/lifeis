/**
 * "Share, then Life Is" from a browser or another app, in the phone apps. The phone keeps what was shared until Life Is
 * asks for it (LifeIsSharedIn.java, or the share extension ios/App/ShareExt and LifeIsSharedIn.swift), then forgets it.
 * take() answers { text, page, left }: the oldest one, the recipe Safari read from the open page (iPhone and iPad only), and how many more are kept. It opens as a draft on the Recipes page (recipeShared.js). Nothing is saved until the person saves it.
 *
 * In a browser a walk-through can hand in a stand-in for the plugin as window.lifeisTrySharedIn ({ take, addListener }).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { readShared, recipeShared } from '../recipeShared.js';

const standIn = () => (typeof window !== 'undefined' && !Capacitor.isNativePlatform() ? window.lifeisTrySharedIn : undefined);

/** Looks now, and again each time Life Is comes to the front. `goTo` opens a page of the app. */
export async function followShares(goTo) {
  const phone = standIn() ?? (Capacitor.isNativePlatform() ? registerPlugin('LifeIsSharedIn') : null);
  if (!phone) return;
  const look = async () => {
    const got = await phone.take().catch(() => null);
    const shared = readShared(got?.text);
    if (!shared) return;
    if (shared.url && got.page) shared.page = String(got.page);
    recipeShared.give(shared, Number(got.left) || 0);
    goTo('/recipes');
  };
  recipeShared.from(look);
  phone.addListener('shared', look);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  await look();
}

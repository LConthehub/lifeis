import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { onDevice, unlockTools } from '../where';
import Modal from './ui';
import UnlockButtons from './UnlockButtons';
import { plural, t } from '../lang.js';

/**
 * Where the one-time unlock stands, for the screens that need to know. Only in the app keeping things on the phone:
 * a Life Is someone hosts, and the app connected to one, never have a limit, so everything here answers "no limit" there.
 *
 * Answer from GET /api/access: { state: 'unlocked'|'unstarted'|'trial'|'ended', days_left, trial_days, price,
 * recipes: null | { kept, free, warn_from } }. It is asked again after buying or restoring (the 'lifeis-access' event).
 */
export function useAccess() {
  const [access, setAccess] = useState(null);
  const look = useCallback(() => {
    if (!onDevice()) return Promise.resolve();
    return axios.get('/api/access').then(({ data }) => setAccess(data)).catch(() => {});
  }, []);
  useEffect(() => {
    look();
    window.addEventListener('lifeis-access', look);
    return () => window.removeEventListener('lifeis-access', look);
  }, [look]);
  return access;
}

/** Tells every screen listening to look again (after a recipe was kept or deleted, or after buying). */
export const accessChanged = () => window.dispatchEvent(new Event('lifeis-access'));

/** The link to the unlock in Settings, worded for the phone (buy) or the Windows version (a code). */
export function UnlockLink({ className = '' }) {
  return <Link to="/settings#unlock" className={`inline-flex min-h-11 items-center whitespace-nowrap font-semibold underline decoration-life-300 decoration-2 underline-offset-4 hover:decoration-life-600 dark:decoration-life-500 ${className}`}>{unlockTools()?.mode() === 'windows' ? t('How to unlock') : t('Unlock Life Is')}</Link>;
}

/**
 * How many free recipes there are, from the access answer: { limited, kept, free, left, near, full }.
 * With no limit (hosted, unlocked, or not asked yet) `limited` is false and nothing else is true.
 */
export function useRecipeRoom() {
  const access = useAccess();
  const r = access?.recipes;
  if (!r) return { limited: false, kept: 0, free: 0, left: 0, near: false, full: false, price: access?.price };
  const left = Math.max(0, r.free - r.kept);
  return { limited: true, kept: r.kept, free: r.free, left, near: r.kept >= r.warn_from && left > 0, full: left === 0, price: access?.price };
}

/** Under a form that was refused for the limit: the way to unlock, with the person's words still above it. */
export function NeedUnlock({ price }) {
  const access = useAccess();
  return <UnlockButtons price={price ?? access?.price} />;
}

/** "You have your 25 free recipes. ..." with the buttons to unlock. Shown in place of a form that could not be saved. */
export function FullNote({ free, price }) {
  return (
    <div data-recipes-full className="space-y-1">
      <p className="text-sm text-gray-800 dark:text-life-50">{t('You have your {free} free recipes. All of them stay yours to open, change and cook. Unlock for {price}, once, to add more, or delete one to make room.', { free, price })}</p>
      <UnlockButtons price={price} />
    </div>
  );
}

/** Before a file or a paste is brought in: it holds more new recipes than the free ones left. Says so first, and no import button follows. */
export function TooMany({ n, free, price }) {
  return (
    <div data-recipes-too-many className="space-y-1 rounded-lg bg-honey-100 px-3 py-2 text-honey-700">
      <p className="text-sm">{plural(n, 'This file has {n} new recipe. Life Is keeps {free} free. Unlock first to bring them all in.', 'This file has {n} new recipes. Life Is keeps {free} free. Unlock first to bring them all in.', { free })}</p>
      <UnlockButtons price={price} />
    </div>
  );
}

/** The one quiet line on the Recipes page, from 20 recipes on: "3 free recipes left" and the way to unlock. */
export function RecipesLeftLine({ room }) {
  if (!room.limited || !room.near) return null;
  return (
    <p data-recipes-left className="text-sm text-gray-600 dark:text-life-200">
      {plural(room.left, '{n} free recipe left', '{n} free recipes left')} <UnlockLink className="ml-1" />
    </p>
  );
}

/**
 * One small sheet for a feature that is part of the unlock, once the trial has ended. Nothing the person entered goes.
 * `feature` is the feature's name, already in the person's language.
 */
export function PaidNote({ feature, price, onClose }) {
  return (
    <Modal title={t('Part of the unlock')} onClose={onClose}>
      <PaidInline feature={feature} price={price} />
    </Modal>
  );
}

/** The same words, in place on the page (a way of importing, a tab), with no sheet over it. */
export function PaidInline({ feature, price }) {
  return (
    <div data-paid-note className="space-y-1">
      <p className="text-sm text-gray-800 dark:text-life-50">{t('{feature} is part of the unlock. Your trial has ended. Everything you entered is still here.', { feature })}</p>
      <UnlockButtons price={price} />
    </div>
  );
}

/**
 * For a button on a feature that changes nothing by itself (it has no request the app can refuse): `run(name, go)` makes the
 * handler. While the state is unstarted or trial it just goes (using one does not start the trial). Once the trial has ended it
 * opens the note instead. Put `note` somewhere in the page. Off the phone app it always goes.
 */
export function useFeatureGate() {
  const access = useAccess();
  const [feature, setFeature] = useState(null);
  const ended = access?.state === 'ended';
  const run = (name, go) => (...args) => { if (ended) setFeature(name); else go(...args); };
  const note = feature && ended ? <PaidNote feature={feature} price={access.price} onClose={() => setFeature(null)} /> : null;
  return { run, note, ended, price: access?.price };
}

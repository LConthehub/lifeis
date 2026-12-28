/**
 * The pages whose part of Life Is the one-time unlock covers, in the app keeping things on the phone. Free pages inside the same
 * section (check-in, checkups, the incident log, jottings) and the everyday kitchen (recipes, the week, groceries, the pantry) are not here.
 * Keep it true to PAID_PARTS in core/src/access.ts (pages never import from core, so this is a small copy, by page address).
 */
const COVERED = ['/things', '/routines', '/day-counts', '/measures', '/medicines', '/care', '/garden', '/manual', '/projects', '/calendar', '/mail', '/plans', '/media', '/money'];

/** Whether a page address belongs to a covered part. */
export const coversPath = (pathname) => COVERED.some((one) => pathname === one || pathname.startsWith(`${one}/`));

/** Whether a button reads like one that adds something: the app's add buttons all start with "+ " ("+ Add", "+ New", "+ Spent"), in every language. */
export const isAddButton = (words) => /^\+\s\S/.test((words ?? '').trim());

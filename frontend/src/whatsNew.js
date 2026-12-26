import { t } from './lang.js';

/**
 * The note shown once after an update (components/WhatsNewDialog.jsx). For each release: a new `id` (small letters, numbers and
 * dashes) and 2 to 4 short lines, each with where to find it, and their Spanish in lang/es/whats-new.js. A release with
 * nothing worth saying keeps the old id, and then nobody sees anything. `unlock` marks what needs the unlock on a phone.
 */
export const whatsNewNote = () => ({
  id: '2027-01',
  lines: [
    { title: t('House wishlist'), more: t('One list of what you want for the house. It is under Things.'), unlock: true },
    { title: t('Cleaning by room'), more: t('Pick the jobs, and let people take turns. It is in Upkeep, with the ready-made sets.'), unlock: true },
    { title: t('Nutrition on recipes'), more: t('Calories and more, worked out from the ingredients.'), unlock: true },
    { title: t('Five more themes'), more: t('They are in Settings, under Look.'), unlock: true },
  ],
});

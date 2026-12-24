// The words of a request for "Ask my AI app", built on this device from the parts the person checked. The page shows all
// of it before it is shared or copied. The four labels are what core/src/askApp.ts reads in the answer, so they are the
// same in every language and are never translated.
import { dateLocale, plural, t } from './lang.js';
import { fromDateInput } from './components/ui';

const list = (lines) => lines.map((line) => `- ${line}`).join('\n');
const dayLine = (day) => `${fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric' })} (${day})`;
const answerIn = (lines) => `${t('Put your answer in one code block with only lines like these, and END as the last line:')}\n${lines.join('\n')}\nEND`;

/** A request for dinners. `facts` is GET /api/assistant/app/dinners; `parts` says which of them go in; `also` is what the person typed. */
export function dinnersRequest(facts, parts, also = '') {
  const pantry = parts.pantry && facts.pantry.length > 0;
  const recipes = parts.recipes && facts.recipes.length > 0;
  const soon = pantry && facts.use_soon.length > 0;
  const how = [
    t('Pick one dinner for each day.'),
    recipes ? t('Use my saved recipes first, with their names exactly as written here. Give a new idea a short, plain name.') : t('Give each dinner a short, plain name.'),
    ...(pantry ? [soon ? t('Use the food I have, starting with what to use soon.') : t('Use the food I have first.')] : []),
    pantry ? t('Then list only what I still need to buy.') : t('Then list what I need to buy.'),
  ];
  return [
    t('Please plan dinners for me. My home app will read your answer line by line, so please keep to the format at the end.'),
    `${t('Days that need a dinner:')}\n${list(facts.open_days.map(dayLine))}`,
    ...(pantry ? [`${t('Food I have:')}\n${list(facts.pantry.map((p) => (p.amount ? `${p.name} (${p.amount})` : p.name)))}`] : []),
    ...(soon ? [`${t('Use soon:')}\n${list(facts.use_soon)}`] : []),
    ...(recipes ? [`${t('My saved recipes:')}\n${list(facts.recipes)}`] : []),
    ...(also.trim() ? [`${t('Also:')} ${also.trim()}`] : []),
    `${t('How to plan:')}\n${list(how)}`,
    `${answerIn([`DINNER: ${facts.open_days[0]} | ${t('name of the dinner')}`, `GROCERY: ${t('amount and name of the food')}`])}`,
    `${plural(facts.open_days.length, 'Write {n} DINNER line, for the day above.', 'Write {n} DINNER lines, one for each day above.')} ${t('Write one GROCERY line for each thing to buy. Write END once, after everything else.')}`,
  ].join('\n\n');
}

/** A request for what is on a shelf. It holds nothing from the person's records. */
export function shelfRequest() {
  return [
    t("I'm adding a photo of a shelf. Please list the things you can see in it. My home app will read your answer line by line, so please keep to the format at the end."),
    list([
      t('Give each thing a short, plain name. Add the brand or size only if you can read it.'),
      t('List each thing once.'),
      t("Leave out anything you can't make out. Don't guess."),
      t('Leave out people, papers and mail.'),
    ]),
    `${answerIn([`THING: ${t('Cordless drill')}`, `THING: ${t('Wood glue')}`])}`,
  ].join('\n\n');
}

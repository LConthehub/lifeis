import { cardClass } from './ui';
import { plural, t } from '../lang.js';
import { collectionTotals, dollarsText } from './collectionTools';

/**
 * What the titles shown come to: how many, what they cost and what they are worth now, all from the prices the
 * person typed. A copy is worth the value typed for it, or else what it cost; copies with neither are counted,
 * not guessed at. Nothing here is looked up.
 */
export default function CollectionSummary({ titles }) {
  const totals = collectionTotals(titles);
  if (totals.titles === 0) return null;
  const priced = totals.cost_cents > 0 || totals.worth_cents > 0;
  const stat = (label, value) => (
    <div className="min-w-[7rem]">
      <dt className="text-xs text-gray-500 dark:text-life-300">{label}</dt>
      <dd className="text-base font-semibold text-life-800 dark:text-life-50">{value}</dd>
    </div>
  );
  return (
    <section aria-label={t('What it all comes to')} className={`${cardClass} !p-3`}>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        {stat(t('Titles'), totals.titles)}
        {stat(t('Copies'), totals.copies)}
        {priced && stat(t('Cost'), dollarsText(totals.cost_cents))}
        {priced && stat(t('Worth now'), dollarsText(totals.worth_cents))}
        {priced && stat(t('Difference'), `${totals.difference_cents > 0 ? '+' : ''}${dollarsText(totals.difference_cents)}`)}
      </dl>
      <p className="mt-2 text-xs text-gray-500 dark:text-life-300">
        {priced
          ? `${t('Worth uses the value you typed for a copy, or else what it cost. The difference counts copies that have a cost.')} ${totals.unvalued === 0 ? t('Every copy has one or the other.') : plural(totals.unvalued, '{n} copy has no cost or value typed, and is not counted.', '{n} copies have no cost or value typed, and are not counted.')}`
          : `${t("No prices typed yet. Add what a copy cost, and what it's worth now, on the copy.")}${totals.copies ? ` ${plural(totals.unvalued, '{n} copy has no value.', '{n} copies have no value.')}` : ''}`}
      </p>
    </section>
  );
}

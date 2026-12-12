import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import { buttonClass, cardClass, errorMessage } from '../components/ui';
import { useSignInKind } from '../components/signInKind';
import { dateLocale, plural, t } from '../lang.js';

const longDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * Where a jar label's scan code opens: the batch it came from, and a button to use one jar from its pantry line.
 * It is an address inside this Life Is. Someone who is not signed in sees the sign-in page first, and nothing else.
 */
export default function BatchPage() {
  const { id } = useParams();
  const adult = useSignInKind() === 'adult';
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  useEffect(() => { axios.get(`/api/kitchen/pantry/preserving/${id}`).then(({ data }) => setBatch(data)).catch(() => setBatch(false)); }, [id]);
  if (batch === null) return null;
  if (batch === false) {
    return (
      <div className={`${cardClass} space-y-2 text-sm text-gray-700 dark:text-life-100`}>
        <p>{t("That batch isn't here. It may have been deleted.")}</p>
        <Link to="/pantry" className="inline-flex min-h-[44px] items-center underline">{t('Back to the pantry')}</Link>
      </div>
    );
  }
  const open = async () => {
    setError(''); setSaid('');
    try {
      const { data } = await axios.post(`/api/kitchen/pantry/preserving/${id}/open-one`);
      setBatch(data);
      setSaid(data.left > 0 ? plural(data.left, 'Opened one. {n} left.', 'Opened one. {n} left.') : t('Opened the last one.'));
    } catch (err) { setError(errorMessage(err, t("Couldn't save. Try again."))); }
  };
  return (
    <div className="space-y-4" data-batch-page>
      <Link to="/pantry" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Pantry')}</Link>
      <section className={`${cardClass} space-y-2`}>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{batch.what}</h1>
        <p className="text-sm text-gray-700 dark:text-life-100">{batch.method} · {t('put up {day}', { day: longDate(batch.made_on) })}</p>
        <p className="text-sm text-gray-800 dark:text-life-50">
          {t('Made {what}', { what: `${batch.count} ${batch.unit}${batch.count === 1 ? '' : 's'}` })}{batch.size ? `, ${batch.size}` : ''}. {batch.left > 0 ? plural(batch.left, '{n} left.', '{n} left.') : t('None left.')}
          {batch.unsealed > 0 ? ` ${plural(batch.unsealed, "{n} didn't seal.", "{n} didn't seal.")}` : ''}
        </p>
        {(batch.source || batch.use_by || batch.note || batch.gear) && (
          <p className="text-xs text-gray-600 dark:text-life-200">
            {[batch.source && t('Recipe: {name}', { name: batch.source }), batch.gear && t('Made in: {name}', { name: batch.gear.name }), batch.use_by && t('Use by {day}', { day: longDate(batch.use_by) }), batch.note].filter(Boolean).join('. ')}
          </p>
        )}
        {adult && (
          <div className="space-y-2 pt-1">
            <button type="button" disabled={batch.left < 1} onClick={open} className={`${buttonClass} min-h-[44px] disabled:opacity-50`}>{t('We opened one')}</button>
            <p className="text-xs text-gray-600 dark:text-life-200">{t('This uses one from the pantry, the same as changing the amount there.')}</p>
          </div>
        )}
        {said && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said}</p>}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      </section>
    </div>
  );
}

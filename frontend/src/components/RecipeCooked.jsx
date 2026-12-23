import { useState } from 'react';
import axios from 'axios';
import CookLook from './CookLook';
import { LeftoverAsk } from './Leftovers';
import Modal, { buttonClass, cardClass, errorMessage, inputClass, quietButtonClass } from './ui';
import { dateLocale, plural, t } from '../lang.js';
import NoteText from './NoteText';

/** "2046-03-05" as "Mar 5". A day from another year shows the year too. */
function dayWords(day) {
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString(dateLocale(), d.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * The days a recipe was cooked, newest first, each with its short note. "Cooked it" keeps today and the note.
 * Taking what it used out of the pantry is the same look The week uses (CookLook); it is a separate choice.
 */
export default function RecipeCooked({ recipe, servings, onChanged }) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [look, setLook] = useState(false);
  const [said, setSaid] = useState('');
  const [undo, setUndo] = useState(null);
  const [ask, setAsk] = useState(0);                 // counts up each time something was cooked, so the leftovers question comes back
  const save = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await axios.post(`/api/kitchen/recipes/${recipe.id}/cooked`, { note: note.trim() || null });
      setNote(''); setAdding(false); setAsk((n) => n + 1); onChanged();
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const remove = async (c) => {
    setError('');
    try { await axios.delete(`/api/kitchen/cooked/${c.id}`); onChanged(); } catch (err) { setError(errorMessage(err, t("Couldn't remove it"))); }
  };
  const cooked = (data) => {
    const n = data.taken.length;
    setSaid(`${n === 0 ? t('Nothing came out of the pantry.') : plural(n, '{n} thing came out of the pantry.', '{n} things came out of the pantry.')}${data.check_by_hand.length ? ` ${t('Check these by hand: {foods}.', { foods: data.check_by_hand.join(', ') })}` : ''}`);
    setUndo(n > 0 ? data.taken : null);
    setLook(false);
    setAsk((n) => n + 1);
  };
  const putBack = async () => {
    try {
      const { data } = await axios.post('/api/kitchen/cook/undo', { taken: undo });
      setSaid(data.not_put_back.length ? t('Put back, except {foods}. Change those by hand.', { foods: data.not_put_back.join(', ') }) : t('Put back.'));
    } catch (err) { setSaid(errorMessage(err, t("Couldn't put it back"))); }
    setUndo(null);
  };
  return (
    <section className={cardClass} data-section="cooked">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Cooked')}</h2>
        {!adding && <button type="button" onClick={() => setAdding(true)} className={quietButtonClass}>{t('Cooked it')}</button>}
      </div>
      {adding && (
        <form onSubmit={save} className="mt-2 space-y-2" data-cooked-form>
          <label className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Add a short line, if you like (less salt, kid ate it all)')}
            <input autoFocus value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass}>{t('Save today')}</button>
            <button type="button" onClick={() => { setAdding(false); setNote(''); }} className={quietButtonClass}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {recipe.cooked.length === 0
        ? <p className="mt-2 text-sm text-gray-600 dark:text-life-100">{t('Not cooked yet. Tap Cooked it to keep today, with a line for next time.')}</p>
        : (
          <ul className="mt-2 divide-y divide-life-50 dark:divide-life-700" data-cooked-list>
            {recipe.cooked.map((c) => (
              <li key={c.id} className="flex items-start gap-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-gray-800 dark:text-life-50">{dayWords(c.day)}</span>
                  {c.note && <span className="block break-words text-gray-700 dark:text-life-100"><NoteText of={c.note} /></span>}
                </span>
                <button type="button" onClick={() => remove(c)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-500 hover:text-red-600 dark:text-life-300" aria-label={t('Remove {day}', { day: dayWords(c.day) })}>{t('Remove')}</button>
              </li>
            ))}
          </ul>
        )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm">
        <button type="button" onClick={() => setLook(true)} className="inline-flex min-h-11 items-center text-life-600 hover:underline dark:text-life-200">{t('Take what it used out of the pantry')}</button>
        {said && <span className="text-xs text-gray-600 dark:text-life-200" data-cook-said>{said}</span>}
        {undo && <button type="button" onClick={putBack} className="inline-flex min-h-11 items-center text-sm text-life-600 underline dark:text-life-200">{t('Put it back')}</button>}
      </div>
      {ask > 0 && <div className="mt-1"><LeftoverAsk key={ask} recipe={{ id: recipe.id, title: recipe.title }} /></div>}
      {look && <Modal title={t('Cooked: {title}', { title: recipe.title })} onClose={() => setLook(false)}><CookLook target={{ recipe_id: recipe.id, servings: servings || null }} onDone={cooked} /></Modal>}
    </section>
  );
}

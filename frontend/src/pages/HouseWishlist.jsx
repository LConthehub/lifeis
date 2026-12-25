import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import SubChips, { THING_CHIPS } from '../components/SubChips';
import Icon, { Dots } from '../components/Icon';
import Modal, { Field, buttonClass, cardClass, errorMessage, inputClass, quietButtonClass, shortDay } from '../components/ui';
import { money } from '../components/Records';
import NoteText from '../components/NoteText';
import { useSignInKind } from '../components/signInKind';
import { ItemForm } from './Things';
import { t } from '../lang.js';

/**
 * What the household wants for the house: one list for everyone (core/src/houseWishlist.ts). Adults change anything and mark
 * things bought; a bought one can go into Things, with its place. A kid adds, changes only what they added, and sees no prices.
 */
export default function HouseWishlistPage() {
  const kid = useSignInKind() === 'kid';
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);   // {} for a new one, or the wish being changed
  const [adding, setAdding] = useState(null);     // the bought wish going into Things
  const [kinds, setKinds] = useState([]);
  const [places, setPlaces] = useState([]);
  const load = useCallback(() => {
    axios.get('/api/house-wishlist').then(({ data }) => { setList(data); setFailed(''); }).catch((err) => setFailed(errorMessage(err, t("Couldn't open the list"))));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (failed && !list) return <p className="text-sm text-red-600" role="alert">{failed}</p>;
  if (!list) return null;
  const change = async (wish, body) => {
    setError('');
    try { setList((await axios.put(`/api/house-wishlist/${wish.id}`, body)).data); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
  };
  const toThings = async (wish) => {
    setError('');
    try {
      const [k, p] = await Promise.all([axios.get('/api/things/kinds'), axios.get('/api/things/places')]);
      setKinds(k.data); setPlaces(p.data); setAdding(wish);
    } catch (err) { setError(errorMessage(err, t("Couldn't open that"))); }
  };
  const wanted = list.items.filter((i) => !i.bought_on);
  const bought = list.items.filter((i) => i.bought_on).sort((a, b) => b.bought_on.localeCompare(a.bought_on) || b.id - a.id);
  const row = (wish) => (
    <li key={wish.id} className="py-3" data-house-wish={wish.label}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-words text-sm font-medium text-gray-800 dark:text-life-50">{wish.label}</span>
        {wish.cents !== null && <span className="text-sm text-gray-600 dark:text-life-200">{money(wish.cents)}</span>}
      </div>
      {(wish.store || wish.added_by || wish.bought_on) && (
        <p className="text-xs text-gray-600 dark:text-life-200">
          <Dots parts={[wish.bought_on && t('Bought {day}', { day: shortDay(wish.bought_on) }), wish.store, wish.added_by && (wish.mine ? t('Added by you') : t('Added by {name}', { name: wish.added_by }))]} />
        </p>
      )}
      {wish.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-life-100"><NoteText of={wish.note} /></p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {list.can_buy && !wish.bought_on && <button type="button" onClick={() => change(wish, { bought: true })} aria-label={t('Bought: {name}', { name: wish.label })} className={quietButtonClass}>{t('Bought')}</button>}
        {wish.in_their_things && <span className="text-sm text-gray-600 dark:text-life-200" data-in-their-things>{t("In someone else's Things")}</span>}
        {list.can_buy && wish.bought_on && !wish.in_their_things && (wish.thing
          ? <Link to={`/things/${wish.thing.id}`} className={quietButtonClass}><Icon of="thing" /> {t('See it in Things')}</Link>
          : <button type="button" onClick={() => toThings(wish)} aria-label={t('Add {name} to Things', { name: wish.label })} className={quietButtonClass}>{t('Add to Things')}</button>)}
        {list.can_buy && wish.bought_on && !wish.thing && !wish.in_their_things && <button type="button" onClick={() => change(wish, { bought: false })} aria-label={t('Not bought yet: {name}', { name: wish.label })} className="min-h-11 px-1 text-sm text-life-700 underline dark:text-life-200">{t('Not bought yet')}</button>}
        {wish.link && <a href={wish.link} target="_blank" rel="noreferrer" aria-label={t('Open the link for {name}', { name: wish.label })} className="inline-flex min-h-11 items-center px-1 text-sm text-life-700 underline dark:text-life-200">{t('See the link')}</a>}
        {wish.can_change && <button type="button" onClick={() => setEditing(wish)} aria-label={t('Change {name}', { name: wish.label })} className="ml-auto min-h-11 px-1 text-sm text-life-700 underline dark:text-life-200">{t('Change')}</button>}
      </div>
    </li>
  );
  return (
    <div className="space-y-4" data-house-wishlist data-keep-controls>
      {!kid && <SubChips items={THING_CHIPS} label={t('Things and licenses')} />}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('House wishlist')}</h1>
        <button type="button" onClick={() => setEditing({})} className={buttonClass}>{t('+ Add')}</button>
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <section className={cardClass} aria-label={t('Wanted')}>
        {wanted.length === 0
          ? <p className="text-sm text-gray-700 dark:text-life-100">{bought.length > 0 ? t('Nothing wanted right now.') : t('Add something you want for the house, so everyone can see it.')}</p>
          : <ul className="-my-3 divide-y divide-life-100 dark:divide-life-700">{wanted.map(row)}</ul>}
      </section>
      {bought.length > 0 && (
        <section className={cardClass} aria-label={t('Bought')}>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Bought')}</h2>
          <ul className="-mb-3 divide-y divide-life-100 dark:divide-life-700">{bought.map(row)}</ul>
        </section>
      )}
      {editing && (
        <Modal title={editing.id ? editing.label : t('Add to the house wishlist')} onClose={() => setEditing(null)}>
          <WishForm wish={editing} prices={list.can_buy} onDone={(data) => { setList(data); setEditing(null); }} />
        </Modal>
      )}
      {adding && (
        <Modal title={t('Add a thing')} onClose={() => setAdding(null)}>
          <ItemForm item={{ name: adding.label, note: adding.note }} kinds={kinds} places={places} onPlaces={setPlaces}
            onDone={async (saved) => { const wish = adding; setAdding(null); if (saved?.id) await change(wish, { item_id: saved.id }); }} />
        </Modal>
      )}
    </div>
  );
}

function WishForm({ wish, prices, onDone }) {
  const [form, setForm] = useState({ label: wish.label || '', price: wish.cents != null ? (wish.cents / 100).toFixed(2) : '', store: wish.store || '', link: wish.link || '', note: wish.note || '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const typed = form.price.trim().replace(/[$,\s]/g, '');
    if (typed && !/^\d+(\.\d{1,2})?$/.test(typed)) { setError(t('The price is a number, like 649.00')); return; }
    // A web address typed without its start ("example.com/lamp") still works.
    const link = form.link.trim() && !/^[a-z][a-z0-9+.-]*:/i.test(form.link.trim()) ? `https://${form.link.trim()}` : form.link.trim();
    const body = { label: form.label, store: form.store || null, link: link || null, note: form.note || null, ...(prices ? { cents: typed ? Math.round(Number(typed) * 100) : null } : {}) };
    try { onDone((wish.id ? await axios.put(`/api/house-wishlist/${wish.id}`, body) : await axios.post('/api/house-wishlist', body)).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const remove = async () => {
    if (!window.confirm(t('Take {name} off the house wishlist? It stays in the trash for 30 days.', { name: wish.label }))) return;
    try { onDone((await axios.delete(`/api/house-wishlist/${wish.id}`)).data); } catch (err) { setError(errorMessage(err, t("Couldn't remove that"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('What *')}><input required autoFocus={!wish.id} value={form.label} onChange={set('label')} placeholder={t('e.g. Lamp for the den')} className={inputClass} /></Field>
      <div className={prices ? 'grid grid-cols-2 gap-3' : ''}>
        {prices && <Field label={t('Price')}><input inputMode="decimal" value={form.price} onChange={set('price')} placeholder="0.00" className={inputClass} /></Field>}
        <Field label={t('Store')}><input value={form.store} onChange={set('store')} className={inputClass} /></Field>
      </div>
      <Field label={t('Web link')}><input inputMode="url" autoCapitalize="none" value={form.link} onChange={set('link')} placeholder="https://" className={inputClass} /></Field>
      <Field label={t('Note')}><textarea rows={2} value={form.note} onChange={set('note')} placeholder={t('The size, the color, or which room')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {wish.id ? <button type="button" onClick={remove} className="min-h-11 text-sm text-red-600 hover:underline">{t('Remove')}</button> : <span />}
        <button type="submit" className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

import { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import Modal, { inputClass, quietButtonClass, cardClass, errorMessage } from './ui';

const SHOWN = 30;

/**
 * A thing's links: what it powers and what charges it. Each is a link to that thing, with a way to take the link away, and a button
 * that picks one of the person's other things. Nothing is made here: only things already kept can be linked.
 */
export default function ThingLinks({ item }) {
  const id = item.id;
  const [view, setView] = useState(null);
  const [picking, setPicking] = useState(null);   // 'powers' or 'charged_by' while the picker is open
  const [error, setError] = useState('');

  useEffect(() => { axios.get(`/api/things/items/${id}/links`).then(({ data }) => setView(data)).catch(() => setView(false)); }, [id]);
  if (view === null || view === false) return null;
  if (item.gone && view.powers.length === 0 && view.charged_by.length === 0) return null;

  const remove = async (link) => {
    setError('');
    try { setView((await axios.delete(`/api/things/items/${id}/links/${link.link_id}`)).data); } catch (err) { setError(errorMessage(err, "Couldn't take that link away")); }
  };

  const part = (role, title, list, add) => (
    <div className="space-y-1" data-links-part={role}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-medium text-life-800 dark:text-life-50">{title}</h3>
        {!item.gone && <button type="button" onClick={() => setPicking(role)} className={`${quietButtonClass} min-h-[44px]`} data-link-add={role}>+ {add}</button>}
      </div>
      {list.length > 0 && (
        <ul className="divide-y divide-life-50 dark:divide-life-700">
          {list.map((t) => (
            <li key={t.link_id} className="flex flex-wrap items-center gap-x-3 py-1 text-sm" data-linked={t.id}>
              <Link to={`/things/${t.id}`} className="flex min-h-[44px] min-w-0 flex-1 items-center break-words text-life-700 underline dark:text-life-100">
                {t.name}{t.gone ? ' (gone)' : ''}<span className="ml-2 text-xs text-gray-500 dark:text-life-300">{t.kind}</span>
              </Link>
              <button type="button" onClick={() => remove(t)} className="inline-flex min-h-[44px] items-center px-2 text-life-600 underline dark:text-life-200" aria-label={`Remove the link to ${t.name}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <section className={`${cardClass} space-y-3`} aria-label="Power links" data-links>
      {part('powers', 'Powers', view.powers, 'Link a thing')}
      {part('charged_by', 'Charged by', view.charged_by, 'Link a charger')}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {picking && (
        <Modal title={picking === 'powers' ? `What does ${item.name} power?` : `What charges ${item.name}?`} onClose={() => setPicking(null)}>
          <Picker item={item} taken={new Set([...view.powers, ...view.charged_by].map((t) => t.id))} role={picking} onDone={(v) => { setView(v); setPicking(null); }} />
        </Modal>
      )}
    </section>
  );
}

/** Search the things already kept and tap one. */
function Picker({ item, taken, role, onDone }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      axios.get('/api/things/items', { params: q.trim() ? { q: q.trim() } : {} }).then(({ data }) => { if (current) setFound(data); }).catch(() => { if (current) setFound([]); });
    }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [q]);

  const list = (found ?? []).filter((t) => t.id !== item.id && !taken.has(t.id));
  const pick = async (other) => {
    setError('');
    try { onDone((await axios.post(`/api/things/items/${item.id}/links`, { other: other.id, role })).data); } catch (err) { setError(errorMessage(err, "Couldn't link that")); }
  };
  return (
    <div className="space-y-3">
      <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your things" aria-label="Search your things" className={`${inputClass} min-h-[44px]`} data-link-search />
      {found === null ? <p className="text-sm text-gray-600 dark:text-life-200">Looking…</p>
        : list.length === 0 ? <p className="text-sm text-gray-600 dark:text-life-200">{q.trim() ? 'No other thing matches.' : 'No other things yet.'}</p>
        : (
          <ul className="divide-y divide-life-50 dark:divide-life-700" data-link-results>
            {list.slice(0, SHOWN).map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => pick(t)} className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2 py-1 text-left text-sm text-gray-800 hover:bg-life-50 dark:text-life-50 dark:hover:bg-life-700" data-link-pick={t.id}>
                  <span className="break-words">{t.name}</span><span className="text-xs text-gray-500 dark:text-life-300">{t.kind}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {list.length > SHOWN && <p className="text-xs text-gray-500 dark:text-life-300">Showing the first {SHOWN}. Search to narrow it down.</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}

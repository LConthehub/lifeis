import { useEffect, useState } from 'react';
import axios from 'axios';

/**
 * Names to offer while a food is typed: the person's own foods, then names kept from another app. Asked of Life Is itself
 * after two letters, a moment after typing stops, and never in the way: an answer that fails shows nothing.
 * Only a box that holds just a name is asked about. A line that starts with an amount ("2 lb chick") is left alone, because
 * choosing a suggestion would replace the whole line and lose the amount.
 */
export function useFoodSuggestions(text) {
  const [list, setList] = useState([]);
  useEffect(() => {
    const typed = (text || '').trim();
    if (typed.length < 2 || /^[\d½¼¾⅓⅔.]/.test(typed)) { setList([]); return undefined; }
    let current = true;
    const timer = setTimeout(() => {
      axios.get('/api/kitchen/suggestions', { params: { q: typed }, quiet: true }).then(({ data }) => { if (current) setList(data.map((s) => s.name)); }).catch(() => { if (current) setList([]); });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [text]);
  return list;
}

/** The list a box points at with `list={id}`. */
export function FoodDatalist({ id, names }) {
  return <datalist id={id}>{names.map((name) => <option key={name} value={name} />)}</datalist>;
}

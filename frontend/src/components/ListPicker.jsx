import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { inputClass, errorMessage } from './ui';
import { plural, t } from '../lang.js';
import { saidStarter } from '../saidThings.js';

// One picker for a long list, in place of a <select>. Closed, it is a button that looks like the app's inputs. Open, it is a
// sheet over the page (and over a form that is itself in a dialog). A choice closes only the sheet, never the form under it,
// and focus goes back to the button. KindPicker reads the shared list of kinds (GET /api/things/catalog); RecipePicker is the
// same look as a flat list.

const PRIVATE_WORDS = t('Private to you. Only people you pick can see these.');

const rowBase = 'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-life-500 dark:focus-visible:ring-life-300';
const rowIdle = 'text-gray-800 hover:bg-life-50 dark:text-life-50 dark:hover:bg-life-700';
const rowOpen = 'bg-life-100 text-gray-900 dark:bg-life-700 dark:text-life-50';
const rowPicked = 'bg-life-600 text-white hover:bg-life-600';
const divider = 'border-b border-life-100 dark:border-life-700';
const small = 'block text-xs text-gray-600 dark:text-life-200';
const smallPicked = 'block text-xs text-life-100';

/** The words typed, the way core's searchReady reads them: letters and numbers, at most 8. */
export const wordsOf = (text) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
const hasAll = (hay, words) => words.length > 0 && words.every((w) => hay.toLowerCase().includes(w));
const same = (a, b) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

/** The text with the typed words marked. */
function Marked({ text, words }) {
  if (!words.length) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).map((part, i) => (i % 2 === 1
    ? <mark key={i} className="rounded bg-honey-100 px-0.5 text-gray-900">{part}</mark>
    : <span key={i}>{part}</span>));
}

/** The visible part of the screen, so the sheet stays above a phone's keyboard. */
function useVisible() {
  const read = () => {
    const v = typeof window !== 'undefined' ? window.visualViewport : null;
    return v ? { top: v.offsetTop, height: v.height } : { top: 0, height: typeof window !== 'undefined' ? window.innerHeight : 700 };
  };
  const [box, setBox] = useState(read);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return undefined;
    const on = () => setBox(read());
    v.addEventListener('resize', on);
    v.addEventListener('scroll', on);
    return () => { v.removeEventListener('resize', on); v.removeEventListener('scroll', on); };
  }, []);
  return box;
}

/**
 * The sheet: a title and a way to close it that stay in view, the search box, and a list that scrolls. Escape closes it and
 * stops there, so a form behind it stays open. Tab stays inside it. Focus goes back to the button that opened it.
 */
function Sheet({ title, onClose, search, children, busy }) {
  const box = useRef(null);
  const opener = useRef(typeof document === 'undefined' ? null : document.activeElement);
  const visible = useVisible();
  useEffect(() => {
    const here = box.current;
    const back = opener.current;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !here) return;
      // The form under this sheet keeps its own Tab loop: it must not see these.
      e.stopPropagation();
      const stops = [...here.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
        .filter((el) => !el.disabled && el.getAttribute('tabindex') !== '-1' && el.getClientRects().length > 0);
      if (stops.length === 0) { e.preventDefault(); return; }
      const [first, last] = [stops[0], stops[stops.length - 1]];
      const at = document.activeElement;
      if (!here.contains(at) || (!e.shiftKey && at === last)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && (at === first || at === here)) { e.preventDefault(); last.focus(); }
    };
    // Before the page's own listeners, so Escape and Tab here never reach the dialog behind.
    document.addEventListener('keydown', onKey, true);
    // Focus goes to the sheet, not the search box: on a phone, the keyboard would cover the list before it was seen.
    here?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
    };
  }, [onClose]);
  return createPortal(
    <div className="safe-over fixed inset-x-0 z-50 flex items-end justify-center bg-black/30 sm:items-center" style={{ top: visible.top, height: visible.height }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} aria-busy={busy || undefined}
        className="flex max-h-full w-full flex-col rounded-t-2xl bg-card p-4 shadow-xl focus:outline-none dark:bg-life-800 sm:max-h-[85vh] sm:max-w-lg sm:rounded-2xl sm:p-6"
        style={{ height: 'min(100%, 44rem)' }}>
        <div className="flex flex-none items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-life-800 dark:text-life-50">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="-mr-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-xl leading-none text-gray-400 hover:bg-life-50 hover:text-gray-600 dark:hover:bg-life-700">×</button>
        </div>
        <div className="flex-none pb-2 pt-1">{search}</div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-picker-list>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function SearchBox({ value, onChange, hint, label, onEnter }) {
  return (
    <input type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={hint} aria-label={label} autoComplete="off" enterKeyHint="search"
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }}
      className={`${inputClass} min-h-[46px] text-base`} />
  );
}

/** The closed picker: looks like the app's inputs, shows the choice, and says what it opens. */
function Opener({ label, value, empty, onOpen, hint, id }) {
  return (
    <button type="button" id={id} onClick={onOpen} aria-haspopup="dialog" data-picker-button
      className={`${inputClass} flex min-h-[44px] items-center justify-between gap-2 text-left`}>
      <span className={`min-w-0 flex-1 truncate ${value ? '' : 'text-gray-600 dark:text-life-200'}`}>{value || empty}</span>
      <span className="flex-none text-xs text-life-700 dark:text-life-200">{hint}<span className="sr-only">{t(', opens a list to pick from: {label}', { label })}</span></span>
    </button>
  );
}

// ==================== kinds ====================

/**
 * What the picker needs, made from the catalog: every ready-made kind with its path and the words that find it, the person's
 * own kinds, and which of them is the current choice. A ready-made kind they renamed shows under the new name, in its place.
 */
function arrange(catalog) {
  const mine = new Map(catalog.mine.map((k) => [k.id, k]));
  const onList = new Set();
  const labels = new Map();
  for (const g of catalog.groups) for (const k of [...g.kinds, ...g.sections.flatMap((s) => s.kinds)]) labels.set(k.label.toLowerCase(), (labels.get(k.label.toLowerCase()) ?? 0) + 1);
  const shape = (k, g, s) => {
    const own = k.kind_id !== null ? mine.get(k.kind_id) : undefined;
    if (own) onList.add(own.id);
    const renamed = own && !same(own.name, k.name) ? own.name : null;
    const path = s ? `${saidStarter(g.name)} › ${saidStarter(s.name)}` : saidStarter(g.name);
    return { ...k, own, renamed, path, group: g.key, section: s?.key ?? null,
      // Inside its section, the short name. In search, the full name when two kinds share the short one ("Patterns").
      treeName: renamed ?? saidStarter(k.label),
      shownName: renamed ?? saidStarter(labels.get(k.label.toLowerCase()) > 1 ? k.name : k.label),
      hay: [k.name, k.label, g.name, s?.name ?? '', ...(k.search ?? []), renamed ?? '', saidStarter(k.name), saidStarter(k.label), saidStarter(g.name), s ? saidStarter(s.name) : ''].join(' ') };
  };
  const groups = catalog.groups.map((g) => ({
    ...g,
    sections: g.sections.map((s) => ({ ...s, kinds: s.kinds.map((k) => shape(k, g, s)) })),
    kinds: g.kinds.map((k) => shape(k, g, null)),
  }));
  const yours = catalog.mine.filter((k) => !onList.has(k.id)).map((k) => ({ key: `own.${k.id}`, shownName: k.name, name: k.name, label: k.name, own: k, renamed: null, kind_id: k.id,
    path: t('Your own'), private: Boolean(k.guard), hay: k.name }));
  return { groups, yours };
}

const everyKind = (arranged) => [
  ...arranged.groups.flatMap((g) => [...g.kinds, ...g.sections.flatMap((s) => s.kinds)]),
  ...arranged.yours,
];

/**
 * The kind of thing, picked from the shared list. `value` is a kind id (or '' for none). `kinds` are the kinds the form already
 * knows. `onChange(kind)` gets the whole kind, which has just been made when it was a ready-made one the person did not have yet.
 */
export function KindPicker({ value, kinds, onChange, label = t('Kind of thing'), id }) {
  const [open, setOpen] = useState(false);
  const current = kinds.find((k) => k.id === Number(value));
  return (
    <>
      <Opener id={id} label={label} value={current ? saidStarter(current.name) : ''} empty={t('Choose a kind of thing')} hint={current ? t('Change') : t('Choose')} onOpen={() => setOpen(true)} />
      {open && <KindSheet currentId={current?.id ?? null} onClose={() => setOpen(false)} onPick={(kind) => { setOpen(false); onChange(kind); }} />}
    </>
  );
}

function KindSheet({ currentId, onClose, onPick }) {
  const [catalog, setCatalog] = useState(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);       // the groups and sections opened: 'g:key', 's:group/section'
  const [everything, setEverything] = useState(false);
  const [working, setWorking] = useState(null);  // the key of the ready-made kind being made
  const [problem, setProblem] = useState('');
  const [naming, setNaming] = useState(null);   // null, or the words of a kind being made from "Make your own kind"
  const busy = useRef(false);
  const currentRow = useRef(null);

  const load = useCallback(() => {
    setFailed(false);
    axios.get('/api/things/catalog').then(({ data }) => setCatalog(data)).catch(() => setFailed(true));
  }, []);
  useEffect(() => { load(); }, [load]);

  const arranged = useMemo(() => (catalog ? arrange(catalog) : null), [catalog]);

  // The current choice starts opened to, and in view.
  const started = useRef(false);
  useEffect(() => {
    if (!arranged || started.current) return;
    started.current = true;
    const opened = new Set();
    let hidden = false;
    for (const g of arranged.groups) {
      if (g.kinds.some((k) => k.kind_id === currentId && currentId !== null)) { opened.add(`g:${g.key}`); hidden = hidden || !g.shown; }
      for (const s of g.sections) if (s.kinds.some((k) => k.kind_id === currentId && currentId !== null)) { opened.add(`g:${g.key}`); opened.add(`s:${g.key}/${s.key}`); hidden = hidden || !g.shown || !s.shown; }
    }
    if (arranged.yours.some((k) => k.kind_id === currentId && currentId !== null)) opened.add('own');
    setOpen(opened);
    if (hidden) setEverything(true);
  }, [arranged, currentId]);
  useEffect(() => { currentRow.current?.scrollIntoView({ block: 'center' }); }, [open === null]);  // eslint-disable-line react-hooks/exhaustive-deps

  const flip = (key) => setOpen((set) => { const next = new Set(set); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const words = wordsOf(query);
  const matches = useMemo(() => (arranged && words.length ? everyKind(arranged).filter((k) => hasAll(k.hay, words)) : []), [arranged, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (k) => {
    if (busy.current) return;
    setProblem('');
    if (k.own) { onPick(k.own); return; }
    busy.current = true;
    setWorking(k.key);
    try {
      const { data } = await axios.post('/api/things/catalog/make', { key: k.key });
      onPick(data.kind);
    } catch (err) {
      setProblem(errorMessage(err, t("Couldn't make that kind. Check your connection and tap it again.")));
      busy.current = false;
      setWorking(null);
    }
  };
  const makeOwn = async (name) => {
    if (busy.current) return;
    setProblem('');
    busy.current = true;
    setWorking('own-new');
    try {
      const { data } = await axios.post('/api/things/kinds', { name });
      const found = data.filter((k) => same(k.name, name)).sort((a, b) => b.id - a.id)[0];
      if (!found) throw new Error('missing');
      onPick(found);
    } catch (err) {
      setProblem(errorMessage(err, t("Couldn't make that kind. Try again.")));
      busy.current = false;
      setWorking(null);
    }
  };

  const kindRow = (k) => {
    const picked = k.kind_id !== null && k.kind_id === currentId;
    const making = working === k.key;
    return (
      <li key={k.key} className={divider}>
        <button type="button" ref={picked ? currentRow : null} onClick={() => choose(k)} disabled={working !== null} data-kind-key={k.key} data-current={picked || undefined}
          className={`${rowBase} ${picked ? rowPicked : rowIdle} ${working !== null && !making ? 'opacity-60' : ''}`}>
          <span className="min-w-0 flex-1">
            <span className="block">{k.treeName ?? k.shownName}{picked && <span className="sr-only">{t(', current choice')}</span>}</span>
            {k.private && <span className={picked ? smallPicked : small} data-private>{PRIVATE_WORDS}</span>}
          </span>
          {making ? <span className="text-xs" role="status">{t('Making…')}</span> : picked ? <span aria-hidden="true" className="text-lg">✓</span> : null}
        </button>
      </li>
    );
  };
  const nest = 'ml-3 border-l-2 border-life-200 pl-1.5 dark:border-life-600';
  const toggleRow = (key, name, count, depth) => {
    const on = open.has(key);
    return (
      <button type="button" aria-expanded={on} onClick={() => flip(key)} data-open-key={key}
        className={`${rowBase} ${on ? rowOpen : rowIdle} ${depth === 0 ? 'font-bold' : 'font-semibold'}`}>
        <span>{name}</span>
        <span className="flex-none text-sm font-normal text-life-700 dark:text-life-200" aria-hidden="true">{on ? '⌄' : `${count} ›`}</span>
        <span className="sr-only">{plural(count, '{n} choice', '{n} choices', { n: count })}</span>
      </button>
    );
  };

  let body;
  if (failed) {
    body = (
      <div className="space-y-2 px-1 py-2 text-sm text-gray-800 dark:text-life-50" role="alert">
        <p>{t("Couldn't load the list. Check your connection and try again.")}</p>
        <button type="button" onClick={load} className="min-h-[44px] text-life-700 underline dark:text-life-200">{t('Try again')}</button>
      </div>
    );
  } else if (!arranged || open === null) {
    body = <p className="px-1 py-2 text-sm text-gray-600 dark:text-life-200" role="status">{t('One moment…')}</p>;
  } else if (naming !== null) {
    body = (
      <form className="space-y-2 px-1 py-2" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) makeOwn(naming.trim()); }}>
        <label className="block space-y-1">
          <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('What is it called?')}</span>
          <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder={t('e.g. Board games')} autoComplete="off" className={`${inputClass} min-h-[46px] text-base`} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={working !== null || !naming.trim()} className="min-h-[44px] rounded-full bg-gradient-to-br from-life-500 to-life-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{working === 'own-new' ? t('Making…') : t('Make this kind')}</button>
          <button type="button" onClick={() => { setNaming(null); setProblem(''); }} className="min-h-[44px] text-sm text-life-700 underline dark:text-life-200">{t('Back to the list')}</button>
        </div>
      </form>
    );
  } else if (words.length > 0) {
    const typed = query.trim();
    const exact = everyKind(arranged).some((k) => same(k.name, typed) || same(k.shownName, typed) || same(k.label, typed));
    body = (
      <div>
        {matches.length === 0 && <p className="px-3 py-2 text-sm text-gray-700 dark:text-life-100" role="status">{t('Nothing on the list is called that.')}</p>}
        {matches.length > 0 && <p className="sr-only" role="status">{plural(matches.length, '{n} match', '{n} matches')}</p>}
        <ul>
          {matches.map((k) => {
            const picked = k.kind_id !== null && k.kind_id === currentId;
            const making = working === k.key;
            return (
              <li key={k.key} className={divider}>
                <button type="button" ref={picked ? currentRow : null} onClick={() => choose(k)} disabled={working !== null} data-kind-key={k.key}
                  className={`${rowBase} ${picked ? rowPicked : rowIdle} ${working !== null && !making ? 'opacity-60' : ''}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block"><Marked text={k.renamed ?? (k.shownName)} words={words} />{picked && <span className="sr-only">{t(', current choice')}</span>}</span>
                    <span className={picked ? smallPicked : small}><Marked text={k.path} words={words} /></span>
                    {k.private && <span className={picked ? smallPicked : small} data-private>{PRIVATE_WORDS}</span>}
                  </span>
                  {making ? <span className="text-xs" role="status">{t('Making…')}</span> : picked ? <span aria-hidden="true" className="text-lg">✓</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
        {!exact && (
          <button type="button" onClick={() => makeOwn(typed)} disabled={working !== null} data-make-own
            className="mt-1 flex min-h-[44px] w-full items-center rounded-xl px-3 py-2 text-left text-sm text-life-800 underline hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-700">
            {working === 'own-new' ? t('Making…') : t('Make a kind called "{name}"', { name: typed })}
          </button>
        )}
      </div>
    );
  } else {
    const hiddenGroups = arranged.groups.some((g) => !g.shown || g.sections.some((s) => !s.shown));
    body = (
      <div>
        <ul>
          {arranged.groups.filter((g) => everything || g.shown).map((g) => {
            const sections = g.sections.filter((s) => everything || s.shown);
            const count = sections.length > 0 ? sections.length : g.kinds.length;
            const on = open.has(`g:${g.key}`);
            return (
              <li key={g.key} className={on ? '' : divider}>
                {toggleRow(`g:${g.key}`, saidStarter(g.name), count, 0)}
                {on && (
                  <div className={nest}>
                    <ul>
                      {g.kinds.map((k) => kindRow(k))}
                      {sections.map((s) => {
                        const sOn = open.has(`s:${g.key}/${s.key}`);
                        return (
                          <li key={s.key} className={sOn ? '' : divider}>
                            {toggleRow(`s:${g.key}/${s.key}`, saidStarter(s.name), s.kinds.length, 1)}
                            {sOn && <div className={nest}><ul>{s.kinds.map((k) => kindRow(k))}</ul></div>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
          {arranged.yours.length > 0 && (
            <li className={open.has('own') ? '' : divider}>
              {toggleRow('own', t('Your own'), arranged.yours.length, 0)}
              {open.has('own') && <div className={nest}><ul>{arranged.yours.map((k) => kindRow(k))}</ul></div>}
            </li>
          )}
        </ul>
        {hiddenGroups && !everything && (
          <button type="button" onClick={() => setEverything(true)} className="flex min-h-[44px] w-full items-center rounded-xl px-3 py-2 text-left text-sm text-life-800 underline hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-700">{t('Show everything on the list')}</button>
        )}
        <button type="button" onClick={() => setNaming('')} data-make-your-own
          className="flex min-h-[44px] w-full items-center rounded-xl px-3 py-2 text-left text-sm text-life-800 underline hover:bg-life-50 dark:text-life-100 dark:hover:bg-life-700">{t('Make your own kind')}</button>
      </div>
    );
  }

  return (
    <Sheet title={t('What kind of thing?')} onClose={onClose} busy={working !== null}
      search={<>
        {naming === null && <SearchBox value={query} onChange={(v) => { setQuery(v); setProblem(''); }} hint={t('Search, like thread or tent')} label={t('Search the kinds of things')}
          onEnter={() => { if (matches.length === 1) choose(matches[0]); }} />}
        {problem && <p className="mt-2 text-sm text-red-600" role="alert">{problem}</p>}
      </>}>
      {body}
    </Sheet>
  );
}

// ==================== recipes ====================

/** A recipe, picked from a flat list with search. "No recipe" comes first. `value` is a recipe id, or '' for none. */
export function RecipePicker({ value, recipes, onChange, label = t('A recipe'), id }) {
  const [open, setOpen] = useState(false);
  const current = recipes.find((r) => r.id === Number(value));
  return (
    <>
      <Opener id={id} label={label} value={current ? current.title : t('No recipe')} empty={t('No recipe')} hint={t('Change')} onOpen={() => setOpen(true)} />
      {open && <RecipeSheet recipes={recipes} currentId={current?.id ?? null} onClose={() => setOpen(false)} onPick={(r) => { setOpen(false); onChange(r ? r.id : ''); }} />}
    </>
  );
}

function RecipeSheet({ recipes, currentId, onClose, onPick }) {
  const [query, setQuery] = useState('');
  const words = wordsOf(query);
  const shown = words.length ? recipes.filter((r) => hasAll(r.title, words)) : recipes;
  const currentRow = useRef(null);
  useEffect(() => { currentRow.current?.scrollIntoView({ block: 'center' }); }, []);
  const row = (key, text, picked, onTap) => (
    <li key={key} className={divider}>
      <button type="button" ref={picked ? currentRow : null} onClick={onTap} data-recipe={key}
        className={`${rowBase} ${picked ? rowPicked : rowIdle}`}>
        <span className="min-w-0 flex-1">{text}{picked && <span className="sr-only">{t(', current choice')}</span>}</span>
        {picked && <span aria-hidden="true" className="text-lg">✓</span>}
      </button>
    </li>
  );
  return (
    <Sheet title={t('Pick a recipe')} onClose={onClose}
      search={<SearchBox value={query} onChange={setQuery} hint={t('Search your recipes')} label={t('Search your recipes')} onEnter={() => { if (shown.length === 1) onPick(shown[0]); }} />}>
      <ul>
        {row('none', t('No recipe'), currentId === null, () => onPick(null))}
        {shown.map((r) => row(r.id, <Marked text={r.title} words={words} />, r.id === currentId, () => onPick(r)))}
      </ul>
      {words.length > 0 && shown.length === 0 && <p className="px-3 py-2 text-sm text-gray-700 dark:text-life-100" role="status">{t('No recipe has those words.')}</p>}
    </Sheet>
  );
}

import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Mark } from '../components/Icon';
import { StoryLines } from '../components/Story';
import { TIE_WORD } from '../components/JotTies';
import { HowThisWorks, buttonClass, cardClass, inputClass, quietButtonClass } from '../components/ui';
import PrintFrame, { PrintStyleChoice } from '../print/PrintFrame';
import { dateLocale, plural, t } from '../lang.js';

/**
 * Pass it on: a book of stories on paper. Pick the things, recipes, projects, plans and pets whose stories belong in it,
 * then print it or save it as a PDF. Each story is the same list its own page shows (Story.jsx), read fresh when the book
 * opens. The book is made here on this device and goes nowhere unless the person prints or saves it.
 *
 * What is private stays out unless asked for: the person's own jottings and what things cost are each behind a box that
 * starts unchecked. The picks are kept on this device only, so a book can be gathered over a few days.
 */
const KEY = 'lifeis.book';
const KINDS = Object.keys(TIE_WORD);
const PRINT_RULES = `
@media print {
  @page { size: letter; margin: 0.6in; }
  .book-sheet { color: #000 !important; background: #fff !important; box-shadow: none !important; border-radius: 0 !important; font-size: 10.5pt; padding: 0 !important; }
  .book-story + .book-story { break-before: page; page-break-before: always; }
  .book-story li { break-inside: avoid; page-break-inside: avoid; }
  .book-sheet a { color: inherit !important; text-decoration: none !important; }
}`;

const same = (a, b) => a.kind === b.kind && a.id === b.id;
/** The picks kept on this device: [{ kind, id }], and the book's title. */
function kept() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const picks = Array.isArray(saved.picks) ? saved.picks.filter((p) => KINDS.includes(p?.kind) && Number.isInteger(p?.id)) : [];
    return { picks, title: typeof saved.title === 'string' ? saved.title : '' };
  } catch { return { picks: [], title: '' }; }
}
const keep = (picks, title) => { try { localStorage.setItem(KEY, JSON.stringify({ picks, title })); } catch { /* a full or closed store: the book still works until the page closes */ } };

/** What the book holds of one story, by what the person chose to put in. */
export function bookEntries(entries, { jottings, costs, pictures }) {
  return entries
    .filter((e) => jottings || e.what !== 'jotting')
    .filter((e) => pictures || e.what !== 'picture' || e.text)
    .map((e) => ({ ...e, link: null, ...(costs ? {} : { cents: null }), ...(pictures ? {} : { picture: null }) }));
}

export default function PassItOn() {
  const [params, setParams] = useSearchParams();
  const [picks, setPicks] = useState(() => kept().picks);
  const [title, setTitle] = useState(() => kept().title);
  const [stories, setStories] = useState({});
  const [jottings, setJottings] = useState(false);
  const [costs, setCosts] = useState(false);
  const [pictures, setPictures] = useState(true);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);

  // "Pass it on" on a story's card opens the book with that story in it: /pass-it-on?with=thing:12
  useEffect(() => {
    const [kind, id] = (params.get('with') || '').split(':');
    if (!KINDS.includes(kind) || !/^\d+$/.test(id || '')) return;
    const pick = { kind, id: Number(id) };
    setPicks((now) => (now.some((p) => same(p, pick)) ? now : [...now, pick]));
    setParams({}, { replace: true });
  }, [params, setParams]);
  useEffect(() => { keep(picks, title); }, [picks, title]);
  // Each story is read fresh. One that is gone (deleted since it was picked) is dropped from the book.
  useEffect(() => {
    let stale = false;
    for (const p of picks) {
      const key = `${p.kind}:${p.id}`;
      if (stories[key] !== undefined) continue;
      axios.get(`/api/story/${p.kind}/${p.id}`)
        .then(({ data }) => { if (!stale) setStories((now) => ({ ...now, [key]: data })); })
        .catch((err) => {
          if (stale) return;
          if (err?.response?.status === 404) setPicks((now) => now.filter((x) => !same(x, p)));
          else setStories((now) => ({ ...now, [key]: null }));
        });
    }
    return () => { stale = true; };
  }, [picks]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const q = query.trim();
    if (!q) { setFound(null); return undefined; }
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.get('/api/search', { params: { q } });
        if (!stale) setFound(data.filter((r) => KINDS.includes(r.kind)));
      } catch { if (!stale) setFound([]); }
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query]);

  const add = (r) => { setPicks((now) => (now.some((p) => same(p, r)) ? now : [...now, { kind: r.kind, id: r.id }])); setQuery(''); };
  const remove = (p) => setPicks((now) => now.filter((x) => !same(x, p)));
  const move = (at, by) => setPicks((now) => {
    const next = [...now];
    const [one] = next.splice(at, 1);
    next.splice(at + by, 0, one);
    return next;
  });
  const ready = picks.map((p) => ({ pick: p, story: stories[`${p.kind}:${p.id}`] })).filter((x) => x.story);
  const own = ready.some((x) => x.story.entries.some((e) => e.own));
  const shownTitle = title.trim() || t('Our stories');
  const check = 'flex min-h-[44px] cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50';
  return (
    <div className="space-y-4" data-pass-it-on>
      <style>{PRINT_RULES}</style>
      <div className="space-y-3 print:hidden">
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Pass it on')}</h1>
        <p className="text-sm text-gray-600 dark:text-life-100">{t('A book of stories to print or save, for the people who come after you.')}</p>
        <HowThisWorks>
          <p>{t('Pick the things, recipes, projects, plans and pets that belong in the book. Each one brings its story: what happened to it, by year.')}</p>
          <p>{t('Your picks are kept on this device only. The stories are read fresh each time, so the book is always up to date.')}</p>
        </HowThisWorks>

        <section className={`${cardClass} space-y-3`} aria-label={t('What goes in the book')}>
          <label className="block text-sm text-gray-700 dark:text-life-100">
            <span className="mb-1 block">{t('Title')}</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={t('Our stories')} className={`${inputClass} min-h-[44px]`} data-book-title />
          </label>
          <label className="block text-sm text-gray-700 dark:text-life-100">
            <span className="mb-1 block">{t('Add a story')}</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('A project, a thing, a recipe, a plan or a pet')} className={`${inputClass} min-h-[44px]`} data-book-find />
          </label>
          {found && found.length === 0 && <p className="text-sm text-gray-600 dark:text-life-200">{t('Nothing found')}</p>}
          {found && found.length > 0 && (
            <ul className="space-y-1" aria-label={t('What was found')} data-book-found>
              {found.map((r) => (
                <li key={`${r.kind}-${r.id}`}>
                  <button type="button" onClick={() => add(r)} disabled={picks.some((p) => same(p, r))} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-life-50 disabled:opacity-50 dark:hover:bg-life-700">
                    <Mark of={r.icon} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium text-gray-800 dark:text-life-50">{r.title}</span>
                      <span className="block text-xs text-gray-500 dark:text-life-300">{t(TIE_WORD[r.kind])}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {picks.length === 0
            ? <p className="text-sm text-gray-600 dark:text-life-100" data-book-empty>{t('Add a first story to start the book. Look one up above, or choose Pass it on under any story.')}</p>
            : (
              <ol className="space-y-1" aria-label={t('Stories in the book')} data-book-picks>
                {picks.map((p, at) => {
                  const story = stories[`${p.kind}:${p.id}`];
                  return (
                    <li key={`${p.kind}-${p.id}`} className="flex flex-wrap items-center gap-x-2 rounded-xl bg-life-50 px-3 py-1 dark:bg-life-700">
                      <span className="min-w-0 flex-1 break-words text-sm text-gray-800 dark:text-life-50">
                        {story ? story.title : story === null ? t("This one didn't load.") : '…'} <span className="text-xs text-gray-500 dark:text-life-300">{t(TIE_WORD[p.kind])}</span>
                      </span>
                      <button type="button" onClick={() => move(at, -1)} disabled={at === 0} aria-label={t('Move {name} up', { name: story?.title ?? '' })} className="min-h-[44px] min-w-[44px] text-sm text-life-700 disabled:opacity-40 dark:text-life-100">{t('Up')}</button>
                      <button type="button" onClick={() => move(at, 1)} disabled={at === picks.length - 1} aria-label={t('Move {name} down', { name: story?.title ?? '' })} className="min-h-[44px] min-w-[44px] text-sm text-life-700 disabled:opacity-40 dark:text-life-100">{t('Down')}</button>
                      <button type="button" onClick={() => remove(p)} aria-label={t('Take {name} out of this book of stories', { name: story?.title ?? '' })} className="min-h-[44px] px-2 text-sm text-life-600 underline dark:text-life-200">{t('Take out')}</button>
                    </li>
                  );
                })}
              </ol>
            )}
        </section>

        <section className={`${cardClass} space-y-2`} aria-label={t('What to put in')}>
          <label className={check}>
            <input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
            <span>{t('Pictures')}</span>
          </label>
          <label className={check}>
            <input type="checkbox" checked={costs} onChange={(e) => setCosts(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-life-600" data-book-costs />
            <span>{t('What things cost')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('Prices paid, where a story has them.')}</span></span>
          </label>
          <label className={check}>
            <input type="checkbox" checked={jottings} onChange={(e) => setJottings(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-life-600" data-book-jottings />
            <span>{t('My jottings')} <span className="block text-xs text-gray-500 dark:text-life-300">{own ? t('Only visible to you. Check this and anyone who reads the book can read them.') : t('None of these stories has a jotting of yours tied to it.')}</span></span>
          </label>
          <PrintStyleChoice />
          <p className="text-sm text-gray-700 dark:text-life-100">{t('Life Is sends nothing. The book goes only where you print or save it.')}</p>
          <button type="button" disabled={ready.length === 0} onClick={() => window.print()} className={`${buttonClass} min-h-[44px]`} data-book-print>{t('Print or save as PDF')}</button>
        </section>
      </div>

      {ready.length > 0 && (
        <PrintFrame phrase={t('Life is yours to keep')} title={shownTitle} className="book-sheet space-y-6 rounded-xl bg-card p-4 text-black print:bg-white sm:p-6" aria-label={t('The book')} data-book>
          <p className="text-sm text-gray-700">{t('{count}. Made on {date}.', { count: plural(ready.length, '{n} story', '{n} stories'), date: new Date().toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric', year: 'numeric' }) })}</p>
          {ready.map(({ pick, story }) => {
            const entries = bookEntries(story.entries, { jottings, costs, pictures });
            return (
              <section key={`${pick.kind}-${pick.id}`} className="book-story space-y-2 border-t-2 border-gray-800 pt-2" data-book-story={pick.kind}>
                <h3 className="text-lg font-semibold">{story.title} <span className="text-xs font-normal text-gray-700">{t(TIE_WORD[pick.kind])}</span></h3>
                {entries.length === 0 ? <p className="text-sm text-gray-700">{t('Nothing yet.')}</p> : <StoryLines entries={entries} kind={pick.kind} />}
              </section>
            );
          })}
        </PrintFrame>
      )}
      <p className="print:hidden"><Link to="/look-back" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Look back')} →</Link></p>
    </div>
  );
}

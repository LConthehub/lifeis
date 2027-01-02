import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon';
import axios from 'axios';
import { BulkBar, PickBox, SelectButton, TagChips, TagFilter, TagPicker, saveTags, useSelecting } from '../components/tags';
import { WeekSheet, clockWords } from '../print/FilledSheets';
import { PrintMenu } from '../print/PrintFrame';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput, WeekNav, MoreTools } from '../components/ui';
import { searchNow } from '../browserDemo.js';
import { useSignInKind } from '../components/signInKind';
import { MoveDayPicker, draggableClass, useDragToDay } from '../components/DragToDay';
import { dateLocale, t } from '../lang.js';
import { entryDetail, entryTitle } from '../saidLines.js';
import { rich } from '../components/Rich';
import AskReminder, { askReminder } from '../components/AskReminder';
import { SendCardButton } from '../components/SendCard';

const longDay = (key) => { const [y, m, d] = String(key).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' }); };

function startOfWeek(d) {
  const day = new Date(d);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));    // weeks start on Monday
  return day;
}

/** The week, a day at a time: your own dates, with the meals, projects and everything else alongside. */
export default function Calendar() {
  // Opened at a day (/calendar?day=2046-03-05, or 03-05 for a date that comes every year): its week shows.
  const [start, setStart] = useState(() => {
    const asked = new URLSearchParams(searchNow()).get('day') ?? '';
    const now = new Date();
    let at = now;
    if (/^\d{4}-\d{2}-\d{2}$/.test(asked)) at = new Date(`${asked}T12:00:00`);
    else if (/^\d{2}-\d{2}$/.test(asked)) {
      at = new Date(`${now.getFullYear()}-${asked}T12:00:00`);
      if (at < new Date(now.getFullYear(), now.getMonth(), now.getDate())) at = new Date(`${now.getFullYear() + 1}-${asked}T12:00:00`);
    }
    return startOfWeek(Number.isNaN(at.getTime()) ? now : at);
  });
  const [entries, setEntries] = useState(null);
  const [editing, setEditing] = useState(null);
  const [tag, setTag] = useState('');
  const sel = useSelecting();
  const startText = toDateInput(start);
  const load = useCallback(() => {
    axios.get('/api/calendar', { params: { start: startText, days: 7, tag: tag || undefined } }).then(({ data }) => setEntries(data)).catch(() => setEntries([]));
  }, [startText, tag]);
  useEffect(() => { load(); }, [load]);
  const move = (days) => { const d = new Date(start); d.setDate(d.getDate() + days); setStart(d); };
  const days = [...Array(7)].map((_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const today = toDateInput(new Date());
  // Moving an event to another day, by dragging it or with its Move button. Only the day changes; its time stays.
  // Events that come in from another calendar (outside) are shown only, and so is everything that lives on another page.
  const adult = useSignInKind() === 'adult';
  const [moving, setMoving] = useState(null);              // the entry whose Move picker is open
  const [said, setSaid] = useState(null);                  // { text, id, from, to } the note after a move, with what Undo needs
  const dayWords = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' });
  const movable = (e) => adult && e.kind === 'event' && e.id !== null;
  const send = (id, from, to) => axios.post(`/api/calendar/events/${id}/move`, { from_day: from, to_day: to });
  const moveEntry = async (e, to) => {
    setMoving(null);
    try {
      await send(e.id, e.day, to);
      setSaid({ text: [t('Moved {title} to {day}.', { title: e.title, day: dayWords(to) }), e.yearly ? t('It comes every year, so it moved every year.') : '', e.repeats ? t('It repeats, so it moved every time.') : ''].filter(Boolean).join(' '), id: e.id, from: e.day, to });
    } catch (err) { setSaid({ text: errorMessage(err, t("Couldn't move it. It is still on its day.")), id: null }); }
    load();
  };
  const undoMove = async () => {
    const back = said;
    try { await send(back.id, back.to, back.from); setSaid({ text: t('Put back on {day}.', { day: dayWords(back.from) }), id: null }); } catch (err) { setSaid({ text: errorMessage(err, t("Couldn't put it back")), id: null }); }
    load();
  };
  const drag = useDragToDay((key, from, to) => { const e = (entries || []).find((x) => `${x.id}@${x.day}` === key); if (e) moveEntry(e, to); });
  const edit = async (entry) => {
    const { data } = await axios.get(`/api/calendar/events/${entry.id}`).catch(() => ({ data: null }));
    if (data) setEditing({ ...data, shown_day: entry.day });   // the day tapped: a yearly date keeps the day it first happened
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="mr-auto min-w-0 text-xl font-semibold text-life-800 dark:text-life-50">
          {start.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })}
        </h1>
        <button type="button" onClick={() => setEditing({ day: today })} className={`${buttonClass} shrink-0`}>{t('+ Add')}</button>
      </div>
      <AskReminder />
      {/* One row of controls, so the days show sooner: the week, then More for printing, tags and choosing several. */}
      <div className="flex flex-wrap items-center gap-2">
        <WeekNav onBefore={() => move(-7)} onNow={() => setStart(startOfWeek(new Date()))} onAfter={() => move(7)} />
        <MoreTools startOpen={Boolean(tag) || sel.on}>
          <PrintMenu inline ways={[['week', t('Print the week')]]} onPrint={() => setTimeout(() => window.print(), 60)}>
            <p className="text-sm text-gray-600 dark:text-life-100">{t('One letter page, Monday to Sunday: each day\'s calendar, dinner and what is due. A day with too much shows "and 3 more". Empty parts are blank lines to write on.')}</p>
          </PrintMenu>
          <TagFilter kind="event" value={tag} onChange={setTag} />
          <SelectButton sel={sel} />
          <Link to="/look-back" className={`${quietButtonClass} min-h-[44px]`} data-look-back-link>{t('Look back')}</Link>
        </MoreTools>
      </div>
      <BulkBar sel={sel} kind="event" list={[...new Set((entries || []).filter((e) => e.kind === 'event' && e.id !== null).map((e) => e.id))]} noun="dates" onDone={load} />
      {tag && <p className="text-sm text-gray-600 dark:text-life-200">{t('Showing only the dates with this tag.')}</p>}
      <p className="text-xs text-gray-500 dark:text-life-300">{rich(t('Meals, project time, use-by dates and what you watched show here from their own pages. Tap one to go there. {link}'), { link: <Link to="/settings#calendar-link" className="text-life-600 hover:underline dark:text-life-200">{t("See this on your phone's calendar")}</Link> })}</p>
      {said && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-100">
          <span className="min-w-0 flex-1">{said.text}</span>
          {said.id !== null && <button type="button" onClick={undoMove} className="min-h-[44px] px-2 font-medium underline">{t('Undo')}</button>}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {days.map((d) => {
          const key = toDateInput(d);
          const here = (entries || []).filter((e) => e.day === key);
          return (
            <section key={key} data-day={key} className={`${cardClass} ${drag.over === key && drag.from !== key ? 'ring-4 ring-life-600 bg-life-50 dark:bg-life-700' : key === today ? 'ring-2 ring-life-400' : ''}`}>
              <div className="mb-1 flex items-center gap-2">
                <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{d.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
                <button type="button" onClick={() => setEditing({ day: key })} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200" aria-label={t('Add to {day}', { day: key })}>{t('+ Add')}</button>
              </div>
              {here.length === 0 ? <p className="text-sm text-gray-400 dark:text-life-400">{t('Nothing planned.')}</p> : (
                <ul className="space-y-1.5">
                  {here.map((e, i) => {
                    const body = (
                      <>
                        <Icon of={e.kind} />
                        <span className="flex-1">
                          <span className="block text-sm text-gray-800 dark:text-life-50">{e.time && <span className="mr-1 font-medium">{clockWords(e.time) || e.time}</span>}{entryTitle(e)}</span>
                          {e.repeats && <span className="block text-xs text-gray-500 dark:text-life-300" data-repeats-words>{t(REPEAT_WORDS[e.repeats])}</span>}
                          {e.detail && <span className="block text-xs text-gray-500 dark:text-life-300">{entryDetail(e).replace(/\b(\d{1,2}:\d{2})\b/g, (clock) => clockWords(clock) || clock)}</span>}
                        </span>
                      </>
                    );
                    const grabKey = `${e.id}@${e.day}`;
                    const lift = movable(e) ? { ...drag.grab(grabKey, e.title, e.day), className: draggableClass, 'data-drag-ok': true } : {};
                    return (
                      <li key={`${e.kind}-${e.id ?? e.link}-${i}`} className={`flex flex-wrap items-start ${drag.dragging === grabKey ? 'opacity-40' : ''}`}>
                        {e.kind === 'event' && e.id !== null && <PickBox sel={sel} id={e.id} name={e.title} />}
                        <div className="min-w-0 flex-1">
                        <div {...lift}>
                        {e.link
                          ? <Link to={e.link} className="flex min-h-11 items-start gap-2 rounded-lg px-1 py-0.5 hover:bg-life-50 dark:hover:bg-life-700">{body}</Link>
                          : e.kind === 'outside' ? <span className="flex items-start gap-2 px-1 py-0.5">{body}</span>
                          : <button type="button" onClick={() => edit(e)} className="flex min-h-11 w-full items-start gap-2 rounded-lg px-1 py-0.5 text-left hover:bg-life-50 dark:hover:bg-life-700">{body}</button>}
                        </div>
                        <TagChips tags={e.tag_list} className="pl-7" />
                        </div>
                        {movable(e) && <button type="button" onClick={() => setMoving(e)} data-move-event aria-label={t('Move {title} to another day', { title: e.title })} className="min-h-[44px] min-w-[44px] rounded-lg px-2 text-sm text-life-600 hover:underline dark:text-life-200">{t('Move')}</button>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      {editing && (
        <Modal title={editing.id ? editing.title : t('Something on the calendar')} onClose={() => setEditing(null)}>
          <EventForm event={editing} onDone={() => { setEditing(null); load(); }} />
        </Modal>
      )}
      {drag.ghost}
      {moving && (
        <MoveDayPicker title={t('Move {title}', { title: moving.title })} from={moving.day}
          hint={[t('Now on {day}.', { day: dayWords(moving.day) }), moving.time ? t('Its time stays the same.') : '', moving.yearly ? t('It comes every year, so this moves it every year.') : '', moving.repeats ? t('It repeats, so this moves it every time.') : ''].filter(Boolean).join(' ')}
          days={days.map((d) => ({ key: toDateInput(d), text: d.toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' }) }))}
          onPick={(to) => moveEntry(moving, to)} onClose={() => setMoving(null)} />
      )}
      {entries && <WeekSheet start={start} entries={entries} />}
    </div>
  );
}

/** How an event can come round, and the words for each. */
const REPEATS = [['weekly', 'Every week'], ['two_weeks', 'Every two weeks'], ['monthly', 'Every month']];
const REPEAT_WORDS = Object.fromEntries(REPEATS);

function EventForm({ event, onDone }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: event.title || '', day: event.day, end_day: event.end_day || '', time: event.time || '', note: event.note || '', yearly: Boolean(event.yearly), repeats: event.repeats || '', until: event.repeat_until || '', travel: event.travel_minutes ? String(event.travel_minutes) : '', justMe: Boolean(event.just_me) });
  const [tags, setTags] = useState(event.tag_list || []);
  const [error, setError] = useState('');
  // Remove asks first, names the date, and can't be pressed twice. There is no Undo: what it was tied to (its tags, a holiday made from it) cannot be put back exactly.
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const sent = useRef(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const repeats = form.yearly ? null : form.repeats || null;
    const body = { title: form.title, day: form.day, end_day: form.yearly || repeats ? null : form.end_day || null, time: form.time || null, note: form.note || null, yearly: form.yearly, repeats, repeat_until: repeats && form.until ? form.until : null, travel_minutes: form.time && form.travel ? Number(form.travel) : null, ...(event.id && event.mine === false ? {} : { just_me: form.justMe }) };
    try {
      const { data } = event.id ? await axios.put(`/api/calendar/events/${event.id}`, body) : await axios.post('/api/calendar/events', body);
      await saveTags('event', data.id, tags);
      onDone(); if (!event.id) askReminder();
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const remove = async () => {
    if (sent.current) return;
    sent.current = true; setRemoving(true); setError('');
    try { await axios.delete(`/api/calendar/events/${event.id}`); onDone(); }
    catch (err) { setError(errorMessage(err, t("That wasn't removed. Try again."))); sent.current = false; setRemoving(false); }
  };
  // A birthday, anniversary or other yearly date becomes a holiday with one tap: its own plan each year, started from last year's.
  const makeHoliday = async () => {
    try { const { data } = await axios.post('/api/plans/holidays/from-event', { event_id: event.id }); navigate(`/plans/${data.years[0].plan_id}`); } catch (err) { setError(errorMessage(err, t("Couldn't make that a holiday"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('What *')}><input required autoFocus={!event.id} value={form.title} onChange={set('title')} placeholder={t('e.g. Dentist')} className={inputClass} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('Day *')}><input required type="date" value={form.day} onChange={set('day')} className={inputClass} /></Field>
        <Field label={t('Until (if longer)')}><input type="date" min={form.day} value={form.yearly || form.repeats ? '' : form.end_day} disabled={form.yearly || Boolean(form.repeats)} onChange={set('end_day')} className={inputClass} /></Field>
        <Field label={t('Time (empty: all day)')}><input type="time" value={form.time} onChange={set('time')} className={inputClass} /></Field>
      </div>
      <Field label={t('Minutes to get there (only with a time)')}>
        <input type="number" inputMode="numeric" min="1" max="720" step="1" value={form.travel} disabled={!form.time} onChange={set('travel')} aria-label={t('Minutes to get there')} placeholder={t('e.g. 25')} className={inputClass} />
        <span className="mt-1 block text-xs text-gray-500 dark:text-life-300">{t('You type it. Nothing is looked up. The morning reminder then says when to leave.')}</span>
      </Field>
      <Field label={t('A note')}><input value={form.note} onChange={set('note')} className={inputClass} /></Field>
      <TagPicker value={tags} onChange={setTags} />
      {/* Every week, two weeks or month: one event from its day on. Every year is its own box below, for birthdays. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t('Repeats')}>
          <select value={form.yearly ? '' : form.repeats} disabled={form.yearly} onChange={set('repeats')} className={inputClass} data-repeats>
            <option value="">{t('Once')}</option>
            {REPEATS.map(([value, words]) => <option key={value} value={value}>{t(words)}</option>)}
          </select>
        </Field>
        {form.repeats && !form.yearly && (
          <Field label={t('Last day (empty: it goes on)')}><input type="date" min={form.day} value={form.until} onChange={set('until')} className={inputClass} data-repeat-until /></Field>
        )}
      </div>
      <label className="flex cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={form.yearly} onChange={(e) => setForm({ ...form, yearly: e.target.checked })} className="mt-0.5 accent-life-600" />
        <span>{t('Every year')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('A birthday or an anniversary. Give the day it first happened, year and all, and the calendar counts the years.')}</span></span>
      </label>
      {!(event.id && event.mine === false) && (
        <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50">
          <input type="checkbox" checked={form.justMe} onChange={(e) => setForm({ ...form, justMe: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
          <span>{t('Just me')} <span className="block text-xs text-gray-500 dark:text-life-300">{t("Others in the household won't see this.")}</span></span>
        </label>
      )}
      {event.id && event.yearly && (
        <button type="button" onClick={makeHoliday} className="min-h-[44px] w-full rounded-xl border border-life-200 px-3 text-sm text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-800">
          <Icon of="holiday" /> {t('Make it a holiday: its own gifts, menu, guests, decor and notes each year')}
        </button>
      )}
      {event.id && asking && (
        <div className="space-y-2 rounded-lg bg-honey-100 p-3 text-sm text-gray-800" role="group" aria-label={t('Remove this date')} data-remove-ask>
          <p>{[t('Remove "{title}"?', { title: event.title }), event.yearly ? t('It comes every year, so this removes it every year.') : '', event.repeats ? t('It repeats, so this removes it every time.') : '', tags.length ? t('Its tags are taken off it.') : '', t("This can't be undone.")].filter(Boolean).join(' ')}</p>
          {event.yearly && <p>{t('If you made it a holiday, the holiday stays.')}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={removing} onClick={remove} className="min-h-[44px] rounded-xl border border-red-300 px-4 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">{t('Yes, remove it')}</button>
            <button type="button" disabled={removing} autoFocus onClick={() => setAsking(false)} className={`${quietButtonClass} min-h-[44px]`}>{t('Keep it')}</button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {/* As it was saved. Not on one marked "Just me", like the iPhone's cards. */}
      {event.id && !event.just_me && <SendCardButton card={{ kind: 'event', title: event.title, day: longDay(event.shown_day ?? event.day), time: event.time ? clockWords(event.time) || event.time : t('All day') }} />}
      <div className="flex items-center justify-between">
        {event.id ? <button type="button" disabled={removing} onClick={() => { setAsking(true); setError(''); }} className="min-h-[44px] px-2 text-sm text-red-600 hover:underline disabled:opacity-50">{t('Remove')}</button> : <span />}
        <button type="submit" disabled={removing} className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

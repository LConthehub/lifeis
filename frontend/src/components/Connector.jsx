import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CopyLine } from './Copy';
import { OnOffBox } from './OnOff';
import ServiceRow from './ServiceRow';
import { Field, inputClass, buttonClass, quietButtonClass, errorMessage, HowThisWorks } from './ui';
import { dateLocale, t, said } from '../lang.js';

// Settings → AI: letting an AI app read (and, if allowed, add to) this Life Is.
// Off for the household until the person in charge turns it on. Nothing here shows anywhere else.
const tall = 'min-h-[44px]';
const input = `${inputClass} ${tall}`;
const solid = `${buttonClass} ${tall}`;
const quiet = `${quietButtonClass} ${tall}`;
const danger = `${quiet} !border-red-300 !text-red-700 dark:!text-red-300`;

/** A day ("2026-11-25") or a moment, as words for this person. */
export const dayWords = (value) => {
  if (!value) return '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const date = day ? new Date(y, m - 1, d) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
};

/** The boxes for what a connection may see. All unticked at first; money carries its own warning. */
export function SectionTicks({ sections, value, onChange, name = 'sections' }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('What it may see')}</legend>
      {sections.map((s) => (
        <div key={s.id}>
          <label className="flex min-h-[44px] items-start gap-3 py-1.5 text-sm text-gray-800 dark:text-life-50">
            <input type="checkbox" name={name} value={s.id} checked={value.includes(s.id)} onChange={() => toggle(s.id)} className="mt-0.5 h-5 w-5 flex-none" />
            <span>{said(s.title)} <span className="block text-xs text-gray-500 dark:text-life-300">{said(s.says)}</span></span>
          </label>
          {s.warning && <p className="ml-8 text-xs text-honey-700" data-warning={s.id}>{said(s.warning)}</p>}
        </div>
      ))}
    </fieldset>
  );
}

/** Under "It may add things": moving pantry items to the trash. Checked to begin with; shown only while adding is checked. */
export function TrashTick({ checked, onChange }) {
  return (
    <label className="ml-8 flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none" />
      <span>{t('It may move pantry items to the trash')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('They stay in your trash for 30 days, where you can bring them back. Life Is tells your AI app to ask you first.')}</span></span>
    </label>
  );
}

export function ConnectorService() {
  const [c, setC] = useState(null);
  const [editing, setEditing] = useState(null); // { id, name, sections, may_add, may_change_pantry, may_tidy_groceries, may_trash_pantry, may_change_wishlist, may_edit, may_remove }
  const [cutting, setCutting] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { axios.get('/api/connector').then(({ data }) => setC(data)).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  if (!c) return null;

  const run = async (work, done) => {
    setMessage(null); setBusy(true);
    try { setC((await work()).data); if (done) setMessage({ ok: done }); } catch (err) { setMessage({ error: errorMessage(err, t("That didn't work. Try again in a moment.")) }); }
    setBusy(false);
  };
  const names = Object.fromEntries(c.sections.map((s) => [s.id, s.title]));
  const seeing = (conn) => (conn.sections.length ? conn.sections.map((id) => names[id] ?? id).join(', ') : t('Nothing yet'));
  const save = (e) => {
    e.preventDefault();
    run(() => axios.put(`/api/connector/connections/${editing.id}`, { name: editing.name, sections: editing.sections, may_add: editing.may_add, may_change_pantry: editing.may_change_pantry, may_tidy_groceries: editing.may_tidy_groceries, may_trash_pantry: editing.may_trash_pantry, may_change_wishlist: editing.may_change_wishlist, may_edit: editing.may_edit, may_remove: editing.may_remove }), t('Saved.'))
      .then(() => setEditing(null));
  };

  return (
    <ServiceRow icon="assistant" title={t('Use Life Is from your AI app')} line={t('Lets an AI app, such as Claude, look at the parts you pick.')} on={Boolean(c.household_on)} anchors={['ai-apps']} data-connector>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {t('An AI app, such as Claude, can look at parts of your Life Is that you pick, and add, change or remove things if you let it.')} <span className="font-medium">{t('What it does:')}</span> {said(c.service.sends)}
      </p>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{said(c.never)}</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t("A connection ends by itself if you don't use it for {days} days.", { days: c.unused_days })}</p>

      {!c.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This can't be tried in the demo.")}</p> : (
        <div className="mt-3 space-y-4">
          <OnOffBox
            name="connector-on" label={t('Turn on use from an AI app')} checked={c.household_on} disabled={!c.is_admin || busy}
            why={c.is_admin ? '' : t('Only the person in charge of this Life Is can change this.')}
            onChange={(on) => {
              if (!on && !window.confirm(t('Turn this off for everyone? Every connected AI app is cut off at once.'))) return;
              run(() => axios.put('/api/connector/household', { on }));
            }} />

          {c.household_on && (
            <>
              {c.reach.ok ? (
                <div className="space-y-1 text-sm text-gray-800 dark:text-life-50" data-reach="ok">
                  <p>{t('Paste this address into your AI app:')}</p>
                  <CopyLine text={c.address} what={t('the address')} />
                </div>
              ) : (
                <div className="space-y-1 text-sm text-honey-700" data-reach="no">
                  <p>{said(c.reach.why)} {t('The install guide says how to reach your Life Is from outside your home.')}</p>
                  <p><a href="https://lifeis.living/docs/install.html" target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center underline">{t('Read the install guide')}</a></p>
                </div>
              )}
              <ol className="list-decimal space-y-0.5 pl-5 text-sm text-gray-700 dark:text-life-100">
                <li>{t('Paste the address in your AI app.')}</li>
                <li>{t('Sign in to Life Is when the app sends you here.')}</li>
                <li>{t('Name the connection and check what it may see.')}</li>
              </ol>

              {message && <p className={`text-sm ${message.error ? 'text-red-600' : 'text-life-700 dark:text-life-200'}`} role={message.error ? 'alert' : 'status'}>{message.error || message.ok}</p>}

              <div>
                <h4 className="text-sm font-medium text-gray-700 dark:text-life-100">{t('Your connections')}</h4>
                {c.connections.length === 0 ? <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('No AI app is connected.')}</p> : (
                  <ul className="mt-1 space-y-3" aria-label={t('Your connections')}>
                    {c.connections.map((conn) => (
                      <li key={conn.id} className="space-y-2 rounded-xl border border-life-100 p-3 dark:border-life-700" data-connection={conn.id}>
                        {editing?.id === conn.id ? (
                          <form onSubmit={save} className="space-y-3" aria-label={t('Change {name}', { name: conn.name })}>
                            <Field label={t('Its name')}><input value={editing.name} maxLength={60} required onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={input} /></Field>
                            <SectionTicks sections={c.sections} value={editing.sections} onChange={(sections) => setEditing({ ...editing, sections })} name="edit-sections" />
                            <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
                              <input type="checkbox" checked={editing.may_add} onChange={(e) => setEditing({ ...editing, may_add: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" />
                              <span>{t('It may add things')} <span className="block text-xs text-gray-500 dark:text-life-300">{said(c.adds)}</span></span>
                            </label>
                            {editing.may_add && <TrashTick checked={editing.may_trash_pantry} onChange={(on) => setEditing({ ...editing, may_trash_pantry: on })} />}
                            <HowThisWorks>{(c.adds_more ?? []).map((line) => <p key={line}>{said(line)}</p>)}</HowThisWorks>
                            <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
                              <input type="checkbox" checked={editing.may_change_pantry} onChange={(e) => setEditing({ ...editing, may_change_pantry: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" />
                              <span>{t('It may change pantry amounts')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('It can set how much of something is in your pantry, or mark it used up. It never removes an item.')}</span></span>
                            </label>
                            <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
                              <input type="checkbox" checked={editing.may_tidy_groceries} onChange={(e) => setEditing({ ...editing, may_tidy_groceries: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" />
                              <span>{t('It may check off and remove grocery lines')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('It can check lines off and put them back. It can also move a line to your trash, and Life Is tells your AI app to ask you first.')}</span></span>
                            </label>
                            <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
                              <input type="checkbox" checked={editing.may_change_wishlist} onChange={(e) => setEditing({ ...editing, may_change_wishlist: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" data-may-wishlist />
                              <span>{t('It may add to and change the wishlist')} <span className="block text-xs text-gray-500 dark:text-life-300">{t("It needs Wishlist checked above. It can put a wish on someone's list, change a wish and mark it got. It never takes one off, and it never sees a wish meant as a gift for you.")}</span></span>
                            </label>
                            <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
                              <input type="checkbox" checked={Boolean(editing.may_edit)} onChange={(e) => setEditing({ ...editing, may_edit: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" data-may-edit />
                              <span>{t('It may change things')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('In the parts checked above, it can change an event, a meal, a recipe, a thing, a project, a jotting or spending, and check off a jotting, a project or a title on a list.')}</span></span>
                            </label>
                            <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-800 dark:text-life-50">
                              <input type="checkbox" checked={Boolean(editing.may_remove)} onChange={(e) => setEditing({ ...editing, may_remove: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" data-may-remove />
                              <span>{t('It may remove things (to the trash)')} <span className="block text-xs text-gray-500 dark:text-life-300">{t('Only when you ask it to. Everything goes to your trash for 30 days, where you can bring it back, and the person in charge sees a line on Home.')}</span></span>
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <button type="submit" disabled={busy} className={solid}>{t('Save')}</button>
                              <button type="button" onClick={() => setEditing(null)} className={quiet}>{t('Not now')}</button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                              <span className="font-medium text-gray-900 dark:text-life-50">{conn.name}</span>
                              <span className="text-xs text-gray-600 dark:text-life-200">{conn.app_name}</span>
                            </div>
                            <p className="text-sm text-gray-700 dark:text-life-100">{t('May see: {what}', { what: seeing(conn) })}</p>
                            <p className="text-sm text-gray-700 dark:text-life-100">{[conn.may_add ? (conn.may_trash_pantry ? t('It may add things and move pantry items to the trash.') : t('It may add things.')) : t('It may not add things.'), conn.may_change_pantry && t('It may change pantry amounts.'), conn.may_tidy_groceries && t('It may check off and remove grocery lines.'), conn.may_change_wishlist && t('It may add to and change the wishlist.'), conn.may_edit && t('It may change things.'), conn.may_remove && t('It may remove things to the trash when you ask.')].filter(Boolean).join(' ')}</p>
                            <p className="text-xs text-gray-600 dark:text-life-200">{conn.last_used_on ? t("Last used {date}. Ends by itself on {ends} if it isn't used.", { date: dayWords(conn.last_used_on), ends: dayWords(conn.ends_on) }) : t("Never used. Ends by itself on {ends} if it isn't used.", { ends: dayWords(conn.ends_on) })}</p>
                            {cutting === conn.id ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm text-gray-800 dark:text-life-50">{t('Cut off "{name}"? It stops working at once.', { name: conn.name })}</span>
                                <button type="button" disabled={busy} onClick={() => run(() => axios.delete(`/api/connector/connections/${conn.id}`), t('Cut off "{name}".', { name: conn.name })).then(() => setCutting(null))} className={danger}>{t('Yes, cut it off')}</button>
                                <button type="button" onClick={() => setCutting(null)} className={quiet}>{t('Keep it')}</button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                <button type="button" onClick={() => { setEditing({ id: conn.id, name: conn.name, sections: conn.sections, may_add: conn.may_add, may_change_pantry: conn.may_change_pantry, may_tidy_groceries: conn.may_tidy_groceries, may_trash_pantry: conn.may_trash_pantry, may_change_wishlist: conn.may_change_wishlist, may_edit: conn.may_edit, may_remove: conn.may_remove }); setMessage(null); }} className={quiet} aria-label={t('Change {name}', { name: conn.name })}>{t('Change')}</button>
                                <button type="button" onClick={() => setCutting(conn.id)} className={danger} aria-label={t('Cut off {name}', { name: conn.name })}>{t('Cut off')}</button>
                              </div>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h4 className="text-sm font-medium text-gray-700 dark:text-life-100">{t('What it has done')}</h4>
                {c.log.length === 0 ? <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('Nothing yet. Lines are kept for 90 days.')}</p> : (
                  <ul className="mt-1 divide-y divide-life-100 text-sm dark:divide-life-700" aria-label={t('What it has done')}>
                    {c.log.map((line) => (
                      <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-log={line.id}>
                        <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50">
                          <span className="block text-xs text-gray-500 dark:text-life-300">{dayWords(line.at)} · {line.connection}</span>
                          {said(line.what)}
                        </span>
                        {line.undone ? <span className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Undone')}</span>
                          : line.can_undo && <button type="button" disabled={busy} onClick={() => run(() => axios.post(`/api/connector/log/${line.id}/undo`), t('Undone.'))} className={quiet}>{t('Undo')}</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </ServiceRow>
  );
}

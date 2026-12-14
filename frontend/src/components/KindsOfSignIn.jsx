import { useRef, useState } from 'react';
import axios from 'axios';
import { OnOffBox } from './OnOff';
import { buttonClass, errorMessage, Field, inputClass, quietButtonClass } from './ui';
import { t, said as sayIt } from '../lang.js';
import { FamilyScreenSettings } from './FamilyScreenSettings';

const touch = 'min-h-[44px]';

/**
 * Kinds of sign-in, inside Your household: an adult makes a Kid sign-in (for a child already in the household) or, if
 * they are a person in charge, a Helper sign-in, and sets the last day either one works. What each kind may reach is
 * decided on the server; the words here say it plainly. Nobody changes a sign-in's kind: to change it, make a new one.
 */
export function KindsOfSignIn({ home, reload }) {
  const [kid, setKid] = useState({ child: '', username: '', password: '' });
  const [helper, setHelper] = useState({ name: '', username: '', password: '', ends_on: '' });
  const [ends, setEnds] = useState({});
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');

  const attempt = async (work, ok) => {
    setError(''); setSaid('');
    try { await work(); setSaid(ok); await reload(); } catch (err) { setError(errorMessage(err, t("That didn't work"))); }
  };
  const makeKid = (e) => {
    e.preventDefault();
    attempt(async () => {
      await axios.post('/api/household/signins', { kind: 'kid', child: Number(kid.child), username: kid.username, password: kid.password });
      setKid({ child: '', username: '', password: '' });
    }, t('Made. They can sign in now.'));
  };
  const makeHelper = (e) => {
    e.preventDefault();
    attempt(async () => {
      await axios.post('/api/household/signins', { kind: 'helper', name: helper.name, username: helper.username, password: helper.password, ends_on: helper.ends_on || null });
      setHelper({ name: '', username: '', password: '', ends_on: '' });
    }, t('Made. They can sign in now.'));
  };
  const choose = (s, body, ok) => attempt(async () => { await axios.put(`/api/household/signins/${s.id}`, body); }, ok);
  const toggleOutside = (s, key, on) => choose(s, { outside: on ? [...new Set([...s.outside, key])] : s.outside.filter((k) => k !== key) }, t('Saved.'));
  const toggleShare = (s, share, on) => {
    const wanted = new Set(s.parts);
    for (const part of share.parts) { if (on) wanted.add(part); else wanted.delete(part); }
    return choose(s, { parts: [...wanted] }, t('Saved.'));
  };
  // The chores and routines given to a helper: the helper sees only these. Each box saves at once.
  // Two quick taps must both count: the list is kept here as it is changed, and the saves go one after the other, each with the latest list.
  const given = useRef({});
  const saves = useRef(Promise.resolve());
  const toggleGive = (s, kind, id, on) => {
    const key = `${s.id}:${kind}`;
    const now = given.current[key] ?? s.gives[kind];
    const next = on ? [...new Set([...now, id])] : now.filter((x) => x !== id);
    given.current[key] = next;
    saves.current = saves.current.then(() => choose(s, { gives: { [kind]: given.current[key] } }, t('Saved.')))
      .finally(() => { if (given.current[key] === next) delete given.current[key]; });
    return saves.current;
  };
  const setEnd = (s, day) => attempt(async () => { await axios.put(`/api/household/signins/${s.id}`, { ends_on: day || null }); setEnds((all) => ({ ...all, [s.id]: undefined })); },
    day ? t('Saved.') : t('Saved. This sign-in has no end date.'));

  // A family screen has its own block at the end (FamilyScreenSettings.jsx).
  const people = home.signins.filter((s) => s.kind !== 'family');

  return (
    <div className="space-y-3" data-sign-ins>
      <h3 className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Sign-ins for kids and helpers')}</h3>
      <p className="text-sm text-gray-700 dark:text-life-100">
        {t("A kid sign-in opens the family's everyday parts: the household calendar and plans, the grocery list, meals and recipes, the pets and the house manual, and the chores and routines for their own child. A kid can add to the grocery list and check things off. A kid never sees money, the things you keep private, anyone else's checkups or medicines, the incident log, mail, the assistant, keys, anything you marked Just me, or Settings beyond their own password and look. Nothing a kid does reaches outside this device unless you turn that one thing on below.")}
      </p>
      <p className="text-sm text-gray-700 dark:text-life-100" data-kid-privacy>
        {t("What a kid keeps private: their own lists and timers, and their own password and look. What you can see: what is on the shared calendar and the grocery list (what a kid adds goes on the shared list), and the chores and routine steps a kid checks off (they carry the kid's name).")}
      </p>
      <p className="text-sm text-gray-700 dark:text-life-100">
        {t('A helper sees only what an adult shares with them by name, and only until their last day. For chores and routines, only the ones you give them. They can look and check things off. They cannot add, change or remove. Choose what each helper sees under their name below.')}
      </p>

      {people.length > 0 && (
        <ul className="space-y-2" aria-label={t('Kid and helper sign-ins')}>
          {people.map((s) => (
            <li key={s.id} className="space-y-1 rounded-xl bg-life-50 p-3 dark:bg-life-700" data-sign-in>
              <div className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                <span className="min-w-0 break-words font-medium">{s.name}</span>
                <span className="rounded-full bg-card px-2 py-0.5 text-xs text-life-700 dark:bg-life-800 dark:text-life-100">{s.kind === 'kid' ? t('Kid') : t('Helper')}</span>
                {s.ended && <span className="rounded-full bg-card px-2 py-0.5 text-xs text-red-700 dark:bg-life-800 dark:text-red-300">{t('Ended')}</span>}
              </div>
              <p className="text-xs text-gray-600 dark:text-life-200">
                {s.ends_on ? t('Signs in as {username}. Works through {day}.', { username: s.username, day: s.ends_on }) : t('Signs in as {username}. No end date.', { username: s.username })}
              </p>
              {s.kind === 'kid' && (
                <fieldset className="space-y-1" data-kid-outside>
                  <legend className="text-sm font-medium text-life-800 dark:text-life-50">{t('Outside look-ups for {name}', { name: s.name })}</legend>
                  <p className="text-xs text-gray-600 dark:text-life-200" data-outside-sentence>{s.outside.length === 0 ? t('All off. Anything that sends something outside this device stays off for a kid unless you turn that one on here.') : t('On for {names}. Everything else that sends something outside this device stays off.', { names: (home.kid_services ?? []).filter((v) => s.outside.includes(v.key)).map((v) => v.name).join(` ${t('and')} `) })}</p>
                  {(home.kid_services ?? []).map((service) => (
                    <div key={service.key}>
                      <OnOffBox label={t('{name}: look up by barcode', { name: sayIt(service.name) })} checked={s.outside.includes(service.key)} onChange={(on) => toggleOutside(s, service.key, on)} />
                      <p className="ml-8 text-xs text-gray-600 dark:text-life-200">{t('What is sent: {sends}', { sends: sayIt(service.sends) })}</p>
                    </div>
                  ))}
                </fieldset>
              )}
              {s.kind === 'helper' && (
                <fieldset className="space-y-1" data-helper-shares>
                  <legend className="text-sm font-medium text-life-800 dark:text-life-50">{t('Shared with {name}', { name: s.name })}</legend>
                  <p className="text-xs text-gray-600 dark:text-life-200">
                    {s.parts.length === 0 ? t('Nothing yet. {name} sees nothing until you share something.', { name: s.name }) : t('{name} sees only what is checked, and can look and check things off.', { name: s.name })}
                  </p>
                  {(home.helper_shares ?? []).map((share) => (
                    <OnOffBox key={share.key} label={share.label} checked={share.parts.every((p) => s.parts.includes(p))} onChange={(on) => toggleShare(s, share, on)} />
                  ))}
                </fieldset>
              )}
              {s.kind === 'helper' && s.parts.includes('things/upkeep') && (
                <fieldset className="space-y-1" data-helper-gives="chores">
                  <legend className="text-sm font-medium text-life-800 dark:text-life-50">{t('Chores given to {name}', { name: s.name })}</legend>
                  <p className="text-xs text-gray-600 dark:text-life-200">{s.gives.sees_all_chores ? t('Sees all chores until you give some.') : t('{name} sees only the chores checked here.', { name: s.name })}</p>
                  {(home.give_choices?.chores ?? []).length === 0 && <p className="text-xs text-gray-600 dark:text-life-200">{t('No chores yet.')}</p>}
                  {(home.give_choices?.chores ?? []).map((c) => (
                    <OnOffBox key={c.id} label={c.name} checked={s.gives.chores.includes(c.id)} onChange={(on) => toggleGive(s, 'chores', c.id, on)} />
                  ))}
                </fieldset>
              )}
              {s.kind === 'helper' && s.parts.includes('routines') && (
                <fieldset className="space-y-1" data-helper-gives="lists">
                  <legend className="text-sm font-medium text-life-800 dark:text-life-50">{t('Routines given to {name}', { name: s.name })}</legend>
                  <p className="text-xs text-gray-600 dark:text-life-200">{s.gives.sees_all_lists ? t('Sees all routines until you give some.') : t('{name} sees only the routines checked here.', { name: s.name })}</p>
                  {(home.give_choices?.lists ?? []).length === 0 && <p className="text-xs text-gray-600 dark:text-life-200">{t('No routines for a child or a pet yet.')}</p>}
                  {(home.give_choices?.lists ?? []).map((r) => (
                    <OnOffBox key={r.id} label={r.who ? `${r.name} (${r.who})` : r.name} checked={s.gives.lists.includes(r.id)} onChange={(on) => toggleGive(s, 'lists', r.id, on)} />
                  ))}
                </fieldset>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t('Last day for {name}', { name: s.name })}>
                  <input type="date" value={ends[s.id] ?? s.ends_on ?? ''} onChange={(e) => setEnds({ ...ends, [s.id]: e.target.value })} className={`${inputClass} !w-44 ${touch}`} />
                </Field>
                <button type="button" onClick={() => setEnd(s, ends[s.id] ?? s.ends_on)} disabled={ends[s.id] === undefined} className={`${quietButtonClass} ${touch}`}>{t('Save the day')}</button>
                {s.ends_on && <button type="button" onClick={() => setEnd(s, '')} className={`${quietButtonClass} ${touch}`}>{t('No end date')}</button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={makeKid} className="space-y-2 rounded-xl border border-life-200 p-3 dark:border-life-700" aria-label={t('Make a kid sign-in')}>
        <h4 className="text-sm font-medium text-life-800 dark:text-life-50">{t('Make a kid sign-in')}</h4>
        {home.children_free.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-life-100">{t('Add a child above first. A kid sign-in is for a child who is already in the household.')}</p>
        ) : (
          <>
            <Field label={t('Which child')}>
              <select value={kid.child} onChange={(e) => setKid({ ...kid, child: e.target.value })} required className={`${inputClass} ${touch}`}>
                <option value="">{t('Choose a child')}</option>
                {home.children_free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label={t('Sign-in name')}><input value={kid.username} onChange={(e) => setKid({ ...kid, username: e.target.value })} required autoCapitalize="none" autoComplete="off" className={`${inputClass} ${touch}`} /></Field>
            <Field label={t('Password (12 or more)')}><input type="password" value={kid.password} onChange={(e) => setKid({ ...kid, password: e.target.value })} required minLength={12} autoComplete="new-password" className={`${inputClass} ${touch}`} /></Field>
            <button type="submit" className={`${buttonClass} ${touch}`}>{t('Make a kid sign-in')}</button>
          </>
        )}
      </form>

      {home.you_in_charge ? (
        <form onSubmit={makeHelper} className="space-y-2 rounded-xl border border-life-200 p-3 dark:border-life-700" aria-label={t('Make a helper sign-in')}>
          <h4 className="text-sm font-medium text-life-800 dark:text-life-50">{t('Make a helper sign-in')}</h4>
          <Field label={t('Their name')}><input value={helper.name} onChange={(e) => setHelper({ ...helper, name: e.target.value })} required className={`${inputClass} ${touch}`} /></Field>
          <Field label={t('Sign-in name')}><input value={helper.username} onChange={(e) => setHelper({ ...helper, username: e.target.value })} required autoCapitalize="none" autoComplete="off" className={`${inputClass} ${touch}`} /></Field>
          <Field label={t('Password (12 or more)')}><input type="password" value={helper.password} onChange={(e) => setHelper({ ...helper, password: e.target.value })} required minLength={12} autoComplete="new-password" className={`${inputClass} ${touch}`} /></Field>
          <Field label={t('Last day it works (leave empty for no end)')}><input type="date" value={helper.ends_on} onChange={(e) => setHelper({ ...helper, ends_on: e.target.value })} className={`${inputClass} !w-44 ${touch}`} /></Field>
          <button type="submit" className={`${buttonClass} ${touch}`}>{t('Make a helper sign-in')}</button>
        </form>
      ) : (
        <p className="text-xs text-gray-500 dark:text-life-300">{t('Only a person in charge can make a helper sign-in.')}</p>
      )}

      <p className="text-xs text-gray-500 dark:text-life-300">{t('A sign-in stays the kind it was made as. To change it, make a new one.')}</p>
      {said && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{said}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <FamilyScreenSettings home={home} reload={reload} />
    </div>
  );
}

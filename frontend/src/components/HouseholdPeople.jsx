import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { buttonClass, cardClass, errorMessage, inputClass, quietButtonClass } from './ui';
import { KindsOfSignIn } from './KindsOfSignIn';
import { said, t } from '../lang.js';
import { saidSpecies } from '../saidThings.js';

const touch = 'min-h-[44px]';

/**
 * The household's people: the adults who sign in (and who is in charge), the children and pets they share, and the
 * offer to join two copies of the same child or pet. Any adult adds or renames a child or pet; only a person in charge
 * removes one. There is always at least one person in charge.
 */
export function HouseholdPeople() {
  const [home, setHome] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [chargeError, setChargeError] = useState('');
  const [child, setChild] = useState('');
  const [pet, setPet] = useState('');
  const [renaming, setRenaming] = useState(null);
  const [name, setName] = useState('');
  const [leftOn, setLeftOn] = useState(null); // the kid and helper sign-ins a turned-off adult made, which still work

  const load = useCallback(() => axios.get('/api/household').then(({ data }) => setHome(data)).catch((err) => setError(errorMessage(err, t("Couldn't load the household")))), []);
  useEffect(() => { load(); }, [load]);

  const attempt = async (work, ok = '', fail = setError) => {
    setError(''); setChargeError(''); setNote('');
    try { await work(); if (ok) setNote(ok); await load(); } catch (err) { fail(errorMessage(err, t("That didn't work"))); }
  };
  const addChild = (e) => { e.preventDefault(); attempt(async () => { await axios.post('/api/things/upkeep/members', { name: child }); setChild(''); }, t('Added.')); };
  const addPet = (e) => { e.preventDefault(); attempt(async () => { await axios.post('/api/things/pets', { name: pet }); setPet(''); }, t('Added.')); };
  const rename = (e, p) => { e.preventDefault(); attempt(async () => { await axios.put(`/api/household/people/${p.id}`, { kind: p.kind, name }); setRenaming(null); }); };
  const remove = (p) => {
    if (!window.confirm(t('Take {name} out of the household? Everyone loses them.', { name: p.name }))) return;
    attempt(() => axios.delete(p.kind === 'pet' ? `/api/things/pets/${p.id}` : `/api/things/upkeep/members/${p.id}`));
  };
  const charge = (a, inCharge) => attempt(() => axios.put(`/api/household/in-charge/${a.id}`, { in_charge: inCharge }), '', setChargeError);
  const turnOff = (a, off) => {
    if (off && !window.confirm(t('Turn off {name}? They are signed out everywhere, and their keys, connections, webhooks, links, passkeys and single sign-on stop for good. What they added stays. You can turn them back on, but they will need to sign in and make new keys.', { name: a.name }))) return;
    setLeftOn(null);
    attempt(async () => {
      const { data } = await axios.put(`/api/household/turned-off/${a.id}`, { off });
      if (off && data.change_passwords?.length) setLeftOn({ by: a.name, names: data.change_passwords });
    }, '', setChargeError);
  };
  const join = (o) => attempt(() => axios.post('/api/household/join', { kind: o.kind, keep: o.keep, drop: o.drop }), t('{name} is one now.', { name: o.name }));
  const apart = (o) => attempt(() => axios.post('/api/household/apart', { kind: o.kind, keep: o.keep, drop: o.drop }));

  if (!home) return error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null;
  const mayRemove = home.you_in_charge;

  return (
    <section className={`${cardClass} space-y-4`} aria-label={t('Your household')} data-household>
      <div>
        <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Your household')}</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-life-100">{t('Children and pets belong to everyone here. Any adult can add or rename one. Only a person in charge can remove one.')}</p>
      </div>

      {home.offers.map((o) => (
        <div key={`${o.kind}-${o.keep}-${o.drop}`} className="space-y-2 rounded-xl bg-life-50 p-3 dark:bg-life-700" role="group" aria-label={t('Join {name}', { name: o.name })} data-join-offer>
          <p className="text-sm text-gray-800 dark:text-life-50">{said(o.sentence)}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => join(o)} className={`${buttonClass} ${touch}`}>{t('Join')}</button>
            <button type="button" onClick={() => apart(o)} className={`${quietButtonClass} ${touch}`}>{t('Keep apart')}</button>
          </div>
        </div>
      ))}

      {home.proxy_warning && (
        <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-proxy-warning>{t('Visitors are reaching Life Is through a web server it was not told to trust, so they all look like one address. Guessing is slowed for each username, not for the whole home. To count visitors one by one, set TRUSTED_PROXY to that server\'s address (see Troubleshooting in the guide).')}</p>
      )}

      {leftOn && (
        <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" role="status" data-change-passwords>{t('The sign-ins {by} made for {names} still work. Change those passwords, or remove those sign-ins.', { by: leftOn.by, names: leftOn.names.join(', ') })}</p>
      )}

      <div className="space-y-2">
        <h3 className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Adults who sign in')}</h3>
        <ul className="space-y-2" aria-label={t('Adults')}>
          {home.adults.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
              <span className="min-w-0 break-words font-medium">{a.name}{a.you ? ` ${t('(you)')}` : ''}</span>
              {a.turned_off && <span className="rounded-full bg-honey-100 px-2 py-0.5 text-xs text-honey-700" data-turned-off>{t('Turned off')}</span>}
              {a.in_charge && <span className="rounded-full bg-life-50 px-2 py-0.5 text-xs text-life-700 dark:bg-life-700 dark:text-life-100">{t('Person in charge')}</span>}
              {a.in_charge && a.you && <button type="button" onClick={() => charge(a, false)} className={`${quietButtonClass} ${touch}`}>{t('Step down')}</button>}
              {home.you_admin && !a.you && !a.turned_off && <button type="button" onClick={() => turnOff(a, true)} className={`${quietButtonClass} ${touch}`} aria-label={t('Turn off {name}', { name: a.name })}>{t('Turn off this adult')}</button>}
              {home.you_admin && !a.you && a.turned_off && <button type="button" onClick={() => turnOff(a, false)} className={`${quietButtonClass} ${touch}`} aria-label={t('Turn {name} back on', { name: a.name })}>{t('Turn back on')}</button>}
              {!a.in_charge && mayRemove && <button type="button" onClick={() => charge(a, true)} className={`${quietButtonClass} ${touch}`} aria-label={t('Make {name} a person in charge', { name: a.name })}>{t('Make a person in charge')}</button>}
            </li>
          ))}
        </ul>
        {chargeError && <p className="text-sm text-red-600" role="alert">{chargeError}</p>}
        <p className="text-xs text-gray-500 dark:text-life-300">{t('There is always at least one person in charge. The last one cannot step down.')}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Children and pets')}</h3>
        {home.people.length === 0 && <p className="text-sm text-gray-600 dark:text-life-100">{t('Nobody yet.')}</p>}
        <ul className="space-y-2" aria-label={t('Children and pets')}>
          {home.people.map((p) => (
            <li key={`${p.kind}-${p.id}`} className="space-y-1">
              {renaming === `${p.kind}-${p.id}` ? (
                <form onSubmit={(e) => rename(e, p)} className="flex flex-wrap gap-2">
                  <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('New name for {name}', { name: p.name })} className={`${inputClass} !w-44 ${touch}`} />
                  <button type="submit" disabled={!name.trim()} className={`${buttonClass} ${touch}`}>{t('Save')}</button>
                  <button type="button" onClick={() => setRenaming(null)} className={`${quietButtonClass} ${touch}`}>{t('Cancel')}</button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-life-50">
                  <span className="min-w-0 break-words font-medium">{p.name}</span>
                  <span className="text-xs text-gray-500 dark:text-life-300">{p.kind === 'pet' ? (p.species ? t('Pet, {species}', { species: saidSpecies(p.species) }) : t('Pet')) : t('Child')} · {t('added by {name}', { name: p.added_by })}</span>
                  {/* The buttons sit together on their own line, so a long name never leaves one hanging. */}
                  <div className="flex w-full gap-2">
                    <button type="button" onClick={() => { setRenaming(`${p.kind}-${p.id}`); setName(p.name); }} className={`${quietButtonClass} ${touch}`} aria-label={t('Rename {name}', { name: p.name })}>{t('Rename')}</button>
                    {p.can_remove && <button type="button" onClick={() => remove(p)} className={`${quietButtonClass} ${touch}`} aria-label={t('Remove {name}', { name: p.name })}>{t('Remove')}</button>}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={addChild} className="flex flex-wrap gap-2">
          <input value={child} onChange={(e) => setChild(e.target.value)} aria-label={t("A child's name")} placeholder={t("A child's name")} className={`${inputClass} !w-44 ${touch}`} />
          <button type="submit" disabled={!child.trim()} className={`${quietButtonClass} ${touch}`}>{t('Add a child')}</button>
        </form>
        <form onSubmit={addPet} className="flex flex-wrap gap-2">
          <input value={pet} onChange={(e) => setPet(e.target.value)} aria-label={t("A pet's name")} placeholder={t("A pet's name")} className={`${inputClass} !w-44 ${touch}`} />
          <button type="submit" disabled={!pet.trim()} className={`${quietButtonClass} ${touch}`}>{t('Add a pet')}</button>
        </form>
        {!mayRemove && <p className="text-xs text-gray-500 dark:text-life-300">{t('Only a person in charge can remove someone.')}</p>}
      </div>

      <KindsOfSignIn home={home} reload={load} />

      {note && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{note}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}

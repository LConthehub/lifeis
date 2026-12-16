import { useEffect, useState } from 'react';
import axios from 'axios';
import { OnOffBox } from './OnOff';
import { buttonClass, errorMessage, Field, HowThisWorks, inputClass, quietButtonClass } from './ui';
import { Link } from 'react-router-dom';
import { t, said as sayIt } from '../lang.js';
import { rich } from './Rich';

const touch = 'min-h-[44px]';

/**
 * The family screen, inside Your household (Settings): a person in charge makes a sign-in for a shared screen in the
 * house (a photo frame, or a computer in the family room), and chooses what it leaves out. What it may reach is decided
 * on the server (server/src/kinds.ts and core/src/familyScreen.ts); the words here say it plainly.
 *
 * `home` is the answer of GET /api/household: its sign-ins, whether you are in charge, and what the weather sends.
 */
export function FamilyScreenSettings({ home, reload }) {
  const screens = home.signins.filter((s) => s.kind === 'family');
  const [made, setMade] = useState({ name: t('Family room'), username: '', password: '' });
  const [places, setPlaces] = useState([]);
  const [weatherOn, setWeatherOn] = useState(false);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');

  // The places a screen can leave out, and whether your own weather is on (the screen can only show yours).
  useEffect(() => {
    if (screens.length === 0) return;
    axios.get('/api/things/places').then(({ data }) => setPlaces(Array.isArray(data) ? data : [])).catch(() => setPlaces([]));
    axios.get('/api/weather').then(({ data }) => setWeatherOn(Boolean(data?.place))).catch(() => setWeatherOn(false));
  }, [screens.length]);

  const attempt = async (work, ok) => {
    setError(''); setSaid('');
    try { await work(); setSaid(ok); await reload(); } catch (err) { setError(errorMessage(err, t("That didn't work"))); }
  };
  const make = (e) => {
    e.preventDefault();
    attempt(async () => {
      await axios.post('/api/household/signins', { kind: 'family', name: made.name, username: made.username, password: made.password });
      setMade({ name: t('Family room'), username: '', password: '' });
    }, t('Made. Sign in with it on the screen, in its web browser.'));
  };
  const save = (s, screen) => attempt(async () => { await axios.put(`/api/household/signins/${s.id}`, { screen }); }, t('Saved.'));
  const signOutEverywhere = (s) => attempt(async () => {
    // A last day before today ends the sign-in now and signs the screen out (signins.ts). Clearing it lets it sign in again.
    const d = new Date(); d.setDate(d.getDate() - 1);
    const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await axios.put(`/api/household/signins/${s.id}`, { ends_on: yesterday });
  }, t('Signed out. To use it again, choose No end date and sign in on the screen.'));

  // Only top places and their direct children are offered: hiding a place hides everything inside it.
  const top = places.filter((p) => p.parent_id === null || places.some((q) => q.id === p.parent_id && q.parent_id === null));

  return (
    <div className="space-y-3 rounded-xl border border-life-200 p-3 dark:border-life-700" data-family-screen-settings>
      <h4 className="text-sm font-medium text-life-800 dark:text-life-50">{t('Family screen')}</h4>
      <p className="text-sm text-gray-700 dark:text-life-100">{t('A shared screen for the family room: the week, the grocery list and where things are kept.')}</p>
      <HowThisWorks>
        <p>
          {t("Sign in with it on a photo frame or a computer, in its web browser, and leave it on. It stays signed in, and rests after a few minutes with a clock and a picture. It shows the household's calendar and meals, your chores and home jobs by name, and food to use up. Anyone in the room can add to the grocery list or check something off. It can look up where your things and your movies, books and music are kept.")}
        </p>
        <p className="mt-2">
          {t("It never shows money, bills, health, medicines, notes on events, anything marked Just me, guns or ammunition, or Settings. It can't change its own password. Nobody can make it an adult or put it in charge.")}
        </p>
      </HowThisWorks>
      <p className="text-xs text-gray-600 dark:text-life-200" data-family-privacy>{t("Anyone in the room can see it. Leave out the places you'd rather keep to yourself below.")}</p>

      {screens.map((s) => (
        <div key={s.id} className="space-y-2 rounded-xl bg-life-50 p-3 dark:bg-life-700" data-family-screen-row>
          <p className="text-sm font-medium text-gray-800 dark:text-life-50">{s.name} <span className="text-xs font-normal text-gray-600 dark:text-life-200">{s.ended ? t('signs in as {name}. Signed out.', { name: s.username }) : t('signs in as {name}', { name: s.username })}</span></p>
          <div>
            <OnOffBox label={t('Show the weather')} checked={Boolean(s.screen?.weather)} disabled={!weatherOn && !s.screen?.weather} why={rich(t('Turn on your own weather in {settings} first.'), { settings: <Link to="/settings#weather" className="underline">{t('Settings')}</Link> })}
              onChange={(on) => save(s, { weather: on })} />
            <p className="ml-8 text-xs text-gray-600 dark:text-life-200">{t('What is sent:')} {sayIt(home.family_weather_sends)}</p>
          </div>
          {top.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium text-life-800 dark:text-life-50">{t('Places it leaves out')}</legend>
              <p className="text-xs text-gray-600 dark:text-life-200">{t('Things in a checked place, and the places inside it, never show on the screen.')}</p>
              {top.map((p) => (
                <OnOffBox key={p.id} label={p.path} checked={(s.screen?.hidden_places ?? []).includes(p.id)}
                  onChange={(on) => {
                    const now = new Set(s.screen?.hidden_places ?? []);
                    if (on) now.add(p.id); else now.delete(p.id);
                    save(s, { hidden_places: [...now] });
                  }} />
              ))}
            </fieldset>
          )}
          {!s.ended && <button type="button" onClick={() => signOutEverywhere(s)} className={`${quietButtonClass} ${touch}`}>{t('Sign the screen out')}</button>}
        </div>
      ))}

      {home.you_in_charge ? (
        <form onSubmit={make} className="space-y-2" aria-label={t('Make a family screen sign-in')}>
          <Field label={t('Screen name')}><input value={made.name} onChange={(e) => setMade({ ...made, name: e.target.value })} required maxLength={40} className={`${inputClass} ${touch}`} /></Field>
          <Field label={t('Sign-in name')}><input value={made.username} onChange={(e) => setMade({ ...made, username: e.target.value })} required autoCapitalize="none" autoComplete="off" className={`${inputClass} ${touch}`} /></Field>
          <Field label={t('Password (12 or more)')}><input type="password" value={made.password} onChange={(e) => setMade({ ...made, password: e.target.value })} required minLength={12} autoComplete="new-password" className={`${inputClass} ${touch}`} /></Field>
          <button type="submit" className={`${buttonClass} ${touch}`}>{t('Make a family screen')}</button>
        </form>
      ) : (
        <p className="text-xs text-gray-500 dark:text-life-300">{t('Only a person in charge can make a family screen.')}</p>
      )}
      {said && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{said}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}

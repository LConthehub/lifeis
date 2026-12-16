import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import ServiceRow from './ServiceRow';
import axios from 'axios';
import { OnOffBox } from './OnOff';
import { quietButtonClass, cardClass, errorMessage } from './ui';
import { dateLocale, plural, t, said } from '../lang.js';
import { rich } from './Rich';

const NHTSA_RECALLS = 'https://www.nhtsa.gov/recalls';
const tall = 'min-h-[44px]';

const dayText = (day) => (day ? new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const whenText = (stamp) => (stamp ? new Date(stamp).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : null);

/** Said wherever recalls are listed: this goes by make, model and year, so it may not be this very car. */
export function VinNote({ className = '' }) {
  return (
    <p className={`text-xs text-gray-600 dark:text-life-200 ${className}`}>
      {rich(t('This checks by make, model and year, so some recalls listed may not apply to your car. For a certain answer, enter your VIN on {site}. Life Is never sends the VIN.'), { site: <a href={NHTSA_RECALLS} target="_blank" rel="noopener noreferrer" className="underline">{t("NHTSA's own site")}</a> })}
    </p>
  );
}

/** The service in Settings, among the outside ones: what it is, what it's sent, its switch, and checking now. */
export function RecallAlertsService() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { axios.get('/api/recalls').then(({ data }) => setS(data)).catch(() => {}); }, []);
  if (!s) return null;
  const turn = async (on) => {
    setMessage('');
    try { setS((await axios.put('/api/recalls', { on })).data); } catch (err) { setMessage(errorMessage(err, t("Couldn't change that"))); }
  };
  const check = async () => {
    setBusy(true); setMessage('');
    try {
      const { data } = await axios.post('/api/recalls/check', { force: true });
      setS((was) => ({ ...was, ...data.status }));
      const bits = [plural(data.asked, 'Checked {n} car.', 'Checked {n} cars.'), data.not_listed ? t('{n} with nothing listed by NHTSA.', { n: data.not_listed }) : '', data.failed ? t("{n} couldn't be checked just now.", { n: data.failed }) : ''];
      setMessage(bits.filter(Boolean).join(' '));
    } catch (err) { setMessage(errorMessage(err, t("Couldn't check just now"))); }
    setBusy(false);
  };
  const open = s.vehicles.reduce((n, v) => n + v.open, 0);
  return (
    <ServiceRow icon="car" title={t('Recall alerts')} line={t('Checks the cars you keep for safety recalls.')} on={Boolean(s.on)} anchors={['recalls']}>
      <p className="mt-1 text-sm text-gray-600 dark:text-life-100">
        {rich(t("Looks for safety recalls on the cars you keep, from {site}, the U.S. government's traffic safety agency."), { site: <a href={s.service.site} target="_blank" rel="noreferrer" className="underline">{s.service.name === 'Recall alerts' ? 'NHTSA' : s.service.name}</a> })}
        {' '}<span className="font-medium">{t("What it's sent:")}</span> {said(s.service.sends)}
      </p>
      {!s.available ? <p className="mt-2 text-sm text-gray-500 dark:text-life-300">{t("This copy of Life Is isn't set up to reach outside, so this can't be turned on.")}</p> : (
        <div className="mt-2 space-y-2">
          <OnOffBox name="recalls-on" label={t('Turn on recall alerts')} checked={s.on} onChange={turn} />
          {s.on && (
            <div className="space-y-2 text-sm text-gray-800 dark:text-life-50">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto">{s.last_check ? t('Last checked {when}', { when: whenText(s.last_check) }) : t('Not checked yet')}{s.last_check && open > 0 ? ` · ${plural(open, '{n} open recall', '{n} open recalls')}` : ''}</span>
                <button type="button" onClick={check} disabled={busy} className={`${quietButtonClass} ${tall} disabled:opacity-50`}>{busy ? t('Checking…') : t('Check now')}</button>
              </div>
              <p>
                {s.vehicles.length === 0 ? t('No car can be checked yet.') : rich(plural(s.vehicles.length, 'It can check {n} car: {list}.', 'It can check {n} cars: {list}.'), { list: s.vehicles.map((v, i) => (
                  <span key={v.item_id}>{i > 0 && ', '}<Link to={`/things/${v.item_id}`} className="underline">{v.name}</Link> ({v.year} {v.make} {v.model})</span>
                )) })}
              </p>
              {s.needs_details.length > 0 && (
                <p>
                  {rich(t('These need a make, model and year before they can be checked: {list}.'), { list: s.needs_details.map((n, i) => (
                    <span key={n.item_id}>{i > 0 && ', '}<Link to={`/things/${n.item_id}`} className="underline">{n.name}</Link> ({t('needs {what}', { what: n.missing.map((w) => t(w)).join(', ').toLowerCase() })})</span>
                  )) })}
                </p>
              )}
              <p className="text-xs text-gray-500 dark:text-life-300">{t('Cars are checked about once a week by themselves. Cars are found by their kind having Make, Model and Year fields, such as the ready-made Vehicles kind.')}</p>
            </div>
          )}
          {!s.on && s.needs_details.length + s.vehicles.length > 0 && (
            <p className="text-xs text-gray-500 dark:text-life-300">
              {s.needs_details.length
                ? plural(s.vehicles.length, '{n} car has a make, model and year it could check; {need} would need one.', '{n} cars have a make, model and year it could check; {need} would need one.', { need: s.needs_details.length })
                : plural(s.vehicles.length, '{n} car has a make, model and year it could check.', '{n} cars have a make, model and year it could check.')}
            </p>
          )}
          <VinNote />
          {message && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{message}</p>}
        </div>
      )}
    </ServiceRow>
  );
}

/** One recall, in NHTSA's own words. */
function RecallEntry({ r, onChange, dismissed }) {
  const [busy, setBusy] = useState(false);
  const act = async () => {
    setBusy(true);
    try { await axios.post(`/api/recalls/${r.id}/${dismissed ? 'restore' : 'dismiss'}`); await onChange(); } finally { setBusy(false); }
  };
  return (
    <li data-calm={r.park_it || r.park_outside ? undefined : ''} className={`rounded-xl p-3 ring-1 ${r.park_it ? 'bg-red-50 ring-red-300 dark:bg-red-950/40 dark:ring-red-800' : r.park_outside ? 'bg-amber-50 ring-amber-300 dark:bg-amber-950/30 dark:ring-amber-800' : 'bg-life-50/60 ring-life-100 dark:bg-life-900/30 dark:ring-life-700'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {r.park_it && <span className="rounded-full bg-red-700 px-2.5 py-0.5 text-xs font-semibold text-white">{t('Do not drive')}</span>}
        {r.park_outside && <span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-xs font-semibold text-white">{t('Park outside')}</span>}
        <h3 className="mr-auto text-sm font-semibold text-gray-900 dark:text-life-50">{r.component || t('Recall')}</h3>
        <span className="text-xs text-gray-600 dark:text-life-200">{[r.reported_on && t('Reported {day}', { day: dayText(r.reported_on) }), r.campaign].filter(Boolean).join(' · ')}</span>
      </div>
      {r.summary && <p className="mt-2 whitespace-pre-line text-sm text-gray-800 dark:text-life-50">{r.summary}</p>}
      {r.consequence && <p className="mt-2 whitespace-pre-line text-sm text-gray-800 dark:text-life-50"><span className="font-medium">{t('What could happen:')} </span>{r.consequence}</p>}
      {r.remedy && <p className="mt-2 whitespace-pre-line text-sm text-gray-800 dark:text-life-50"><span className="font-medium">{t('What to do:')} </span>{r.remedy}</p>}
      <div className="mt-2 flex justify-end">
        <button type="button" onClick={act} disabled={busy} className={`${quietButtonClass} ${tall} disabled:opacity-50`}>{dismissed ? t('Bring it back') : t('Dismiss')}</button>
      </div>
    </li>
  );
}

/**
 * On a car's page: its open recalls, most serious first. With the service off, only a quiet line says it can be
 * turned on; a thing that isn't a car shows nothing at all.
 */
export function ThingRecalls({ itemId }) {
  const [tr, setTr] = useState(null);
  const [showAside, setShowAside] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (aside = showAside) => {
    try { setTr((await axios.get(`/api/recalls/items/${itemId}${aside ? '?dismissed=1' : ''}`)).data); setError(''); } catch (err) { setTr(null); setError(errorMessage(err, '')); }
  }, [itemId, showAside]);
  useEffect(() => { load(); }, [load]);
  if (!tr || !tr.is_vehicle || !tr.available) return null;
  if (!tr.on) {
    return <p className="text-xs text-gray-500 dark:text-life-300">{rich(t('Recall alerts for this car can be turned on in {settings}.'), { settings: <Link to="/settings/connections#recalls" className="underline">{t('Settings')}</Link> })}</p>;
  }
  if (!tr.vehicle) {
    return (
      <p className="text-xs text-gray-500 dark:text-life-300">
        {tr.needs?.length ? t("Recall alerts need this car's make, model and year (it's missing the {what}).", { what: tr.needs.map((w) => t(w)).join(', ').toLowerCase() }) : t("Recall alerts need this car's make, model and year.")} <Link to="/settings/connections#recalls" className="underline">{t('Recall alerts')}</Link>
      </p>
    );
  }
  const v = tr.vehicle;
  const when = whenText(v.checked_at);
  return (
    <section className={`${cardClass} space-y-3`} aria-label={t('Recalls')}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t('Recalls for this {year} {make} {model}', { year: v.year, make: v.make, model: v.model })}</h2>
        {when && <span className="text-xs text-gray-500 dark:text-life-300">{t('Checked {when}', { when })}</span>}
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {v.recalls.length > 0 ? (
        <ul className="space-y-3">{v.recalls.map((r) => <RecallEntry key={r.id} r={r} onChange={() => load()} dismissed={false} />)}</ul>
      ) : (
        <p className="text-sm text-gray-700 dark:text-life-100">
          {v.result === 'not_listed' ? rich(t('NHTSA has nothing under this make, model and year. That can mean no recalls, or that NHTSA spells the make or model differently: check on {site} to be sure.'), { site: <a href={NHTSA_RECALLS} target="_blank" rel="noopener noreferrer" className="underline">{t('its own site')}</a> }) : v.result === 'failed' ? t("The last check didn't work: {message}.", { message: v.message }) : v.result === 'ok' ? t('No open recalls were found for this make, model and year.') : t('Not checked yet. Press "Check now" in Settings, or wait for the weekly check.')}
        </p>
      )}
      {(tr.dismissed_count > 0 || showAside) && (
        <div>
          <button type="button" onClick={() => { const next = !showAside; setShowAside(next); load(next); }} className={`${quietButtonClass} ${tall}`}>
            {showAside ? t('Hide dismissed') : t('Show dismissed ({n})', { n: tr.dismissed_count })}
          </button>
          {showAside && tr.dismissed.length > 0 && (
            <ul className="mt-3 space-y-3 opacity-80" aria-label={t('Dismissed recalls')}>{tr.dismissed.map((r) => <RecallEntry key={r.id} r={r} onChange={() => load()} dismissed />)}</ul>
          )}
        </div>
      )}
      <VinNote />
    </section>
  );
}

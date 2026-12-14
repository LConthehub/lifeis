import { useEffect, useState } from 'react';
import axios from 'axios';
import Modal, { buttonClass, quietButtonClass, errorMessage } from './ui';
import { StartDialog } from './Start';
import HobbyLines from './HobbyLines';
import { t, said } from '../lang.js';

// The first group is plain check boxes, with Car after them. The others come from core as lines (HobbyLines), some of which open. Their headings come from core too (`group_titles`).
const GROUPS = ['home', 'doing', 'tech'];
const TITLES = { home: 'Around the home', doing: 'Things you make and do', tech: 'House and tech' };
const row = (on) => `flex min-h-[44px] cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${on ? 'border-life-300 bg-life-50 dark:border-life-500 dark:bg-life-700' : 'border-gray-200 dark:border-life-700'}`;

/** What Life Is looks after, as tick boxes. Saving shows the sections and kinds that fit. It makes and deletes nothing. */
export function LifeAreasPicker({ onSaved, onSkip, saveLabel }) {
  const [profile, setProfile] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    axios.get('/api/life').then(({ data }) => { setProfile(data); setChosen(data.areas || []); }).catch(() => {});
  }, []);
  const toggle = (key) => setChosen((c) => (c.includes(key) ? c.filter((k) => k !== key) : [...c, key]));
  const save = async (areas) => {
    setSaving(true);
    setMessage(null);
    try {
      const { data } = await axios.put('/api/life', { areas });
      setMessage({ ok: t('Saved.') });
      onSaved?.(data);
    } catch (err) {
      setMessage({ error: errorMessage(err, t("Couldn't save")) });
    } finally {
      setSaving(false);
    }
  };
  if (!profile) return null;
  // A server from before the lines sends only the options: each is then a plain check box.
  const lines = profile.lines ?? profile.options.map((o) => ({ ...o, area: o.key }));
  return (
    <div className="space-y-3">
      {GROUPS.filter((group) => group === 'home' || lines.some((l) => l.group === group)).map((group) => [group, said(profile.group_titles?.[group]) ?? t(TITLES[group])]).map(([group, title]) => (
        <fieldset key={group} className="space-y-2">
          <legend className="text-xs font-semibold text-life-600 first-letter:uppercase dark:text-life-300">{title}</legend>
          {group === 'home' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {profile.options.filter((o) => o.group === group || o.group === 'car').sort((a, b) => (a.group === 'car') - (b.group === 'car')).map((o) => (
                <label key={o.key} className={row(chosen.includes(o.key))}>
                  <input type="checkbox" checked={chosen.includes(o.key)} onChange={() => toggle(o.key)} className="mt-0.5 accent-life-600" />
                  <span>
                    <span className="block font-medium text-gray-800 dark:text-life-50">{said(o.label)}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300">{said(o.about)}</span>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <HobbyLines lines={lines.filter((l) => l.group === group)} chosen={chosen} setChosen={setChosen} rowClass={row} tickClass="mt-0.5 accent-life-600" showAbout name={`life-${group}`} />
          )}
        </fieldset>
      ))}
      <p className="text-xs text-gray-500 dark:text-life-300">
        {t('Your choices decide what shows first. Unchecking never deletes anything.')}
      </p>
      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50' : 'bg-red-50 text-red-700'}`}>{message.ok || message.error}</p>}
      <div className="flex justify-end gap-2">
        {onSkip && <button type="button" disabled={saving} onClick={() => save([]).then(onSkip)} className={quietButtonClass}>{t('Skip, show me everything')}</button>}
        <button type="button" disabled={saving} onClick={() => save(chosen)} className={buttonClass}>{saving ? t('Saving…') : (saveLabel ?? t('Save'))}</button>
      </div>
    </div>
  );
}

/**
 * Asked once, after the first sign-in, until the person answers or skips. A household that is just beginning gets
 * the short guided start (Start.jsx); anyone else gets the long checklist, as before. Closing the guided start
 * part way is remembered, so it is not shown again on its own: the front page offers to finish it.
 */
export function LifeFirstRun({ open, onDone }) {
  const [mode, setMode] = useState(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (!open) { setMode(null); return; }
    axios.get('/api/start').then(({ data }) => setMode(data.first_run)).catch(() => setMode('checklist'));
  }, [open]);
  if (!open || closed || !mode || mode === 'quiet') return null;
  if (mode === 'guide') return <StartDialog onDone={(data) => onDone(data)} onClose={() => { setClosed(true); onDone(); }} />;
  return (
    <Modal title={t('What does life need looking after?')} onClose={onDone}>
      <p className="mb-3 text-sm text-gray-600 dark:text-life-100">{t('Check everything that applies. Life Is sets itself up to match, and you can change it any time in Settings.')}</p>
      <LifeAreasPicker saveLabel={t('Set up Life Is')} onSaved={(data) => setTimeout(() => onDone(data), 300)} onSkip={() => onDone()} />
    </Modal>
  );
}

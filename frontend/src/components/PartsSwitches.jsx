import { useEffect, useState } from 'react';
import axios from 'axios';
import { buttonClass, errorMessage } from './ui';
import { t, said } from '../lang.js';

const row = (on) => `flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${on ? 'border-life-300 bg-life-50 dark:border-life-500 dark:bg-life-700' : 'border-gray-200 dark:border-life-700'}`;

/**
 * The parts of Life Is a household can turn off: Things and Places, Pantry, Meals, Calendar and House Manual. One
 * switch each, the same for everyone in the household. A part that is off is tucked away, never deleted. Only a person in
 * charge changes them; everyone else sees where they stand.
 */
export default function PartsSwitches({ onSaved }) {
  const [profile, setProfile] = useState(null);
  const [on, setOn] = useState([]);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    axios.get('/api/life').then(({ data }) => { setProfile(data); setOn(data.features.filter((f) => f.on).map((f) => f.key)); }).catch(() => {});
  }, []);
  if (!profile?.features) return null;
  const may = profile.can_change_features;
  const toggle = (key) => setOn((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));
  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const { data } = await axios.put('/api/features', { off: profile.features.map((f) => f.key).filter((key) => !on.includes(key)) });
      setProfile(data);
      setMessage({ ok: t('Saved.') });
      onSaved?.(data);
    } catch (err) {
      setMessage({ error: errorMessage(err, t("Couldn't save. Try again.")) });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-3" data-parts>
      <div role="group" aria-label={t('Parts of Life Is')} className="grid gap-2">
        {profile.features.map((f) => (
          <label key={f.key} className={row(on.includes(f.key))}>
            <input type="checkbox" checked={on.includes(f.key)} disabled={!may} onChange={() => toggle(f.key)} className="mt-0.5 h-5 w-5 shrink-0 accent-life-600" data-part={f.key} />
            <span><span className="block font-medium text-gray-800 dark:text-life-50">{said(f.label)}</span><span className="block text-xs text-gray-600 dark:text-life-200">{said(f.about)}</span></span>
          </label>
        ))}
      </div>
      <p className="text-xs text-gray-600 dark:text-life-200">{may ? t('Everyone in the household sees the same parts.') : t('Only a person in charge can change these.')}</p>
      {message && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-life-50 text-life-800 dark:bg-life-700 dark:text-life-50' : 'bg-red-50 text-red-700'}`}>{message.ok || message.error}</p>}
      {may && <div className="flex justify-end"><button type="button" disabled={saving} onClick={save} className={`${buttonClass} min-h-[44px]`}>{saving ? t('Saving…') : t('Save')}</button></div>}
    </div>
  );
}

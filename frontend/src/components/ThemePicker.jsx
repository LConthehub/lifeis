import { useEffect, useState } from 'react';
import { THEME_LIST } from '../themeList';
import { UnlockLink, useAccess } from './PaidGate';
import { LOOK_CHANGED } from '../device/watchCook.js';
import { t } from '../lang.js';

// Where the theme is kept: localStorage once it is yours, sessionStorage while you only try it (public/theme.js reads both).
const KEEP = 'lifeis.look';
const TRY = 'lifeis.look.try';
const read = (key) => { try { return (key === TRY ? window.sessionStorage : window.localStorage).getItem(key); } catch { return null; } };
const write = (key, value) => {
  try {
    const store = key === TRY ? window.sessionStorage : window.localStorage;
    if (value) store.setItem(key, value); else store.removeItem(key);
  } catch { /* storage is blocked: the choice lasts until this page closes */ }
};
const applyNow = () => { if (window.lifeisApplyTheme) window.lifeisApplyTheme(); window.dispatchEvent(new Event(LOOK_CHANGED)); };

const CLASSIC = { id: '', name: 'Classic', free: true, display: '"Fraunces Variable"', sans: '"Nunito Variable"',
  light: { page: '#f1e5c8', box: '#fbf3e0', bar: '#5f361b', barText: '#ffffff', title: '#c2470f', text: '#33291f' },
  dark: { page: '#2a190d', box: '#4a301b', bar: '#5f361b', barText: '#ffffff', title: '#f9d27a', text: '#fbf4e4' } };
const ALL = [CLASSIC, ...THEME_LIST];

/**
 * Settings > Look > Theme: the classic look, Plain and quiet (free) and the themes that come with the unlock. In the
 * app keeping things on the phone, anyone may try a theme: it stays until Life Is is closed, and keeping it needs the
 * unlock. A hosted Life Is has no limit, so every theme simply stays.
 */
export default function ThemePicker() {
  const access = useAccess();
  const limited = Boolean(access) && access.state !== 'unlocked';
  const [kept, setKept] = useState(() => read(KEEP) ?? '');
  const [trying, setTrying] = useState(() => read(TRY) ?? '');
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const current = trying || kept;
  const known = (id) => ALL.some((x) => x.id === id);

  // A kept paid theme from before the unlock ended (or an unknown name) goes back to a try.
  useEffect(() => {
    if (!limited) return;
    const k = ALL.find((x) => x.id === kept);
    if (kept && (!k || !k.free)) { write(KEEP, ''); setKept(''); if (k && !trying) { write(TRY, kept); setTrying(kept); } applyNow(); }
  }, [limited]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follows light and dark, so the samples show the one in use.
  useEffect(() => {
    const watch = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
  }, []);

  const pick = (id) => {
    if (!known(id)) return;
    const theme = ALL.find((x) => x.id === id);
    if (theme.free || !limited) { write(KEEP, id); write(TRY, ''); setKept(id); setTrying(''); }
    else { write(TRY, id); setTrying(id); }
    applyNow();
  };
  const tryingOne = limited && trying && ALL.find((x) => x.id === trying);

  return (
    <fieldset className="mt-4" data-theme-choices>
      <legend className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Theme')}</legend>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {ALL.filter((x) => !x.hidden || current === x.id).map((x) => { // a theme held back shows only where it is already in use
          const c = dark ? x.dark : x.light;
          const on = current === x.id;
          return (
            <label key={x.id || 'classic'} data-theme-choice={x.id || 'classic'}
              className={`flex min-h-[44px] cursor-pointer flex-col gap-1 rounded-2xl border p-2 text-sm ${on ? 'border-life-600 bg-life-50 ring-2 ring-life-600/30 dark:border-life-300 dark:bg-life-700 dark:ring-life-300/30' : 'border-life-200 hover:bg-life-50 dark:border-life-700 dark:hover:bg-life-700'}`}>
              <span className="flex items-center gap-2 font-semibold text-life-800 dark:text-life-50">
                <input type="radio" name="theme" value={x.id} checked={on} onChange={() => pick(x.id)} aria-label={t(x.name)} className="accent-life-600" />
                <span className="min-w-0 break-words">{t(x.name)}</span>
              </span>
              {/* A tiny flat sample in the theme's own colors and fonts: its bar, a heading and a box. */}
              <span aria-hidden="true" className="block overflow-hidden rounded-lg ring-1 ring-black/10" style={{ background: c.page }}>
                <span className="block px-2 py-1 text-[11px] font-bold" style={{ background: c.bar, color: c.barText, fontFamily: x.display }}>{t('Life is')}</span>
                <span className="block px-2 pt-1 text-2xl font-extrabold leading-none" style={{ color: c.title, fontFamily: x.display }}>Aa</span>
                <span className="mx-2 mb-2 mt-1 block h-3 rounded" style={{ background: c.box }} />
              </span>
              <span className="text-xs text-gray-600 dark:text-life-200">{x.free ? t('Free') : t('With the unlock')}</span>
            </label>
          );
        })}
      </div>
      {tryingOne && (
        <p className="mt-2 text-sm text-gray-700 dark:text-life-100" role="status" data-theme-trying>
          {t('Trying {name}. It stays until you close Life Is. Unlock to keep it.', { name: t(tryingOne.name) })} <UnlockLink />
        </p>
      )}
    </fieldset>
  );
}

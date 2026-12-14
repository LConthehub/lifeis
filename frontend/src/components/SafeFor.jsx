import { inputClass } from './ui';
import { t } from '../lang.js';

// "Safe for": whether a thing can go in the oven, the microwave and so on. Three answers only: Yes, No or Not sure. An answer is
// always said in words, and a Yes always comes with its limits and note, so it can't be read without them. Life Is keeps what
// was typed. It never checks anything.

export const USES = ['oven', 'microwave', 'stovetop', 'dishwasher', 'freezer', 'broiler'];
export const STOVES = ['gas', 'electric', 'induction'];
const WORD = { yes: t('Yes'), no: t('No'), unsure: t('Not sure') };
// The words for each use and stove, shown as they are saved in English.
const USE_WORD = { oven: t('Oven'), microwave: t('Microwave'), stovetop: t('Stovetop'), dishwasher: t('Dishwasher'), freezer: t('Freezer'), broiler: t('Broiler') };
const USE_THE = { oven: t('the oven'), microwave: t('the microwave'), stovetop: t('the stovetop'), dishwasher: t('the dishwasher'), freezer: t('the freezer'), broiler: t('the broiler') };
const STOVE_WORD = { gas: t('gas'), electric: t('electric'), induction: t('induction') };
const STOVE_CAP = { gas: t('Gas'), electric: t('Electric'), induction: t('Induction') };
const cap = (text) => USE_WORD[text] ?? text;

/** "Safe for" as asked in a search: "microwave safe", "Oven-safe", "not dishwasher safe" (the same reading core has). */
export function readSafeQuestion(text) {
  const m = /^(not\s+|non[-\s]?)?(oven|microwave|stovetop|dishwasher|freezer|broiler)[-\s]+safe$/i.exec(String(text).trim().replace(/\s+/g, ' '));
  return m ? { use: m[2].toLowerCase(), answer: m[1] ? 'no' : 'yes' } : null;
}

/** What goes with an answer, as short pieces: "Up to 450°F", "On gas, induction", and the note. */
export function limitsOf(a) {
  return [a.max_temp_f != null && t('Up to {n}°F', { n: a.max_temp_f }), a.stoves?.length > 0 && t('On {stoves}', { stoves: a.stoves.map((s) => STOVE_WORD[s] ?? s).join(', ') }), a.note].filter(Boolean);
}

/** One answer in words, with its limits right beside it. */
export function AnswerText({ a }) {
  const pill = a.answer === 'yes' ? 'bg-avocado-100 text-avocado-800' : a.answer === 'no' ? 'bg-honey-100 text-gray-900' : 'text-gray-700 dark:text-life-100';
  const limits = limitsOf(a);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className={`rounded-full ${a.answer === 'unsure' ? '' : 'px-2 py-0.5'} text-sm font-semibold ${pill}`}>{WORD[a.answer]}</span>
      {limits.length > 0 && <span className="text-sm text-gray-700 dark:text-life-100">{limits.join(' · ')}</span>}
    </span>
  );
}

/** The "Safe for" section of a thing's page: all six uses, each answered. Near the top, above the other details. */
export function SafeForSection({ answers }) {
  return (
    <section aria-label={t('Safe for')} data-safe-for className="space-y-1">
      <h2 className="text-base font-semibold text-life-800 dark:text-life-50">{t('Safe for')}</h2>
      <dl className="divide-y divide-life-100 dark:divide-life-700">
        {answers.map((a) => (
          <div key={a.use} className="flex min-h-[44px] items-start gap-3 py-2" data-use={a.use} data-answer={a.answer}>
            <dt className="w-24 flex-none text-sm text-gray-800 dark:text-life-50">{cap(a.use)}</dt>
            <dd className="min-w-0 flex-1 break-words"><AnswerText a={a} /></dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Not sure? Check the label or manual.')}</p>
    </section>
  );
}

// ==================== in the form ====================

/** The form's answers, from the answers a thing came with (or all Not sure). Nothing is sent until one is changed. */
export function startSafe(item) {
  const have = new Map((item?.safe_for ?? []).map((a) => [a.use, a]));
  return Object.fromEntries(USES.map((use) => {
    const a = have.get(use);
    return [use, { answer: a?.answer ?? 'unsure', temp: a?.max_temp_f != null ? String(a.max_temp_f) : '', stoves: a?.stoves ?? [], note: a?.note ?? '' }];
  }));
}

/** The answers to send: only the uses that were changed, each with everything that goes with it. */
export function safeToSend(safe, changed) {
  return USES.filter((use) => changed.includes(use)).map((use) => {
    const s = safe[use];
    const heat = use === 'oven' || use === 'broiler';
    const yes = s.answer === 'yes';
    return {
      use, answer: s.answer,
      max_temp_f: yes && heat && String(s.temp).trim() !== '' ? Number(s.temp) : null,
      stoves: yes && use === 'stovetop' ? s.stoves : [],
      note: s.answer !== 'unsure' && s.note.trim() ? s.note.trim() : null,
    };
  });
}

/**
 * The first changed use whose temperature isn't a plain number ("450F"), or null. Nothing may be saved then: without this, the
 * limit would be lost and a Yes would show with none. The box takes any words, because a number box hands back an empty one for "450F".
 */
export function unreadableTemp(safe, changed) {
  return changed.find((use) => (use === 'oven' || use === 'broiler') && safe[use].answer === 'yes' && safe[use].temp.trim() !== '' && !/^\d+$/.test(safe[use].temp.trim())) ?? null;
}

/** Which use a message from the server is about, when it names one. */
export function useInMessage(message, safe, changed) {
  const text = String(message || '').toLowerCase();
  const named = USES.filter((u) => text.includes(u));
  if (named.length === 1) return named[0];
  if (named.length === 0 && /temperature/.test(text)) {
    const hot = changed.filter((u) => (u === 'oven' || u === 'broiler') && safe[u].answer === 'yes' && String(safe[u].temp).trim() !== '');
    if (hot.length === 1) return hot[0];
  }
  if (/stove/.test(text)) return 'stovetop';
  return null;
}

/** The form for "Safe for": for each use, Not sure, Yes or No, and what goes with a Yes or No. */
export function SafeForFields({ safe, setUse, errorFor, generalError }) {
  const radio = (use, value, text) => (
    <label key={value} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${safe[use].answer === value ? 'border-life-300 bg-life-50 dark:border-life-500 dark:bg-life-700' : 'border-gray-200 dark:border-life-700'}`}>
      <input type="radio" name={`safe-${use}`} value={value} checked={safe[use].answer === value} onChange={() => setUse(use, { answer: value })} className="h-5 w-5 accent-life-600" /> {text}
    </label>
  );
  return (
    <fieldset className="space-y-3 border-t border-life-100 pt-3 dark:border-life-700" data-safe-form>
      <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Safe for')}</legend>
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Not sure? Leave it at Not sure. Check the label or manual.')}</p>
      {generalError && <p className="text-sm text-red-600" role="alert">{generalError}</p>}
      {USES.map((use) => {
        const s = safe[use];
        const heat = use === 'oven' || use === 'broiler';
        const err = errorFor(use);
        return (
          <fieldset key={use} className="space-y-2" data-use={use}>
            <legend className="mb-1 text-sm font-medium text-gray-800 dark:text-life-50">{cap(use)}</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('{use}: safe for it?', { use: cap(use) })}>
              {radio(use, 'unsure', t('Not sure'))}{radio(use, 'yes', t('Yes'))}{radio(use, 'no', t('No'))}
            </div>
            {s.answer === 'yes' && heat && (
              <label className="block space-y-1">
                <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Highest temperature for {use} (°F)', { use: USE_THE[use] })}</span>
                <input type="text" inputMode="numeric" autoComplete="off" value={s.temp} onChange={(e) => setUse(use, { temp: e.target.value })} className={`${inputClass} min-h-[44px]`} />
              </label>
            )}
            {s.answer === 'yes' && use === 'stovetop' && (
              <div role="group" aria-label={t('Which stoves')} className="flex flex-wrap gap-2">
                {STOVES.map((st) => (
                  <label key={st} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 text-sm dark:border-life-700">
                    <input type="checkbox" checked={s.stoves.includes(st)} onChange={() => setUse(use, { stoves: s.stoves.includes(st) ? s.stoves.filter((x) => x !== st) : [...s.stoves, st] })} className="h-5 w-5 accent-life-600" /> {STOVE_CAP[st]}
                  </label>
                ))}
              </div>
            )}
            {s.answer !== 'unsure' && (
              <label className="block space-y-1">
                <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Note about {use} (optional)', { use: USE_THE[use] })}</span>
                <input value={s.note} maxLength={200} onChange={(e) => setUse(use, { note: e.target.value })} placeholder={t('For example, not with the lid')} className={`${inputClass} min-h-[44px]`} />
              </label>
            )}
            {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
          </fieldset>
        );
      })}
    </fieldset>
  );
}

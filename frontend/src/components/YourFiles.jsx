import { useEffect, useState } from 'react';
import axios from 'axios';
import { Field, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { zipEntries } from './unpackRecipes';
import { dateLocale, language, plural, t } from '../lang.js';

// What the server (and the phone's own routes) are sent at once, with room to spare: a few pictures at a time.
const SENT_AT_ONCE = 4 * 1024 * 1024;
const MOST_TEXT = 5.5 * 1024 * 1024;
// One picture is sent whole, as text 4/3 as long, in a request the server reads up to 8 MB of.
const MOST_ONE = 5.5 * 1024 * 1024;
const touch = 'min-h-[44px]';

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const now = new Date(); return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; };
const megabytes = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);


function base64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/** A refusal that came back as bytes (the zip route answers in bytes) read as the words it holds. */
function whyNot(err, fallback) {
  const data = err?.response?.data;
  if (data && typeof data === 'object' && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) return errorMessage(err, fallback);
  try {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    const said = JSON.parse(new TextDecoder().decode(bytes))?.detail;
    if (typeof said === 'string') return said;
  } catch { /* not words */ }
  return fallback;
}

const nameFromHeader = (headers) => /filename="([^"]+)"/.exec(headers?.['content-disposition'] ?? headers?.['Content-Disposition'] ?? '')?.[1];

/** Tells every part of the page that a copy was just made, so each shows the new day. */
export const COPIED = 'lifeis-copied';
/** After a copy was handed over: Life Is notes the day (a note it keeps for itself, to say how long ago), then the page is told. */
export async function noteCopyMade() {
  try { await axios.post('/api/your-data/copied'); } catch { /* the copy was made; the note is only a reminder */ }
  window.dispatchEvent(new Event(COPIED));
}

function useDownloadEverything() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');

  const download = async () => {
    setBusy(true); setError(''); setSaid('');
    try {
      const { data, headers } = await axios.get('/api/export/everything.zip', { params: { lang: language }, responseType: 'arraybuffer' });
      const bytes = new Uint8Array(data);
      const name = nameFromHeader(headers) ?? `lifeis-everything-${today()}.zip`;
      const { handOver } = await import('../device/handOver.js');
      if (await handOver(bytes, name)) {
        setSaid(t('Made {name} ({size}). It was made here and sent nowhere. Open README.txt inside it first.', { name, size: megabytes(bytes.length) }));
        await noteCopyMade();
      }
    } catch (err) { setError(whyNot(err, t("Couldn't make the download"))); }
    setBusy(false);
  };
  return { busy, said, error, download };
}

const DAY_WORDS = (days) => (days === 0 ? t('today') : days === 1 ? t('yesterday') : plural(days, '{n} day ago', '{n} days ago'));
const dayText = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  const when = new Date(y, m - 1, d);
  return when.toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};

/**
 * When a copy was last made, and, when it has been a while, a gentle line with the two ways to make one.
 * Never a popup: it sits in Your data and nowhere else.
 */
export function CopyNotice({ hasBackup }) {
  const [state, setState] = useState(null);
  const [turning, setTurning] = useState(false);
  const { busy, said, error, download } = useDownloadEverything();
  useEffect(() => {
    const load = () => axios.get('/api/your-data/copy').then(({ data }) => setState(data)).catch(() => {});
    load();
    window.addEventListener(COPIED, load);
    return () => window.removeEventListener(COPIED, load);
  }, []);
  if (!state) return null;
  const turn = async (on) => {
    setTurning(true);
    try { await axios.put('/api/reminders', { covers: { copy: on } }); setState({ ...state, remind: on }); } catch { /* it stays as it was */ }
    setTurning(false);
  };
  const backup = () => window.dispatchEvent(new Event('lifeis-make-backup'));

  return (
    <section className={cardClass} data-copy-notice>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Your copy')}</h2>
      <p className="text-sm text-gray-800 dark:text-life-50" data-last-copy>
        {state.last ? (state.days === 0 ? t('Last copy made: today') : t('Last copy made: {day} ({ago})', { day: dayText(state.last), ago: DAY_WORDS(state.days) })) : t('No copy made yet')}
      </p>
      {state.stale && (
        <div className="mt-2 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700" data-copy-stale>
          <p>{t("It's been a while. A copy kept somewhere else is the only way back if this phone is lost.")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={download} disabled={busy} className={`${buttonClass} ${touch}`}>{busy ? t('Making the zip…') : t('Export everything')}</button>
            {hasBackup && <button type="button" onClick={backup} className={`${quietButtonClass} ${touch}`}>{t('Make a backup')}</button>}
          </div>
        </div>
      )}
      {said && <p className="mt-2 break-words rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50" role="status">{said}</p>}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      <label className={`mt-2 flex ${touch} items-center gap-3 text-sm text-gray-700 dark:text-life-100`}>
        <input type="checkbox" checked={state.remind} disabled={turning} onChange={(e) => turn(e.target.checked)} className="h-5 w-5 flex-none accent-life-600" />
        <span>{t('Say so in the morning digest when it has been over a month (at most once a week)')}</span>
      </label>
    </section>
  );
}

/** Every record, picture and paper in open files: one zip, made here and handed to the person's own device. */
export function DownloadEverything() {
  const { busy, said, error, download } = useDownloadEverything();

  return (
    <section className={cardClass}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Export everything')}</h2>
      <p className="text-sm text-gray-600 dark:text-life-100">{t('One zip of open files you can read anywhere: a spreadsheet for each kind of record (recipes, things, upkeep, pets, spending and the rest), your pictures and papers in folders, and your recipes in the format other recipe apps read. It holds only your own, never a password or a key, and goes nowhere but to your own device.')}</p>
      {said && <p className="mt-2 break-words rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50" role="status">{said}</p>}
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      <div className="mt-3"><button type="button" onClick={download} disabled={busy} className={`${buttonClass} ${touch}`}>{busy ? t('Making the zip…') : t('Export')}</button></div>
    </section>
  );
}

/** Reads a chosen zip: the spreadsheets as text, and a way to fetch any file in it. Nothing leaves the device by opening it. */
async function openDownload(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let entries;
  try { entries = zipEntries(bytes).filter((e) => !e.name.endsWith('/') && !e.name.startsWith('__MACOSX/')); } catch { throw new Error(t("That isn't a zip file. Choose the zip you got from “Export everything”.")); }
  const files = {};
  let size = 0;
  const found = new Map();
  for (const entry of entries) {
    found.set(entry.name, entry);
    // Without the folder a zip may have been opened into, so a picture is found by the name the spreadsheet gives it.
    const shorter = entry.name.replace(/^[^/]*\//, '');
    if (!found.has(shorter)) found.set(shorter, entry);
    if (/\.(csv)$/i.test(entry.name) || /(^|\/)readme\.txt$/i.test(entry.name)) {
      const text = new TextDecoder('utf-8').decode(await entry.read()).replace(/^﻿/, '');
      size += text.length;
      files[entry.name] = text;
    }
  }
  if (Object.keys(files).length === 0) throw new Error(t("That zip doesn't hold a download from Life Is. Choose the zip you got from “Export everything”."));
  if (size > MOST_TEXT) throw new Error(t("That download's spreadsheets are too large to import at once. Import a smaller one."));
  return { files, find: (name) => found.get(name) ?? found.get(name.replace(/^[^/]*\//, '')) };
}

/** Sends the pictures and papers that belong to what came in, a few at a time. Returns how many were kept and how many were not. */
async function sendPictures(pending, find, onProgress) {
  let kept = 0;
  let left = 0;
  let batch = [];
  let weight = 0;
  const flush = async () => {
    if (!batch.length) return;
    const { data } = await axios.post('/api/export/pictures', { pictures: batch });
    kept += data.kept; left += data.left;
    batch = []; weight = 0;
    onProgress(kept + left);
  };
  for (const one of pending) {
    const entry = find(one.file);
    if (!entry) { left += 1; continue; }
    const bytes = await entry.read();
    // One picture too large to send in a single request is left out and counted, never cut short.
    if (bytes.length > MOST_ONE) { left += 1; continue; }
    if (weight + bytes.length > SENT_AT_ONCE) await flush();
    batch.push({ as: one.as, id: one.id, kind: one.kind, name: one.name, spot: one.spot, data: base64(bytes) });
    weight += bytes.length;
    if (batch.length >= 30) await flush();
  }
  await flush();
  return { kept, left };
}

const counts = (k) => [
  k.fresh > 0 && t('{n} new', { n: k.fresh }),
  k.already > 0 && t('{n} already here', { n: k.already }),
].filter(Boolean).join(', ') || t('nothing new');

/** Brings the records in a download into this Life Is, kind by kind. Never overwrites, never deletes. */
export function BringInFromDownload() {
  const [opened, setOpened] = useState(null);
  const [looked, setLooked] = useState(null);
  const [picked, setPicked] = useState({});
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setReport(null); setLooked(null); setOpened(null); setBusy(true);
    try {
      const open = await openDownload(file);
      const { data } = await axios.post('/api/export/look', { files: open.files });
      setOpened({ ...open, name: file.name });
      setLooked(data);
      // What would add something is ticked to begin with.
      setPicked(Object.fromEntries(data.kinds.filter((k) => k.importable && k.fresh > 0).map((k) => [k.key, true])));
    } catch (err) { setError(err?.response ? whyNot(err, t("Couldn't read that file")) : err.message || t("Couldn't read that file")); }
    setBusy(false);
  };

  const chosen = looked ? looked.kinds.filter((k) => k.importable && picked[k.key]).map((k) => k.key) : [];
  const bring = async () => {
    setBusy(true); setError(''); setProgress('');
    try {
      const { data } = await axios.post('/api/export/bring-in', { files: opened.files, kinds: chosen });
      let pictures = null;
      if (data.pending.length) {
        setProgress(plural(data.pending.length, 'Importing {n} picture or paper…', 'Importing {n} picture or papers…'));
        pictures = await sendPictures(data.pending, opened.find, (n) => setProgress(t('Importing pictures and papers: {n} of {total}…', { n, total: data.pending.length })));
      }
      setReport({ kinds: data.kinds, pictures, wanted: data.pending.length });
      setLooked(null); setOpened(null);
    } catch (err) { setError(err?.response ? whyNot(err, t("Couldn't import that")) : err.message || t("Couldn't import that")); }
    setProgress('');
    setBusy(false);
  };
  const again = () => { setReport(null); setLooked(null); setOpened(null); setError(''); };

  return (
    <section className={cardClass}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Import from a download')}</h2>
      <p className="text-sm text-gray-600 dark:text-life-100">{t('Choose a zip made by “Export everything” (from this Life Is or another) and pick which kinds to import. Nothing you have is ever overwritten or deleted: a record that matches one you already have is left as it is, and only what is new is added. Importing the same file twice adds nothing the second time.')}</p>
      {error && <p className="mt-2 break-words text-sm text-red-600" role="alert">{error}</p>}

      {!looked && !report && (
        <div className="mt-3">
          <Field label={t('A download from Life Is (a .zip file)')}>
            <input type="file" accept=".zip,application/zip" onChange={choose} disabled={busy} className={`block w-full ${touch} text-sm file:mr-3 file:min-h-[44px] file:rounded-lg file:border file:border-life-200 file:bg-card file:px-3 file:text-sm file:text-life-700`} />
          </Field>
          {busy && <p className="mt-2 text-sm text-gray-600 dark:text-life-100" role="status">{t('Reading it…')}</p>}
        </div>
      )}

      {looked && (
        <div className="mt-3 space-y-3">
          <p className="break-words text-sm text-gray-700 dark:text-life-100">{looked.made_on ? t('{name}, made on {date}. It holds:', { name: opened.name, date: looked.made_on }) : t('{name}. It holds:', { name: opened.name })}</p>
          <ul className="space-y-1" aria-label={t('What the download holds')}>
            {looked.kinds.filter((k) => k.importable && k.found > 0).map((k) => (
              <li key={k.key}>
                <label className={`flex ${touch} items-start gap-3 rounded-lg px-1 py-2 hover:bg-life-50 dark:hover:bg-life-700`}>
                  <input type="checkbox" checked={Boolean(picked[k.key])} onChange={(e) => setPicked({ ...picked, [k.key]: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none" />
                  <span className="min-w-0 text-sm">
                    <span className="block break-words font-medium text-gray-800 dark:text-life-50">{k.label}</span>
                    <span className="block break-words text-gray-600 dark:text-life-100">{[t('{records}: {counts}', { records: plural(k.found, '{n} record', '{n} records'), counts: counts(k) }), k.unlinked > 0 && plural(k.unlinked, "{n} comes without a link that can't be rebuilt", "{n} come without a link that can't be rebuilt"), k.pictures > 0 && plural(k.pictures, '{n} picture or paper', '{n} picture or papers')].filter(Boolean).join('; ')}</span>
                    {k.note && <span className="block break-words text-gray-500 dark:text-life-200">{k.note}</span>}
                    {k.skipped.length > 0 && <span className="block break-words text-honey-700">{t("Can't be read: {list}", { list: k.skipped.join(' ') })}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {looked.kinds.every((k) => !k.importable || k.found === 0) && <p className="text-sm text-gray-600 dark:text-life-100">{t('There is nothing in this download that can be imported.')}</p>}
          {looked.kinds.some((k) => !k.importable && k.found > 0) && (
            <p className="break-words text-sm text-gray-500 dark:text-life-200">{t('Also in the download, for you to read and keep, but not yet able to be imported: {list}.', { list: looked.kinds.filter((k) => !k.importable && k.found > 0).map((k) => `${k.label} (${k.found})`).join('; ') })}</p>
          )}
          <p className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-800 dark:text-life-50">{t('The counts are what choosing everything would do. Anything already here is left exactly as it is.')}</p>
          {progress && <p className="text-sm text-gray-600 dark:text-life-100" role="status">{progress}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={again} disabled={busy} className={`${quietButtonClass} ${touch}`}>{t('Cancel')}</button>
            <button type="button" onClick={bring} disabled={busy || chosen.length === 0} className={`${buttonClass} ${touch}`}>{busy ? t('Importing…') : chosen.length ? plural(chosen.length, 'Import {n} kind', 'Import {n} kinds') : t('Choose what to import')}</button>
          </div>
        </div>
      )}

      {report && (
        <div className="mt-3 space-y-2" role="status" aria-label={t('What was imported')}>
          <ul className="space-y-2">
            {report.kinds.map((k) => (
              <li key={k.key} className="break-words text-sm" data-kind={k.key}>
                <span className="font-medium text-gray-800 dark:text-life-50">{k.label}: </span>
                {k.ok
                  ? <span className="text-gray-700 dark:text-life-100">{t('{fresh} added, {already} already here', { fresh: k.fresh, already: k.already })}{k.unlinked > 0 ? `, ${plural(k.unlinked, '{n} came without a link that could not be rebuilt', '{n} came without a link that could not be rebuilt')}` : ''}{k.skipped.length ? `. ${t('Not read: {list}', { list: k.skipped.join(' ') })}` : ''}{k.note ? `. ${k.note}` : ''}</span>
                  : <span className="text-red-600">{t('was not imported.')} {k.problem}</span>}
              </li>
            ))}
          </ul>
          {report.pictures && <p className="text-sm text-gray-700 dark:text-life-100">{report.pictures.left ? t('Pictures and papers: {kept} kept, {left} not kept (too large, not a picture, or the record already had one).', { kept: report.pictures.kept, left: report.pictures.left }) : t('Pictures and papers: {kept} kept.', { kept: report.pictures.kept })}</p>}
          {report.kinds.every((k) => k.ok && k.fresh === 0) && <p className="text-sm text-gray-700 dark:text-life-100">{t('Nothing new: everything in it was already here.')}</p>}
          <button type="button" onClick={again} className={`${quietButtonClass} ${touch}`}>{t('Import another file')}</button>
        </div>
      )}
    </section>
  );
}

/** The two together, with what separates them from the backup in a sentence. */
export default function YourFiles({ hasBackup }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-life-100">{hasBackup ? `${t('A backup restores a whole Life Is exactly as it was, and only Life Is can read it.')} ` : ''}{t('A download is open files you can read anywhere, with every picture and paper, and you import it back part by part.')}</p>
      <DownloadEverything />
      <BringInFromDownload />
    </div>
  );
}

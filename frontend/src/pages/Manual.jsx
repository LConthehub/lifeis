import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import axios from 'axios';
import SubChips, { MANUAL_CHIPS } from '../components/SubChips';
import PlacePicker from '../components/PlacePicker';
import CopyButton from '../components/Copy';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, MoreTools } from '../components/ui';
import { onDevice, serverOrigin } from '../where';
import { PrintMenu, printSoon } from '../print/PrintFrame';
import ManualSheets from '../print/ManualSheets';
import { manualParts, wifiCode } from '../print/manualParts';
import { contactPicker } from '../device/phoneContacts';
import { searchNow } from '../browserDemo.js';

const ICONS = { emergency: 'emergency', contacts: 'contacts', house: 'home', routines: 'date' };
const telHref = (phone) => `tel:${phone.replace(/[^0-9+]/g, '')}`;

/**
 * The house manual: what someone else needs to know to look after the home. Written here, printed, or shared
 * by a link that needs no sign-in and stops working on a day you pick.
 */
export default function ManualPage() {
  const [manual, setManual] = useState(null);
  const [places, setPlaces] = useState([]);
  const [maps, setMaps] = useState([]);              // rooms that have a map (only an adult can look)
  const [editing, setEditing] = useState(null);       // an entry, or { section, title } for a new one
  // The sheets for paper: which way to print (the full manual unless another was chosen; ?sheet=zine opens it that way), the
  // links this person can see, the pets' routines, and the Wi-Fi code, drawn here in the browser.
  const [way, setWay] = useState(() => { const w = new URLSearchParams(searchNow()).get('sheet'); return ['full', 'fridge', 'zine'].includes(w) ? w : null; });
  const [services, setServices] = useState([]);
  const [routines, setRoutines] = useState([]);
  const [wifiPicture, setWifiPicture] = useState(null);
  const [includePrivate, setIncludePrivate] = useState(false);
  useEffect(() => {
    axios.get('/api/manual').then(({ data }) => setManual(data)).catch(() => setManual(false));
    axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {});
    axios.get('/api/things/maps').then(({ data }) => setMaps(data)).catch(() => {});
    axios.get('/api/home-services').then(({ data }) => setServices(data.services ?? [])).catch(() => {});
    axios.get('/api/routines').then(({ data }) => setRoutines(data)).catch(() => {});
  }, []);
  const wifi = useMemo(() => (manual ? manualParts(manual, { includePrivate }).wifi : null), [manual, includePrivate]);
  useEffect(() => {
    let live = true;
    if (!wifi) { setWifiPicture(null); return undefined; }
    // Drawn here, on this device: the network and password go to no code-making website.
    import('../qr.js').then(({ qrPicture }) => qrPicture(wifiCode(wifi), 480)).then((url) => { if (live) setWifiPicture(url); }).catch(() => {});
    return () => { live = false; };
  }, [wifi]);
  if (manual === null) return null;
  if (manual === false) return <p className="text-sm text-gray-600 dark:text-life-200">The manual couldn't be opened just now.</p>;
  const written = manual.sections.reduce((n, s) => n + s.entries.length, 0);

  return (
    <div className="space-y-4">
      <SubChips items={MANUAL_CHIPS} label="House manual and Home lab" />
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">House Manual</h1>
        <MoreTools startOpen={!onDevice() && manual.share.on}>
      <PrintMenu
        inline
        disabled={!written && !manual.pets.length}
        ways={[['full', 'Full manual'], ['fridge', 'Fridge sheet'], ['zine', 'Pocket zine']]}
        onPrint={(id) => printSoon(setWay, id)}
      >
        <p className="text-sm text-gray-600 dark:text-life-100">
          <b>Full manual</b>: letter pages, emergencies and who to call first. <b>Fridge sheet</b>: one page with emergency numbers, the Wi-Fi code and feeding the pets.
          <b> Pocket zine</b>: one sheet, printed on one side, folded into eighths and cut once. Everything is made here and goes nowhere.
        </p>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={includePrivate} onChange={(e) => setIncludePrivate(e.target.checked)} className="h-5 w-5 accent-life-600" /> Put private entries on the paper too
        </label>
      </PrintMenu>
          {!onDevice() && <div className="w-full"><Sharing manual={manual} onChanged={setManual} /></div>}
        </MoreTools>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100 print:hidden">
        What someone else needs to know to look after your home: a sitter, a guest, family, or you on the day something goes wrong.
        Tap an idea to start, and write it the way you'd say it.
      </p>

      <ManualSheets way={way ?? 'full'} manual={manual} services={services} routines={routines} wifiPicture={wifiPicture} includePrivate={includePrivate} />

      <div className="space-y-4 print:hidden">
        {manual.sections.map((s) => (
          <section key={s.id} className={`${cardClass} break-inside-avoid-page print:bg-white print:p-0 print:shadow-none print:ring-0`} aria-label={s.title}>
            <div className="mb-1 flex items-baseline gap-2">
              <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50 print:text-black"><Icon of={ICONS[s.id]} /> {s.title}</h2>
              <button type="button" onClick={() => setEditing({ section: s.id, title: '' })} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200 print:hidden">+ Add</button>
            </div>
            {s.entries.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300 print:hidden">{s.hint}</p>}
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {s.entries.map((e) => (
                <li key={e.id} className="break-inside-avoid py-2">
                  <div className="flex items-baseline gap-2">
                    <h3 className="flex-1 text-sm font-medium text-gray-800 dark:text-life-50 print:text-black">{e.title}
                      {e.private && <span className="ml-2 rounded bg-gray-100 px-1.5 text-[11px] font-normal text-gray-600 print:hidden">private: not on the shared link</span>}</h3>
                    <button type="button" onClick={() => setEditing(e)} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200 print:hidden">Change</button>
                  </div>
                  {e.place && <p className="text-xs text-life-700 dark:text-life-200 print:text-black"><Icon of="place" /> {e.place_id ? <Link to={`/things/places/${e.place_id}`} className="hover:underline print:no-underline">{e.place}</Link> : e.place}</p>}
                  {e.phone && <p className="text-sm"><a href={telHref(e.phone)} className="font-semibold text-life-700 underline dark:text-life-100 print:text-black print:no-underline">{e.phone}</a></p>}
                  {e.body && <p className="whitespace-pre-line text-sm text-gray-700 dark:text-life-100 print:text-black">{e.body}</p>}
                </li>
              ))}
            </ul>
            {s.ideas.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5 print:hidden" role="group" aria-label={`Ideas for ${s.title}`}>
                {s.ideas.map((idea) => <button key={idea} type="button" onClick={() => setEditing({ section: s.id, title: idea })} className="inline-flex min-h-11 items-center rounded-full bg-life-50 px-2.5 py-1 text-xs text-life-700 hover:bg-life-100 dark:bg-life-700 dark:text-life-100">+ {idea}</button>)}
              </div>
            )}
          </section>
        ))}

        <section className={`${cardClass} break-inside-avoid-page print:bg-white print:p-0 print:shadow-none print:ring-0`} aria-label="Pets">
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50 print:text-black"><Icon of="pet" /> Pets</h2>
          {manual.pets.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300 print:hidden">Pets you add under keeping show here by themselves, with their food and vet. <Link to="/things/pets" className="underline">Add a pet</Link></p> : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {manual.pets.map((p) => (
                <li key={p.id} className="break-inside-avoid py-2 text-sm text-gray-700 dark:text-life-100 print:text-black">
                  <h3 className="font-medium text-gray-800 dark:text-life-50 print:text-black"><Link to={`/things/pets/${p.id}`} className="hover:underline print:no-underline">{p.name}</Link>{p.species && <span className="font-normal text-gray-500 dark:text-life-300"> · {p.species}</span>}</h3>
                  {p.food && <p><span className="font-medium">Food:</span> {p.food}</p>}
                  {(p.vet_name || p.vet_phone) && <p><span className="font-medium">Vet:</span> {p.vet_name}{p.vet_name && p.vet_phone && ' · '}{p.vet_phone && <a href={telHref(p.vet_phone)} className="underline print:no-underline">{p.vet_phone}</a>}</p>}
                  {p.note && <p className="whitespace-pre-line">{p.note}</p>}
                  {!p.food && !p.vet_name && !p.vet_phone && !p.note && <p className="text-gray-500 dark:text-life-300 print:hidden">Nothing about their food or vet yet. <Link to={`/things/pets/${p.id}`} className="underline">Add it</Link></p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {maps.length > 0 && (
        <p className="text-sm text-gray-600 dark:text-life-200 print:hidden">Room maps: {maps.map((m, n) => <span key={m.id}>{n > 0 && ', '}<Link to={`/things/places/${m.id}/map`} className="inline-flex min-h-[44px] items-center underline">{m.name}</Link></span>)}</p>
      )}

      {editing && (
        <Modal title={editing.id ? editing.title : 'For the manual'} onClose={() => setEditing(null)}>
          <EntryForm entry={editing} sections={manual.sections} places={places} onPlaces={setPlaces} onDone={(m) => { setManual(m); setEditing(null); }} />
        </Modal>
      )}
    </div>
  );
}

/** The link the manual is shared by: off until turned on, for a few days or until turned off. */
function Sharing({ manual, onChanged }) {
  const [days, setDays] = useState('7');
  const [pets, setPets] = useState(true);
  const [error, setError] = useState('');
  const share = manual.share;
  const address = share.on ? `${serverOrigin()}/m/${share.token}` : '';
  const hidden = manual.sections.reduce((n, s) => n + s.entries.filter((e) => e.private).length, 0);
  const turnOn = async () => {
    setError('');
    try { onChanged((await axios.put('/api/manual/share', { days: days === '' ? null : Number(days), pets })).data); } catch (err) { setError(errorMessage(err, "Couldn't make the link")); }
  };
  const turnOff = async () => { onChanged((await axios.delete('/api/manual/share')).data); };
  return (
    <section className={`${cardClass} space-y-2 print:hidden`} aria-label="Sharing">
      <div className="flex items-baseline gap-2">
        <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">Share it by a link</h2>
        <span className={`rounded px-1.5 text-[11px] ${share.on ? 'bg-life-100 text-life-700' : 'bg-gray-100 text-gray-600'}`}>{share.on ? 'On' : 'Off'}</span>
      </div>
      {share.on ? (
        <>
          <p className="text-sm text-gray-600 dark:text-life-100">
            Anyone with this link can read the manual without signing in{share.expires_on ? `, until ${share.expires_on}` : ', until you turn it off'}. They can't change anything or see anything else. Home lab links you marked for guests are on it under Links, with only the address that works away from home.
            {hidden > 0 && ` ${hidden} private ${hidden === 1 ? 'entry is' : 'entries are'} left out.`}{!share.pets && ' Pets are left out.'}
          </p>
          <input readOnly value={address} aria-label="The link" onFocus={(e) => e.target.select()} className={`${inputClass} font-mono text-xs`} />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={address} what="the address of your house manual" label="Copy the link" />
            <a href={address} target="_blank" rel="noreferrer" className={quietButtonClass}>See what they'll see</a>
            <button type="button" onClick={turnOff} className={quietButtonClass}>Turn it off</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-600 dark:text-life-100">For a sitter or a guest: a link that opens the manual on their phone with no sign-in. Entries you mark private (an alarm code) are never on it.</p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
            <label className="flex items-center gap-2">It works for
              <select value={days} onChange={(e) => setDays(e.target.value)} aria-label="How long the link works" className={`${inputClass} !w-auto`}>
                <option value="1">a day</option><option value="3">3 days</option><option value="7">a week</option><option value="14">2 weeks</option><option value="30">a month</option><option value="">until I turn it off</option>
              </select>
            </label>
            {manual.pets.length > 0 && <label className="min-h-11 flex items-center gap-2"><input type="checkbox" checked={pets} onChange={(e) => setPets(e.target.checked)} className="accent-life-600" /> with the pets</label>}
            <button type="button" onClick={turnOn} className={buttonClass}>Make the link</button>
          </div>
        </>
      )}
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
        <input type="checkbox" checked={manual.show_until} onChange={async (e) => { setError(''); try { onChanged((await axios.put('/api/manual/until', { on: e.target.checked })).data); } catch (err) { setError(errorMessage(err, "Couldn't save that")); } }} className="accent-life-600" /> Show 'Available until' on the shared page
      </label>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
        <input type="checkbox" checked={manual.credit} onChange={async (e) => { setError(''); try { onChanged((await axios.put('/api/manual/credit', { on: e.target.checked })).data); } catch (err) { setError(errorMessage(err, "Couldn't save that")); } }} className="accent-life-600" /> Show 'Made with Life Is' on the shared page
      </label>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}

function EntryForm({ entry, sections, places, onPlaces, onDone }) {
  const [form, setForm] = useState({ section: entry.section, title: entry.title || '', body: entry.body || '', phone: entry.phone || '', place_id: entry.place_id ?? '', private: Boolean(entry.private) });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = { section: form.section, title: form.title, body: form.body || null, phone: form.phone || null, place_id: form.place_id === '' ? null : Number(form.place_id), private: form.private };
    try { onDone((entry.id ? await axios.put(`/api/manual/entries/${entry.id}`, body) : await axios.post('/api/manual/entries', body)).data); } catch (err) { setError(errorMessage(err, "Couldn't save")); }
  };
  const remove = async () => { if (window.confirm(`Remove "${entry.title}"?`)) onDone((await axios.delete(`/api/manual/entries/${entry.id}`)).data); };
  const person = form.section === 'contacts';
  const picker = useMemo(() => contactPicker(), []);
  const [chosen, setChosen] = useState(null); // a contact with several numbers, waiting for one to be picked
  const [contactNote, setContactNote] = useState('');
  const [choosing, setChoosing] = useState(false);
  const choose = async () => {
    setContactNote(''); setChosen(null); setChoosing(true);
    try {
      const one = await picker.pick();
      if (!one) return;
      if (one.phones.length > 1) { setChosen(one); return; }
      setForm((f) => ({ ...f, title: one.name || f.title, phone: one.phones[0] || f.phone }));
      if (!one.phones.length) setContactNote(`${one.name || 'That contact'} has no phone number saved. You can type one.`);
    } catch (problem) {
      setContactNote(problem.message || "Couldn't open your contacts. You can type the name and number instead.");
    } finally { setChoosing(false); }
  };
  const useNumber = (phone) => { setForm((f) => ({ ...f, title: chosen.name || f.title, phone })); setChosen(null); };
  return (
    <form onSubmit={submit} className="space-y-3">
      {person && picker && (
        <div className="space-y-2">
          <button type="button" onClick={choose} disabled={choosing} className={`${quietButtonClass} min-h-[44px] w-full`}>Choose from your contacts</button>
          <p className="text-xs text-gray-600 dark:text-life-100">Only the one contact you choose is read, on this device. It is not sent anywhere unless your house manual is one you share.</p>
          {chosen && (
            <div role="group" aria-label={`Numbers for ${chosen.name}`} className="space-y-2">
              <p className="text-sm">{chosen.name} has more than one number. Which one?</p>
              {chosen.phones.map((p) => <button key={p} type="button" onClick={() => useNumber(p)} className={`${quietButtonClass} min-h-[44px] w-full`}>{p}</button>)}
            </div>
          )}
          {contactNote && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{contactNote}</p>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={person ? 'Who *' : 'What *'}><input required autoFocus={!form.title} value={form.title} onChange={set('title')} className={inputClass} /></Field>
        <Field label="Part of the manual">
          <select value={form.section} onChange={set('section')} className={inputClass}>{sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
        </Field>
      </div>
      <Field label={person ? 'Anything to know about them' : 'What to know'}>
        <textarea rows={4} autoFocus={Boolean(form.title) && !entry.id} value={form.body} onChange={set('body')} placeholder={person ? 'Ask for Dana. Has a key.' : 'The red lever behind the water heater: turn it a quarter.'} className={inputClass} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="A phone number"><input type="tel" value={form.phone} onChange={set('phone')} className={inputClass} /></Field>
        {!person && <Field label="Where it is"><PlacePicker value={form.place_id} places={places} onPlaces={onPlaces} onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} /></Field>}
      </div>
      <label className="min-h-11 flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">
        <input type="checkbox" checked={form.private} onChange={(e) => setForm({ ...form, private: e.target.checked })} className="accent-life-600" /> Private: keep it off the shared link
      </label>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {entry.id ? <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">Remove</button> : <span />}
        <button type="submit" className={buttonClass}>Save</button>
      </div>
    </form>
  );
}

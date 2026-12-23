import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import SubChips, { ROUTINE_CHIPS } from '../components/SubChips';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, HowThisWorks } from '../components/ui';
import PrintFrame, { PrintStyleChoice } from '../print/PrintFrame';
import { clockWords } from '../print/FilledSheets';
import { dateLocale, plural, t } from '../lang.js';
import NoteText from '../components/NoteText';

/**
 * Caring for a parent: a person you look after, with everything filed under their name (core/src/care.ts). It is private to
 * you, and you can share it with chosen people in Life Is. Life Is only keeps what is typed here. It gives no medical advice.
 * Their medicines are the ordinary Medicines list, kept for them. Everything is worked out on the server.
 */

const control = `${inputClass} min-h-[44px]`;
const smallButton = `${quietButtonClass} min-h-[44px]`;
const pickClass = 'flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg text-sm text-gray-800 dark:text-life-50';
const today = () => new Date().toLocaleDateString('en-CA');
const tel = (phone) => `tel:${phone.replace(/[^0-9+]/g, '')}`;
export const dayText = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};
const shortDay = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' });
};
const kindWord = (k) => (k === 'ride' ? t('Ride') : t('Appointment'));

function Errors({ text }) {
  return text ? <p className="text-sm text-red-600" role="alert">{text}</p> : null;
}

/** A form in a modal: it saves with `save()` and shows what went wrong. */
function useSaver(onDone) {
  const [error, setError] = useState('');
  const run = async (work, fallback) => {
    setError('');
    try { onDone((await work()).data); } catch (err) { setError(errorMessage(err, fallback)); }
  };
  return [error, run, setError];
}

// ---------- the list ----------

export default function CarePage() {
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const load = useCallback(() => { axios.get('/api/care').then(({ data: d }) => setData(d)).catch(() => setData(false)); }, []);
  useEffect(() => { load(); }, [load]);
  if (data === null) return null;
  if (data === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("Caring for couldn't be loaded. Try again in a moment.")}</p>;
  const card = (c) => (
    <li key={c.id}>
      <Link to={`/care/${c.id}`} className={`${cardClass} block min-h-[44px] space-y-1 hover:bg-life-50 dark:hover:bg-life-700`} data-care={c.name}>
        <span className="block break-words font-semibold text-life-800 dark:text-life-50">{c.name}</span>
        {c.relation && <span className="block text-xs text-gray-600 dark:text-life-200">{c.relation}</span>}
        <span className="block text-sm text-gray-700 dark:text-life-100">
          {c.next_visit ? (c.next_visit.time ? t('Next: {title}, {day} at {time}', { title: c.next_visit.title, day: shortDay(c.next_visit.day), time: clockWords(c.next_visit.time) }) : t('Next: {title}, {day}', { title: c.next_visit.title, day: shortDay(c.next_visit.day) })) : t('Nothing coming up')}
        </span>
        {!c.mine && <span className="block text-xs text-gray-600 dark:text-life-200">{t('Kept by {keeper}', { keeper: c.keeper })}</span>}
      </Link>
    </li>
  );
  return (
    <div className="space-y-4">
      <SubChips items={ROUTINE_CHIPS} label={t('Routines, measures and medicines')} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Caring for')}</h1>
        <button type="button" onClick={() => setAdding(true)} className={`${buttonClass} min-h-[44px]`}>{t('+ Add someone')}</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100" data-care-about>
        {t("Only you can see a page you add, unless you share it. Life Is doesn't give medical advice.")}
      </p>
      {data.mine.length === 0 && data.shared.length === 0 && (
        <div className={`${cardClass} space-y-2 text-sm text-gray-600 dark:text-life-100`}>
          <p>{t('Add the person you look after to keep their appointments, medicines and papers together.')}</p>
          <HowThisWorks>
            <p>{t('This can be a parent, or anyone you look after. Each person gets a page for their appointments and rides, medicines, contacts, papers and care log, apart from your own lists.')}</p>
            <p>{t('Their appointments and rides are on your calendar, under their name.')}</p>
            <p>{t('You can print a care sheet for someone who helps, and choose what goes on it each time.')}</p>
          </HowThisWorks>
        </div>
      )}
      {data.mine.length > 0 && <ul className="space-y-3">{data.mine.map(card)}</ul>}
      {data.shared.length > 0 && (
        <section className="space-y-2" aria-label={t('Shared with you')} data-care-shared>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Shared with you')}</h2>
          <ul className="space-y-3">{data.shared.map(card)}</ul>
        </section>
      )}
      {adding && (
        <Modal title={t('Add someone to Caring for')} onClose={() => setAdding(false)}>
          <PersonForm onDone={(made) => { setAdding(false); navigate(`/care/${made.id}`); }} />
        </Modal>
      )}
    </div>
  );
}

function PersonForm({ person, onDone, onGone }) {
  const [name, setName] = useState(person?.name ?? '');
  const [relation, setRelation] = useState(person?.relation ?? '');
  const [emergency, setEmergency] = useState(person?.emergency ?? '');
  const [note, setNote] = useState(person?.note ?? '');
  const [sure, setSure] = useState(false);
  const [error, run, setError] = useSaver(onDone);
  const save = (e) => {
    e.preventDefault();
    const body = { name, relation: relation.trim() || null, emergency: emergency.trim() || null, note: note.trim() || null };
    run(() => (person ? axios.put(`/api/care/${person.id}`, body) : axios.post('/api/care', body)), t("Couldn't save. Try again."));
  };
  const remove = async () => {
    try { await axios.delete(`/api/care/${person.id}`); onGone(); } catch (err) { setError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <Field label={t('Name')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Mom')} aria-label={t('Their name')} className={control} /></Field>
      <Field label={t("How they're related to you (optional)")}><input value={relation} onChange={(e) => setRelation(e.target.value)} placeholder={t('My mother')} aria-label={t('How they are related')} className={control} /></Field>
      <Field label={t('What to do in an emergency (optional)')}>
        <textarea value={emergency} onChange={(e) => setEmergency(e.target.value)} rows={3} aria-label={t('What to do in an emergency')} className={`${inputClass} min-h-[44px]`} />
      </Field>
      <Field label={t('Notes (optional)')}><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label={t('Notes')} className={`${inputClass} min-h-[44px]`} /></Field>
      <Errors text={error} />
      {person && sure && <p className="text-sm text-gray-700 dark:text-life-100">{t('This also deletes their medicines, routines, appointments, rides, contacts, papers and care log.')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {person && !sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-3 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete their page')}</button>}
        {person && sure && (
          <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">{t('Yes, delete it all')}</button>
        )}
        <button type="submit" className={`${buttonClass} ml-auto min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

// ---------- one person ----------

export function CareOnePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [c, setC] = useState(null);
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get(`/api/care/${id}`).then(({ data }) => setC(data)).catch(() => setC(false)); }, [id]);
  useEffect(() => { load(); }, [load]);
  if (c === null) return null;
  if (c === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That person isn't here.")} <Link to="/care" className="underline">{t('Back to Caring for')}</Link></p>;
  const done = (fresh) => { setModal(null); if (fresh?.id) setC(fresh); else load(); };
  const mine = c.mine;
  const share = async (user, on) => {
    setError('');
    const next = on ? [...c.people, user] : c.people.filter((p) => p !== user);
    setC({ ...c, people: next });
    try { const { data } = await axios.put(`/api/care/${c.id}/sharing`, { people: next }); setC((x) => ({ ...x, people: data.people })); } catch (err) { setError(errorMessage(err, t("Couldn't change who can see it. Try again."))); load(); }
  };

  return (
    <div className="space-y-4">
      <Link to="/care" className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Caring for')}</Link>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="break-words text-xl font-semibold text-life-800 dark:text-life-50" data-care-name>{c.name}</h1>
          {c.relation && <p className="text-sm text-gray-600 dark:text-life-200">{c.relation}</p>}
        </div>
        {mine && <button type="button" onClick={() => setModal({ person: true })} className={smallButton}>{t('Change details')}</button>}
        <Link to={`/care/${c.id}/sheet`} className={`${buttonClass} inline-flex min-h-[44px] items-center`}>{t('Care sheet')}</Link>
      </div>
      <Errors text={error} />
      <p className="text-sm text-gray-600 dark:text-life-100" data-care-who>
        {mine ? (c.people.length === 0 ? t('Only visible to you.') : t('Only you and the adults checked under Share can see this.')) : t('Kept by {keeper}. You can see everything and add to the care log.', { keeper: c.keeper })}
      </p>

      {c.emergency && (
        <section className={`${cardClass} space-y-1`} aria-label={t('In an emergency')} data-care-emergency>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('In an emergency')}</h2>
          <p className="whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-life-50"><NoteText of={c.emergency} /></p>
        </section>
      )}
      {c.note && <p className="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-life-100"><NoteText of={c.note} /></p>}

      <Section title={t('Appointments and rides')} label="Appointments and rides" add={mine ? () => setModal({ visit: null }) : null} addText={t('+ Add an appointment or ride')}>
        {c.visits.length === 0 && <Empty>{mine ? t("Add an appointment or ride to see it on your calendar, with who's driving.") : t('Nothing coming up.')}</Empty>}
        <ul className="space-y-2">
          {c.visits.map((v) => (
            <li key={v.id} className={`${cardClass} space-y-0.5`} data-visit={v.title}>
              <p className="font-medium text-gray-800 dark:text-life-50">{v.time ? t('{day} at {time}: {title}', { day: shortDay(v.day), time: clockWords(v.time), title: v.title }) : t('{day}: {title}', { day: shortDay(v.day), title: v.title })}</p>
              <p className="text-xs text-gray-600 dark:text-life-200">{kindWord(v.kind)}{v.driver ? ` · ${t('{name} is driving', { name: v.driver })}` : ''}{v.place ? ` · ${v.place}` : ''}</p>
              {v.note && <p className="whitespace-pre-wrap break-words text-xs text-gray-600 dark:text-life-200"><NoteText of={v.note} /></p>}
              {mine && <button type="button" onClick={() => setModal({ visit: v })} className={`${smallButton} mt-1`} aria-label={t('Change {name}', { name: v.title })}>{t('Change')}</button>}
            </li>
          ))}
        </ul>
        {c.past_visits.length > 0 && (
          <details className="text-sm text-gray-700 dark:text-life-100">
            <summary className="min-h-[44px] cursor-pointer py-2">{t('Earlier ({n})', { n: c.past_visits.length })}</summary>
            <ul className="space-y-1.5 pb-2">
              {c.past_visits.map((v) => <li key={v.id} className="px-1 text-xs text-gray-600 dark:text-life-200">{shortDay(v.day)}: {v.title} ({kindWord(v.kind).toLowerCase()}{v.driver ? `, ${t('{name} drove', { name: v.driver })}` : ''})</li>)}
            </ul>
          </details>
        )}
      </Section>

      <Section title={t('Medicines')} label="Medicines">
        {c.medicines.length === 0 && <Empty>{t('No medicines yet.')}</Empty>}
        <ul className="space-y-2">
          {c.medicines.map((m) => (
            <li key={m.id} className={`${cardClass} space-y-0.5`} data-medicine={m.name}>
              <p className="font-medium text-gray-800 dark:text-life-50">{m.name}{m.dose ? `, ${m.dose}` : ''}</p>
              {m.when_taken && <p className="text-xs text-gray-600 dark:text-life-200">{m.when_taken}</p>}
              {m.left !== null && <p className="text-xs text-gray-600 dark:text-life-200">{m.refill_soon ? plural(m.left, '{n} left, time to ask for a refill', '{n} left, time to ask for a refill') : plural(m.left, '{n} left', '{n} left')}</p>}
            </li>
          ))}
        </ul>
        {mine && <Link to={`/medicines?member=${c.member_id}`} className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200" data-medicines-link>{t('Add or change medicines')}</Link>}
        {!mine && <Link to="/medicines" className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{t('Open Medicines')}</Link>}
      </Section>

      <Section title={t('Contacts')} label="Contacts" add={mine ? () => setModal({ contact: null }) : null} addText={t('+ Add a contact')}>
        {c.contacts.length === 0 && <Empty>{mine ? t('Add the doctor, the pharmacy or a neighbor, so you can call them from here.') : t('No contacts yet.')}</Empty>}
        <ul className="space-y-2">
          {c.contacts.map((k) => (
            <li key={k.id} className={`${cardClass} space-y-0.5`} data-contact={k.name}>
              <p className="font-medium text-gray-800 dark:text-life-50">{k.name}{k.role ? <span className="font-normal text-gray-600 dark:text-life-200"> · {k.role}</span> : null}</p>
              {k.phone && <a href={tel(k.phone)} className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{k.phone}</a>}
              {k.note && <p className="whitespace-pre-wrap break-words text-xs text-gray-600 dark:text-life-200"><NoteText of={k.note} /></p>}
              {mine && <div><button type="button" onClick={() => setModal({ contact: k })} className={smallButton} aria-label={t('Change {name}', { name: k.name })}>{t('Change')}</button></div>}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('Papers')} label="Papers" add={mine ? () => setModal({ paper: null }) : null} addText={t('+ Add a paper')}>
        {mine && <p className="text-xs text-gray-600 dark:text-life-200" data-papers-rule>{t('Leave out the numbers on them. Say where each paper is kept instead.')}</p>}
        {c.papers.length === 0 && <Empty>{mine ? t('Add a will or an insurance card, so you know where it is.') : t('No papers yet.')}</Empty>}
        <ul className="space-y-2">
          {c.papers.map((p) => (
            <li key={p.id} className={`${cardClass} space-y-0.5`} data-paper={p.name}>
              <p className="font-medium text-gray-800 dark:text-life-50">{p.name}{p.held_on ? <span className="font-normal text-gray-600 dark:text-life-200"> · {dayText(p.held_on)}</span> : null}</p>
              {p.where_kept && <p className="text-xs text-gray-600 dark:text-life-200">{t('Kept: {where}', { where: p.where_kept })}</p>}
              {p.note && <p className="whitespace-pre-wrap break-words text-xs text-gray-600 dark:text-life-200"><NoteText of={p.note} /></p>}
              {mine && <div><button type="button" onClick={() => setModal({ paper: p })} className={smallButton} aria-label={t('Change {name}', { name: p.name })}>{t('Change')}</button></div>}
            </li>
          ))}
        </ul>
      </Section>

      <CareLog c={c} onChange={setC} />

      {mine && (
        <Section title={t('Share')} label="Share">
          {c.people_list.length === 0 ? <Empty>{t('No one to share with yet.')}</Empty> : (
            <>
              <div className="text-xs text-gray-600 dark:text-life-200">
                <p>{t('Adults you check can see everything here, including medicines, and add to the care log.')}</p>
                <p>{t("They can't change anything else.")}</p>
              </div>
              <div className="space-y-0.5" data-care-share>
                {c.people_list.map((p) => (
                  <label key={p.id} className={pickClass}>
                    <input type="checkbox" checked={c.people.includes(p.id)} onChange={(e) => share(p.id, e.target.checked)} className="h-5 w-5 flex-none accent-life-600" />
                    {p.name}
                  </label>
                ))}
              </div>
            </>
          )}
        </Section>
      )}

      {modal?.person && <Modal title={t('Change details for {name}', { name: c.name })} onClose={() => setModal(null)}><PersonForm person={c} onDone={done} onGone={() => navigate('/care')} /></Modal>}
      {modal && 'visit' in modal && <Modal title={modal.visit ? modal.visit.title : t('New appointment or ride')} onClose={() => setModal(null)}><VisitForm care={c} visit={modal.visit} onDone={done} /></Modal>}
      {modal && 'contact' in modal && <Modal title={modal.contact ? modal.contact.name : t('New contact')} onClose={() => setModal(null)}><ContactForm care={c} contact={modal.contact} onDone={done} /></Modal>}
      {modal && 'paper' in modal && <Modal title={modal.paper ? modal.paper.name : t('New paper')} onClose={() => setModal(null)}><PaperForm care={c} paper={modal.paper} onDone={done} /></Modal>}
    </div>
  );

}

function Section({ title, label, add, addText, children }) {
  return (
    <section className="space-y-2" aria-label={t(label)} data-care-part={label}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{title}</h2>
        {add && <button type="button" onClick={add} className={smallButton}>{addText}</button>}
      </div>
      {children}
    </section>
  );
}
const Empty = ({ children }) => <p className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>{children}</p>;

function VisitForm({ care, visit, onDone }) {
  const [kind, setKind] = useState(visit?.kind ?? 'appointment');
  const [title, setTitle] = useState(visit?.title ?? '');
  const [day, setDay] = useState(visit?.day ?? today());
  const [time, setTime] = useState(visit?.time ?? '');
  const [place, setPlace] = useState(visit?.place ?? '');
  const [driver, setDriver] = useState(visit?.driver ?? '');
  const [note, setNote] = useState(visit?.note ?? '');
  const [sure, setSure] = useState(false);
  const [error, run] = useSaver(onDone);
  const save = (e) => {
    e.preventDefault();
    const body = { kind, title, day, time: time || null, place: place.trim() || null, driver: driver.trim() || null, note: note.trim() || null };
    run(() => (visit ? axios.put(`/api/care/${care.id}/visits/${visit.id}`, body) : axios.post(`/api/care/${care.id}/visits`, body)), t("Couldn't save. Try again."));
  };
  const remove = () => run(() => axios.delete(`/api/care/${care.id}/visits/${visit.id}`), t("Couldn't delete it. Try again."));
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex gap-2" role="group" aria-label={t('What kind')}>
        {[['appointment', t('Appointment')], ['ride', t('Ride')]].map(([k, label]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`min-h-[44px] rounded-full px-4 text-sm ${kind === k ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{label}</button>
        ))}
      </div>
      <Field label={t('What it is')}><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'ride' ? t('Ride to the pharmacy') : t('Heart clinic')} aria-label={t('What it is')} className={control} /></Field>
      <div className="flex gap-2">
        <Field label={t('Day')}><input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label={t('Day')} className={control} /></Field>
        <Field label={t('Time (optional)')}><input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={t('Time')} className={control} /></Field>
      </div>
      <Field label={t('Who is driving (optional)')}><input value={driver} onChange={(e) => setDriver(e.target.value)} aria-label={t('Who is driving')} className={control} /></Field>
      <Field label={t('Where (optional)')}><input value={place} onChange={(e) => setPlace(e.target.value)} aria-label={t('Where')} className={control} /></Field>
      <Field label={t('Notes (optional)')}><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label={t('Notes')} className={`${inputClass} min-h-[44px]`} /></Field>
      <Errors text={error} />
      <div className="flex flex-wrap items-center gap-2">
        {visit && !sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-3 text-sm text-red-700 hover:underline dark:text-red-300">{kind === 'ride' ? t('Delete this ride') : t('Delete this appointment')}</button>}
        {visit && sure && <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">{t('Yes, delete it')}</button>}
        <button type="submit" className={`${buttonClass} ml-auto min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

function ContactForm({ care, contact, onDone }) {
  const [name, setName] = useState(contact?.name ?? '');
  const [role, setRole] = useState(contact?.role ?? '');
  const [phone, setPhone] = useState(contact?.phone ?? '');
  const [note, setNote] = useState(contact?.note ?? '');
  const [sure, setSure] = useState(false);
  const [error, run] = useSaver(onDone);
  const save = (e) => {
    e.preventDefault();
    const body = { name, role: role.trim() || null, phone: phone.trim() || null, note: note.trim() || null };
    run(() => (contact ? axios.put(`/api/care/${care.id}/contacts/${contact.id}`, body) : axios.post(`/api/care/${care.id}/contacts`, body)), t("Couldn't save. Try again."));
  };
  const remove = () => run(() => axios.delete(`/api/care/${care.id}/contacts/${contact.id}`), t("Couldn't delete it. Try again."));
  return (
    <form onSubmit={save} className="space-y-4">
      <Field label={t('Name')}><input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('Contact name')} className={control} /></Field>
      <Field label={t('Who they are (optional)')}><input value={role} onChange={(e) => setRole(e.target.value)} aria-label={t('Who they are')} className={control} /></Field>
      <Field label={t('Phone (optional)')}><input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label={t('Phone')} className={control} /></Field>
      <Field label={t('Notes (optional)')}><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label={t('Notes')} className={`${inputClass} min-h-[44px]`} /></Field>
      <Errors text={error} />
      <div className="flex flex-wrap items-center gap-2">
        {contact && !sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-3 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete this contact')}</button>}
        {contact && sure && <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">{t('Yes, delete it')}</button>}
        <button type="submit" className={`${buttonClass} ml-auto min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

function PaperForm({ care, paper, onDone }) {
  const [name, setName] = useState(paper?.name ?? '');
  const [heldOn, setHeldOn] = useState(paper?.held_on ?? '');
  const [where, setWhere] = useState(paper?.where_kept ?? '');
  const [note, setNote] = useState(paper?.note ?? '');
  const [sure, setSure] = useState(false);
  const [error, run] = useSaver(onDone);
  const save = (e) => {
    e.preventDefault();
    const body = { name, held_on: heldOn || null, where_kept: where.trim() || null, note: note.trim() || null };
    run(() => (paper ? axios.put(`/api/care/${care.id}/papers/${paper.id}`, body) : axios.post(`/api/care/${care.id}/papers`, body)), t("Couldn't save. Try again."));
  };
  const remove = () => run(() => axios.delete(`/api/care/${care.id}/papers/${paper.id}`), t("Couldn't delete it. Try again."));
  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Leave out account, policy, ID and Social Security numbers. Say where the paper is kept instead.')}</p>
      <Field label={t('Name of the paper')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Power of attorney')} aria-label={t('Name of the paper')} className={control} /></Field>
      <Field label={t('Its date (optional)')}><input type="date" value={heldOn} onChange={(e) => setHeldOn(e.target.value)} aria-label={t('Its date')} className={control} /></Field>
      <Field label={t('Where it is kept (optional)')}><input value={where} onChange={(e) => setWhere(e.target.value)} aria-label={t('Where it is kept')} className={control} /></Field>
      <Field label={t('Notes (optional)')}><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label={t('Notes')} className={`${inputClass} min-h-[44px]`} /></Field>
      <Errors text={error} />
      <div className="flex flex-wrap items-center gap-2">
        {paper && !sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-3 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete this paper')}</button>}
        {paper && sure && <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">{t('Yes, delete it')}</button>}
        <button type="submit" className={`${buttonClass} ml-auto min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

function CareLog({ c, onChange }) {
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  const add = async (e) => {
    e.preventDefault();
    setError('');
    try { onChange((await axios.post(`/api/care/${c.id}/notes`, { words })).data); setWords(''); } catch (err) { setError(errorMessage(err, t("Couldn't add the note. Try again."))); }
  };
  const remove = async (n) => {
    setError('');
    try { onChange((await axios.delete(`/api/care/${c.id}/notes/${n.id}`)).data); } catch (err) { setError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <Section title={t('Care log')} label="Care log">
      <form onSubmit={add} className={`${cardClass} space-y-2`}>
        <label className="block space-y-1">
          <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('A short note for today')}</span>
          <textarea value={words} onChange={(e) => setWords(e.target.value)} rows={2} maxLength={600} aria-label={t('A short note for today')} className={`${inputClass} min-h-[44px]`} />
        </label>
        <Errors text={error} />
        <button type="submit" disabled={!words.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Add to the log')}</button>
      </form>
      {c.log.length === 0 && <Empty>{t('Add a short note to keep track of how they are. A line is plenty.')}</Empty>}
      <ul className="space-y-2">
        {c.log.map((n) => (
          <li key={n.id} className={`${cardClass} space-y-0.5`} data-note>
            <p className="text-xs text-gray-600 dark:text-life-200">{shortDay(n.day)}{n.by ? ` · ${n.by}` : ''}</p>
            <p className="whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-life-50"><NoteText of={n.words} /></p>
            {(c.mine || n.mine) && <button type="button" onClick={() => remove(n)} className={smallButton} aria-label={t('Delete the note from {day}', { day: shortDay(n.day) })}>{t('Delete')}</button>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ---------- the care sheet: one page, from this device, chosen each time ----------

const SHEET_RULES = `
@media print {
  @page { size: letter; margin: 0.5in; }
  .care-sheet { color: #000 !important; background: #fff !important; box-shadow: none !important; border-radius: 0 !important; font-size: 9.5pt; line-height: 1.3; padding: 0 !important; }
  .care-sheet h3 { break-after: avoid; page-break-after: avoid; }
  .care-sheet li { break-inside: avoid; page-break-inside: avoid; }
}`;

export function CareSheetPage() {
  const { id } = useParams();
  const [c, setC] = useState(null);
  // What goes on the sheet is chosen each time: nothing is remembered from the last one.
  const [on, setOn] = useState({ emergency: true, medicines: true, contacts: true, routines: true });
  useEffect(() => { axios.get(`/api/care/${id}`).then(({ data }) => setC(data)).catch(() => setC(false)); }, [id]);
  if (c === null) return null;
  if (c === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That person isn't here.")} <Link to="/care" className="underline">{t('Back to Caring for')}</Link></p>;
  const parts = [['emergency', t('What to do in an emergency')], ['medicines', t('Medicines')], ['contacts', t('Contacts')], ['routines', t('Routines')]];
  const nothing = !Object.values(on).some(Boolean);
  const made = new Date().toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <div className="space-y-4">
      <style>{SHEET_RULES}</style>
      <div className="space-y-3 print:hidden">
        <Link to={`/care/${c.id}`} className="inline-flex min-h-[44px] items-center text-sm text-life-600 hover:underline dark:text-life-200">← {c.name}</Link>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Care sheet for {name}', { name: c.name })}</h1>
        <p className="text-sm text-gray-600 dark:text-life-100">{t('Choose what goes on it. Made on this device. It only leaves if you print or save it.')}</p>
        <section className={`${cardClass} space-y-2`} aria-label={t('What goes on the sheet')} data-sheet-choices>
          {parts.map(([key, label]) => (
            <label key={key} className={pickClass}>
              <input type="checkbox" checked={on[key]} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} className="h-5 w-5 flex-none accent-life-600" />
              {label}
            </label>
          ))}
          <PrintStyleChoice />
          <button type="button" disabled={nothing} onClick={() => window.print()} className={`${buttonClass} min-h-[44px]`}>{t('Print or save as PDF')}</button>
        </section>
      </div>
      <PrintFrame phrase={t('Life is in order')} title={t('Care sheet: {name}', { name: c.name })} className="care-sheet space-y-3 rounded-xl bg-card p-4 text-black print:bg-white sm:p-6" aria-label={t('The care sheet')} data-care-sheet>
        <p className="text-xs text-gray-700">{c.relation ? `${c.relation}. ` : ''}{t('Made {date} from what is kept in Life Is. It holds what was typed, and gives no medical advice.', { date: made })}</p>
        {on.emergency && (
          <section className="space-y-1 border-t-2 border-gray-800 pt-2" data-sheet-part="emergency">
            <h3 className="font-semibold">{t('In an emergency')}</h3>
            <p className="whitespace-pre-wrap break-words text-sm">{c.emergency || t('Nothing written yet.')}</p>
          </section>
        )}
        {on.medicines && (
          <section className="space-y-1 border-t-2 border-gray-800 pt-2" data-sheet-part="medicines">
            <h3 className="font-semibold">{t('Medicines')}</h3>
            {c.medicines.length === 0 && <p className="text-sm">{t('None kept.')}</p>}
            <ul className="space-y-1">
              {c.medicines.map((m) => (
                <li key={m.id} className="break-words text-sm">
                  <span className="font-semibold">{m.name}</span>{m.dose ? `, ${m.dose}` : ''}{m.when_taken ? `. ${m.when_taken}` : ''}{m.reason ? `. ${t('For {reason}', { reason: m.reason })}` : ''}
                  {m.prescriber_name ? `. ${m.prescriber_phone ? t('Prescribed by {name} {phone}', { name: m.prescriber_name, phone: m.prescriber_phone }) : t('Prescribed by {name}', { name: m.prescriber_name })}` : ''}
                  {m.pharmacy_name ? `. ${m.pharmacy_phone ? t('Pharmacy: {name} {phone}', { name: m.pharmacy_name, phone: m.pharmacy_phone }) : t('Pharmacy: {name}', { name: m.pharmacy_name })}` : ''}.
                </li>
              ))}
            </ul>
          </section>
        )}
        {on.contacts && (
          <section className="space-y-1 border-t-2 border-gray-800 pt-2" data-sheet-part="contacts">
            <h3 className="font-semibold">{t('Contacts')}</h3>
            {c.contacts.length === 0 && <p className="text-sm">{t('None kept.')}</p>}
            <ul className="space-y-1">
              {c.contacts.map((k) => <li key={k.id} className="break-words text-sm"><span className="font-semibold">{k.name}</span>{k.role ? `, ${k.role}` : ''}{k.phone ? `: ${k.phone}` : ''}{k.note ? `. ${k.note}` : ''}</li>)}
            </ul>
          </section>
        )}
        {on.routines && (
          <section className="space-y-1 border-t-2 border-gray-800 pt-2" data-sheet-part="routines">
            <h3 className="font-semibold">{t('Routines')}</h3>
            {c.routines.length === 0 && <p className="text-sm">{t('None kept.')}</p>}
            {c.routines.map((r) => (
              <div key={r.name} className="space-y-0.5">
                <p className="text-sm font-semibold">{r.name}</p>
                <ul className="space-y-0.5">
                  {r.times.map((tm) => <li key={tm.name} className="break-words text-sm">{tm.name}{tm.at ? ` (${clockWords(tm.at) || tm.at})` : ''}: {tm.steps.join(', ')}</li>)}
                </ul>
              </div>
            ))}
          </section>
        )}
      </PrintFrame>
    </div>
  );
}

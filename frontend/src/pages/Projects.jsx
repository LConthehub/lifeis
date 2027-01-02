import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon, { Dots, Mark } from '../components/Icon';
import axios from 'axios';
import { hintsFor, kindChoices, useProjectKinds } from '../projectKinds';
import Budget from '../components/Budget';
import Picture from '../components/Picture';
import ProjectPictures, { pictureAddress } from '../components/ProjectPictures';
import { PlanGoal } from '../components/Goals';
import { BulkBar, PickBox, SelectButton, TagChips, TagFilter, TagPicker, saveTags, useSelecting } from '../components/tags';
import FirstStep from '../components/FirstStep';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput, minutesText, shortDay, MoreTools } from '../components/ui';
import { t } from '../lang.js';
import { saidAmount, saidStarter } from '../saidThings.js';
import { rich } from '../components/Rich';
import NoteText from '../components/NoteText';
import Story from '../components/Story';

const STATUSES = [['idea', t('An idea')], ['planned', t('Planned')], ['active', t('Working on it')], ['paused', t('Paused')], ['done', t('Finished')], ['dropped', t('Dropped')]];
const statusName = (status) => (STATUSES.find(([id]) => id === status) || ['', status])[1];
const GROUPS = [[t('Working on it'), ['active', 'paused']], [t('Planned'), ['planned']], [t('Ideas'), ['idea']], [t('Finished'), ['done']], [t('Dropped'), ['dropped']]];

/** Everything being made or done: what's in hand first, then what's planned, then ideas. */
export default function Projects() {
  const [projects, setProjects] = useState(null);
  const [activities, setActivities] = useState([]);
  const [adding, setAdding] = useState(false);
  const [tag, setTag] = useState('');
  const sel = useSelecting();
  const navigate = useNavigate();
  const load = useCallback(() => { axios.get('/api/projects', { params: { tag: tag || undefined } }).then(({ data }) => setProjects(data)).catch(() => setProjects([])); }, [tag]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { axios.get('/api/projects/activities').then(({ data }) => setActivities(data)).catch(() => {}); }, []);
  if (!projects) return null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Projects')}</h1>
        <button type="button" onClick={() => setAdding(true)} className={buttonClass}>{t('+ New project')}</button>
        <MoreTools startOpen={Boolean(tag) || sel.on}>
          <TagFilter kind="project" value={tag} onChange={setTag} />
          {(projects.length > 0 || tag) && <SelectButton sel={sel} />}
        </MoreTools>
      </div>
      <BulkBar sel={sel} kind="project" list={projects.map((p) => p.id)} noun="projects" onDone={load} />
      {projects.length === 0 && tag && <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('Nothing matches.')}</div>}
      {projects.length === 0 && !tag && (
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>
          {rich(t("No projects yet. A project is anything you make or do over more than a day: a dress, a sweater, a bookshelf, the spring planting. It lists what it uses from {things}, tells you what you're short of, and keeps the days you worked on it."), { things: <Link to="/things" className="underline">{t('your things')}</Link> })}
        </div>
      )}
      {GROUPS.map(([title, statuses]) => {
        const here = projects.filter((p) => statuses.includes(p.status));
        if (here.length === 0) return null;
        return (
          <section key={title} className="space-y-2">
            <h2 className="text-xs font-semibold text-life-600 first-letter:uppercase dark:text-life-300">{title}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {here.map((p) => (
                <div key={p.id} className={`${cardClass} hover:ring-life-300`}>
                <div className="flex items-start gap-2">
                <PickBox sel={sel} id={p.id} name={p.name} />
                <Link to={`/projects/${p.id}`} className="block min-h-11 min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    {p.cover_picture && <Picture src={pictureAddress(p.cover_picture)} alt="" loading="lazy" data-testid="project-cover" className="h-12 w-12 flex-none rounded-lg object-cover" />}
                    <span className="flex-1 font-medium text-life-800 dark:text-life-50">{p.name}</span>
                    {p.status === 'paused' && <span className="rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">{t('paused')}</span>}
                    {p.short_count > 0 && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('short of {n}', { n: p.short_count })}</span>}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-life-300">
                    {[saidStarter(p.activity), p.due_on && !['done', 'dropped'].includes(p.status) && t('for {day}', { day: shortDay(p.due_on) }), p.minutes > 0 && minutesText(p.minutes), p.finished_on && t('finished {day}', { day: shortDay(p.finished_on) })].filter(Boolean).join(' · ')}
                  </p>
                  {p.steps_total > 0 && <p className="text-xs text-gray-500 dark:text-life-300">{t('{done} of {total} done', { done: p.steps_done, total: p.steps_total })}</p>}
                </Link>
                </div>
                <TagChips tags={p.tag_list} className="mt-2" />
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {adding && (
        <Modal title={t('A new project')} onClose={() => setAdding(false)}>
          <FromTemplate onDone={(p) => navigate(`/projects/${p.id}`)} />
          <ProjectForm project={{}} activities={activities} onDone={(p) => navigate(`/projects/${p.id}`)} />
        </Modal>
      )}
    </div>
  );
}

/** Start a new project from a saved template (the job planner): its steps, specs and what it uses. Shows nothing when there are none. */
function FromTemplate({ onDone }) {
  const [templates, setTemplates] = useState([]);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/projects/templates').then(({ data }) => { setTemplates(data); setChosen(data[0] ? String(data[0].id) : ''); }).catch(() => {}); }, []);
  if (templates.length === 0) return null;
  const one = templates.find((x) => String(x.id) === chosen);
  const start = async () => {
    setError('');
    try { onDone((await axios.post(`/api/projects/templates/${chosen}/use`, {})).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const drop = async () => {
    if (!one || !window.confirm(t('Delete the template {name}? Projects made from it stay.', { name: one.name }))) return;
    try { const { data } = await axios.delete(`/api/projects/templates/${one.id}`); setTemplates(data); setChosen(data[0] ? String(data[0].id) : ''); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <div className="mb-4 space-y-2 border-b border-life-100 pb-4 dark:border-life-700" data-from-template>
      <Field label={t('Start from a template')}>
        <select value={chosen} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
          {templates.map((x) => <option key={x.id} value={String(x.id)}>{x.name}</option>)}
        </select>
      </Field>
      {one && <p className="text-xs text-gray-500 dark:text-life-300">{t('Steps: {steps} · Uses: {uses}', { steps: one.steps.length, uses: one.uses.length })}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={drop} className={quietButtonClass}>{t('Delete template')}</button>
        <button type="button" onClick={start} className={buttonClass}>{t('Start')}</button>
      </div>
    </div>
  );
}

function ProjectForm({ project, activities, onDone }) {
  const offered = useProjectKinds();
  const [form, setForm] = useState({ name: project.name || '', activity: project.activity || '', status: project.status || 'idea', due_on: project.due_on || '', notes: project.notes || '' });
  const [tags, setTags] = useState(project.tag_list || []);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: form.name, activity: form.activity || null, status: form.status, due_on: form.due_on || null, notes: form.notes || null };
    try { const { data } = project.id ? await axios.put(`/api/projects/${project.id}`, body) : await axios.post('/api/projects', body); data.tag_list = await saveTags('project', data.id, tags); onDone(data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('What it is *')}><input required autoFocus={!project.id} value={form.name} onChange={set('name')} placeholder={t('e.g. {example}', { example: hintsFor(form.activity).project })} className={inputClass} /></Field>
      {!project.id && <p className="-mt-1 text-xs text-gray-500 dark:text-life-300">{t('Only the name is needed. Add details later.')}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('What kind of project')}><input list="project-activities" value={form.activity} onChange={set('activity')} placeholder={t('Sewing, Woodworking, Home repair…')} className={inputClass} /></Field>
        <Field label={t("Where it's at")}>
          <select value={form.status} onChange={set('status')} className={inputClass}>{STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        </Field>
      </div>
      <datalist id="project-activities">{kindChoices(activities, offered).map((a) => <option key={a} value={a} />)}</datalist>
      <Field label={t('Wanted by')}><input type="date" value={form.due_on} onChange={set('due_on')} className={inputClass} /></Field>
      <Field label={t('Notes')}><textarea rows={4} value={form.notes} onChange={set('notes')} placeholder={hintsFor(form.activity).notes} className={inputClass} /></Field>
      <TagPicker value={tags} onChange={setTags} />
      {form.status === 'done' && project.status !== 'done' && <p className="text-xs text-gray-500 dark:text-life-300">{t("Finishing takes what it hadn't used yet out of your things.")}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>{t('Save')}</button></div>
    </form>
  );
}

/** One project: what it uses and what it's short of, the days it was worked on, and its notes. */
export function ProjectPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(undefined);
  const [items, setItems] = useState([]);
  const [activities, setActivities] = useState([]);
  const [modal, setModal] = useState(null);
  const [message, setMessage] = useState('');
  const load = useCallback(() => {
    axios.get(`/api/projects/${id}`).then(({ data }) => setProject(data)).catch(() => setProject(null));
    axios.get('/api/things/items').then(({ data }) => setItems(data)).catch(() => {});
    axios.get('/api/projects/activities').then(({ data }) => setActivities(data)).catch(() => {});
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (project === undefined) return null;
  if (project === null) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That project isn't here anymore. It may have been deleted.")} <Link to="/projects" className="underline">{t('All projects')}</Link></p>;

  const open = !['done', 'dropped'].includes(project.status);
  // The things that are for this project's activity, and where each is.
  const doing = project.activity?.trim().toLowerCase();
  const gear = doing ? items.filter((thing) => (thing.activities || []).some((a) => a.toLowerCase() === doing)) : [];
  const byHand = (names) => (names?.length ? t("Finished. Check these by hand, they couldn't be taken out of your things: {names}.", { names: names.join(', ') }) : '');
  const saved = (data) => { setProject(data); setModal(null); setMessage(byHand(data.check_by_hand)); axios.get('/api/things/items').then(({ data: d }) => setItems(d)).catch(() => {}); };
  const setStatus = async (status) => {
    try {
      saved((await axios.put(`/api/projects/${id}`, { name: project.name, activity: project.activity, status, due_on: project.due_on, notes: project.notes })).data);
    } catch (err) { setMessage(errorMessage(err, t("Couldn't save"))); }
  };
  const use = async (line) => {
    try {
      const { data } = await axios.post(`/api/projects/lines/${line.id}/use`);
      saved(data);
      if (!data.taken) setMessage(t("{label} is marked as used, but couldn't be taken out of your things. Change its amount there by hand.", { label: line.label }));
    } catch (err) { setMessage(errorMessage(err, t("Couldn't save"))); }
  };
  const keepTemplate = async () => {
    try {
      await axios.post(`/api/projects/${id}/template`, {});
      setMessage(t('Saved as a template. Start a new project from it with + New project.'));
    } catch (err) { setMessage(errorMessage(err, t("Couldn't save"))); }
  };
  const removeLine = async (line) => { saved((await axios.delete(`/api/projects/lines/${line.id}`)).data); };
  const removeSession = async (s) => { await axios.delete(`/api/projects/sessions/${s.id}`).catch(() => {}); load(); };
  const remove = async () => {
    if (!window.confirm(t('Remove {name}? What it had set aside is free again.', { name: project.name }))) return;
    await axios.delete(`/api/projects/${id}`).catch(() => {});
    navigate('/projects');
  };

  return (
    <div className="space-y-4">
      <div>
        <Link to="/projects" className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">← {t('Projects')}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-semibold text-life-800 dark:text-life-50">{project.name}</h1>
          <select value={project.status} onChange={(e) => setStatus(e.target.value)} aria-label={t("Where it's at")} className={inputClass.replace('w-full', 'w-auto')}>
            {STATUSES.map(([sid, label]) => <option key={sid} value={sid}>{label}</option>)}
          </select>
          {open && <FirstStep key={`${project.next_step?.id ?? 0}-${project.steps_done}`} kind="project" id={project.id} onChanged={load} />}
          <button type="button" onClick={() => setModal('edit')} className={quietButtonClass}>{t('Edit')}</button>
          {(project.steps.length > 0 || project.lines.length > 0) && <button type="button" onClick={keepTemplate} className={quietButtonClass} data-save-template>{t('Save as template')}</button>}
        </div>
        <p className="text-sm text-gray-500 dark:text-life-300">
          {[saidStarter(project.activity), project.due_on && t('wanted by {day}', { day: shortDay(project.due_on) }), project.started_on && t('started {day}', { day: shortDay(project.started_on) }), project.finished_on && t('finished {day}', { day: shortDay(project.finished_on) }),
            project.minutes > 0 && t('{time} so far', { time: minutesText(project.minutes) })].filter(Boolean).join(' · ') || statusName(project.status)}
        </p>
      </div>
      {project.cover_picture && <Picture src={pictureAddress(project.cover_picture)} alt={t('The finished {name}', { name: project.name })} data-testid="project-cover" className="max-h-64 w-full rounded-2xl object-cover" />}
      <ProjectPictures project={project} onChanged={setProject} />
      {message && <p className="rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{message}</p>}

      <Steps project={project} onChanged={setProject} />
      <UpkeepJob project={project} onChanged={saved} onSaid={setMessage} />

      <div className="grid gap-3 md:grid-cols-2">
        <section className={cardClass}>
          <div className="mb-1 flex items-center gap-2">
            <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{t('What it uses')}</h2>
            <button type="button" onClick={() => setModal('line')} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add')}</button>
          </div>
          {project.lines.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-life-200">{t('Nothing yet. Add fabric with an amount to set it aside, or a pattern with no amount just to keep it with the project.')}</p>
          ) : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {project.lines.map((line) => (
                <li key={line.id} className="flex items-start gap-2 py-2">
                  <span className="flex-1">
                    <span className={`block text-sm ${line.used_on ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-life-50'}`}>{line.amount ? `${saidAmount(line.amount)} · ` : ''}{line.item_id ? <Link to={`/things/${line.item_id}`} className="hover:underline">{line.label}</Link> : line.label}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300">
                      <Dots parts={[line.used_on ? t('used {day}', { day: shortDay(line.used_on) }) : line.have === null ? (line.item_id === null && line.quantity === null ? null : t('not one of your things yet')) : t('you have {n}', { n: saidAmount(line.have) }),
                        line.place && <><Icon of="place" /> {line.place}</>, line.note]} />
                    </span>
                  </span>
                  {line.short > 0 && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('short {amount}', { amount: line.short_text })}</span>}
                  {open && !line.used_on && line.quantity !== null && line.item_id !== null && (
                    <button type="button" onClick={() => use(line)} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200" title={t('Take this amount out of your things')}>{t('Used it')}</button>
                  )}
                  <button type="button" onClick={() => removeLine(line)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Take {label} off the project', { label: line.label })}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Budget project={project} onChange={setProject} />
        <PlanGoal key={project.budget.saved ? 'goal' : 'none'} kind="project" id={project.id} onlyWithGoal />

        <section className={cardClass}>
          <div className="mb-1 flex items-center gap-2">
            <h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{t('Time on it')}</h2>
            <button type="button" onClick={() => setModal('session')} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add')}</button>
          </div>
          {project.sessions.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-life-200">{t('No time logged. Add a day you worked on it, and what you watched or listened to while you did.')}</p>
          ) : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {project.sessions.map((s) => (
                <li key={s.id} className="flex items-start gap-2 py-2">
                  <span className="flex-1">
                    <span className="block text-sm text-gray-800 dark:text-life-50">{shortDay(s.day)}{s.minutes != null ? ` · ${minutesText(s.minutes)}` : ''}</span>
                    {s.note && <span className="block text-xs text-gray-500 dark:text-life-300"><NoteText of={s.note} /></span>}
                    {s.media.length > 0 && (
                      <span className="block text-xs text-gray-500 dark:text-life-300">{rich(t('with {titles}'), { titles: s.media.map((m, i) => (
                        <span key={m.id}>{i > 0 && ', '}<Link to={`/media/${m.id}`} className="underline">{m.title}</Link></span>
                      )) })}</span>
                    )}
                  </span>
                  <button type="button" onClick={() => removeSession(s)} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Remove the time on {day}', { day: shortDay(s.day) })}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {gear.length > 0 && (
        <section className={cardClass} aria-label={t('Gear for {activity}', { activity: saidStarter(project.activity) })}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Your gear for {activity}', { activity: saidStarter(project.activity) })}</h2>
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {gear.map((thing) => (
              <li key={thing.id} className="py-1.5 text-sm">
                <Link to={`/things/${thing.id}`} className="flex min-h-11 items-baseline gap-2 hover:underline">
                  <Mark of={thing.icon} />
                  <span className="flex-1 text-gray-800 dark:text-life-50">{thing.name}</span>
                  <span className="text-xs text-gray-500 dark:text-life-300">{thing.place ? <><Icon of="place" /> {thing.place}</> : t('no place')}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {project.notes && (
        <section className={cardClass}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Notes')}</h2>
          <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-life-100"><NoteText of={project.notes} /></p>
        </section>
      )}
      <Story kind="project" id={project.id} fresh={project} />
      <p className="text-right"><button type="button" onClick={remove} className="text-xs text-red-600 hover:underline">{t('Remove this project')}</button></p>

      {modal === 'edit' && <Modal title={project.name} onClose={() => setModal(null)}><ProjectForm project={project} activities={activities} onDone={saved} /></Modal>}
      {modal === 'line' && <Modal title={t('What it uses')} onClose={() => setModal(null)}><LineForm projectId={project.id} kind={project.activity} items={items} onDone={saved} /></Modal>}
      {modal === 'session' && <Modal title={t('Time on it')} onClose={() => setModal(null)}><SessionForm projectId={project.id} kind={project.activity} onDone={saved} /></Modal>}
    </div>
  );
}

/**
 * The job planner: the upkeep job this project does (an oil change on the car). Finishing the job logs it there, with
 * the day and a reading such as the mileage, which sets when it is next due. A project can be saved as a template.
 */
function UpkeepJob({ project, onChanged, onSaid }) {
  const [jobs, setJobs] = useState(null);
  const [finishing, setFinishing] = useState(false);
  const [day, setDay] = useState(toDateInput(new Date()));
  const [reading, setReading] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/things/upkeep').then(({ data }) => setJobs(data.filter((j) => j.mine && j.kind === 'job'))).catch(() => setJobs([])); }, []);
  const open = !['done', 'dropped'].includes(project.status);
  const job = project.job;
  if (!job && (!open || !jobs || jobs.length === 0)) return null;
  const pick = async (e) => {
    setError('');
    try { onChanged((await axios.put(`/api/projects/${project.id}/job`, { job_id: e.target.value ? Number(e.target.value) : null })).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const finish = async (e) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    // "45,210" is how people write miles.
    const typed = reading.replace(/[,\s]/g, '');
    if (typed !== '' && !/^\d+(\.\d+)?$/.test(typed)) { setError(t('Type the reading as a number, like 45210.')); return; }
    setSaving(true);
    try {
      const { data } = await axios.post(`/api/projects/${project.id}/finish-job`, { day: day || null, reading: typed === '' ? null : Number(typed) });
      setFinishing(false);
      onChanged(data);
      if (!data.check_by_hand?.length) onSaid([t('Logged on {job}. It knows when it is next due.', { job: job.name }), data.to_buy?.length > 0 && t('Added to the grocery list: {names}.', { names: data.to_buy.join(', ') })].filter(Boolean).join(' '));
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); } finally { setSaving(false); }
  };
  return (
    <section className={cardClass} aria-label={t('Upkeep job')} data-upkeep-job>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Upkeep job')}</h2>
      {open ? (
        <>
          <p className="text-sm text-gray-500 dark:text-life-200">{t('Pick the upkeep job this is for. Finishing it logs it there.')}</p>
          <Field label={t('Done for')}>
            <select value={job ? String(job.id) : ''} onChange={pick} className={inputClass} data-job-pick>
              <option value="">{t('None')}</option>
              {job && !(jobs || []).some((j) => j.id === job.id) && <option value={String(job.id)}>{job.name}</option>}
              {(jobs || []).map((j) => <option key={j.id} value={String(j.id)}>{j.item ? `${j.name} · ${j.item.name}` : j.name}</option>)}
            </select>
          </Field>
          {job && <div className="mt-2 text-right"><button type="button" onClick={() => setFinishing(true)} className={buttonClass} data-finish-job>{t('Finish the job')}</button></div>}
        </>
      ) : (
        <p className="text-sm text-gray-700 dark:text-life-100">{t('Done for {job}.', { job: job.thing ? `${job.name} · ${job.thing}` : job.name })}</p>
      )}
      {error && !finishing && <p className="mt-1 text-sm text-red-600">{error}</p>}
      {finishing && (
        <Modal title={t('Finish the job')} onClose={() => setFinishing(false)}>
          <form onSubmit={finish} className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-life-200">{t('This logs it on {job} and sets when it is next due.', { job: job.name })}</p>
            <Field label={t('Day it was done')}><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={inputClass} /></Field>
            {job.reading_unit && (
              <Field label={t('Reading now ({unit})', { unit: job.reading_unit })}>
                <input inputMode="decimal" value={reading} onChange={(e) => setReading(e.target.value)} placeholder={t('e.g. {example}', { example: '45210' })} className={inputClass} data-job-reading />
              </Field>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="text-right"><button type="submit" disabled={saving} className={buttonClass}>{t('Log it and finish')}</button></div>
          </form>
        </Modal>
      )}
    </section>
  );
}

/** What there is to do, in order: a checklist, how far along it is, and what is next. */
function Steps({ project, onChanged }) {
  const [text, setText] = useState('');
  const [spec, setSpec] = useState('');
  const [editing, setEditing] = useState(null);
  const [words, setWords] = useState('');
  const [wordsSpec, setWordsSpec] = useState('');
  const [error, setError] = useState('');
  const steps = project.steps || [];
  const done = steps.filter((x) => x.done_on).length;
  const next = steps.find((x) => !x.done_on);
  const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const act = async (call) => {
    setError('');
    try { onChanged((await call()).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); return false; }
    return true;
  };
  const add = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await act(() => axios.post(`/api/projects/${project.id}/steps`, { text, spec: spec.trim() || null }))) { setText(''); setSpec(''); }
  };
  const rename = async (e) => {
    e.preventDefault();
    if (!words.trim()) return;
    if (await act(() => axios.put(`/api/projects/steps/${editing}`, { text: words, spec: wordsSpec.trim() || null }))) setEditing(null);
  };
  return (
    <section className={cardClass} aria-label={t('Steps')} data-steps>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Steps')}</h2>
      {steps.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-life-200">{t("Add the steps to see what's next.")}</p>
      ) : (
        <>
          <p className="text-sm text-gray-700 dark:text-life-100" data-steps-done>{t('{done} of {total} done', { done, total: steps.length })}</p>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-life-100 dark:bg-life-700" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('{done} of {total} done', { done, total: steps.length })}>
            <div className="h-full bg-life-600" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-sm text-gray-800 dark:text-life-50" data-next-step>{next ? <><span className="font-medium">{t('Next:')}</span> {next.text}</> : t('All the steps are done.')}</p>
          <ul className="mt-1 divide-y divide-life-50 dark:divide-life-700">
            {steps.map((step, n) => (
              <li key={step.id} className="flex items-center gap-1 py-1" data-step>
                <input type="checkbox" checked={Boolean(step.done_on)} onChange={(e) => act(() => axios.put(`/api/projects/steps/${step.id}`, { done: e.target.checked }))}
                  aria-label={t('Done: {step}', { step: step.text })} className="h-6 w-6 flex-none accent-life-600" style={{ margin: '10px' }} />
                {editing === step.id ? (
                  <form onSubmit={rename} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <input autoFocus value={words} onChange={(e) => setWords(e.target.value)} aria-label={t('The step')} className={`${inputClass} min-w-[10rem] flex-1`} />
                    <input value={wordsSpec} onChange={(e) => setWordsSpec(e.target.value)} maxLength={120} aria-label={t('Spec')} placeholder={t('Spec')} className={`${inputClass} !w-28`} />
                    <button type="submit" className={quietButtonClass}>{t('Save')}</button>
                  </form>
                ) : (
                  <button type="button" onClick={() => { setEditing(step.id); setWords(step.text); setWordsSpec(step.spec || ''); }} title={t('Change this step')}
                    className={`min-h-11 min-w-0 flex-1 text-left text-sm [overflow-wrap:anywhere] ${step.done_on ? 'text-gray-400 line-through' : 'text-gray-800 dark:text-life-50'}`}>
                    {step.text}{step.spec && <span className="ml-2 whitespace-nowrap rounded bg-life-50 px-1.5 text-xs font-medium text-life-700 dark:bg-life-700 dark:text-life-100" data-step-spec>{step.spec}</span>}
                  </button>
                )}
                <button type="button" disabled={n === 0} onClick={() => act(() => axios.post(`/api/projects/steps/${step.id}/move`, { direction: 'up' }))} aria-label={t('Move {step} up', { step: step.text })} className={`${quietButtonClass} min-w-11 px-0`}>↑</button>
                <button type="button" disabled={n === steps.length - 1} onClick={() => act(() => axios.post(`/api/projects/steps/${step.id}/move`, { direction: 'down' }))} aria-label={t('Move {step} down', { step: step.text })} className={`${quietButtonClass} min-w-11 px-0`}>↓</button>
                <button type="button" onClick={() => act(() => axios.delete(`/api/projects/steps/${step.id}`))} aria-label={t('Take {step} off the list', { step: step.text })} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600">✕</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <form onSubmit={add} className="mt-2 flex flex-wrap items-center gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label={t('A new step')} placeholder={t('A new step')} className={`${inputClass} min-w-[10rem] flex-1`} />
        <input value={spec} onChange={(e) => setSpec(e.target.value)} maxLength={120} aria-label={t('Spec, if it has one')} placeholder={t('Spec')} className={`${inputClass} !w-28`} />
        <button type="submit" className={buttonClass}>{t('Add')}</button>
      </form>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </section>
  );
}

function LineForm({ projectId, kind, items, onDone }) {
  const hints = hintsFor(kind);
  const [form, setForm] = useState({ item_id: items[0] ? String(items[0].id) : '', label: '', quantity: '', unit: '', note: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const item = items.find((i) => String(i.id) === form.item_id);
  const kinds = [...new Set(items.map((i) => i.kind))];
  const submit = async (e) => {
    e.preventDefault();
    const body = { item_id: item ? item.id : null, label: item ? null : form.label, quantity: form.quantity === '' ? null : Number(form.quantity), unit: form.unit || null, note: form.note || null };
    try { onDone((await axios.post(`/api/projects/${projectId}/lines`, body)).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Which of your things')}>
        <select value={form.item_id} onChange={set('item_id')} className={inputClass}>
          {kinds.map((kind) => (
            <optgroup key={kind} label={saidStarter(kind)}>
              {items.filter((i) => i.kind === kind).map((i) => <option key={i.id} value={i.id}>{i.free != null ? t('{name} ({amount} free)', { name: i.name, amount: `${i.free}${i.unit ? ` ${i.unit}` : ''}` }) : t('{name} (some)', { name: i.name })}</option>)}
            </optgroup>
          ))}
          <option value="">{t("Something I don't have yet")}</option>
        </select>
      </Field>
      {!item && <Field label={t('What it is *')}><input required value={form.label} onChange={set('label')} placeholder={t('e.g. {example}', { example: hints.uses })} className={inputClass} /></Field>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('How much it needs')}><input type="number" min="0" step="any" value={form.quantity} onChange={set('quantity')} className={inputClass} /></Field>
        <Field label={t('Unit')}><input value={form.unit} onChange={set('unit')} placeholder={item?.unit || ''} className={inputClass} /></Field>
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">{t("With an amount, that much is set aside for this project once it's planned. Leave it empty for something only used, not used up: a pattern, a tool.")}</p>
      <Field label={t('A note')}><input value={form.note} onChange={set('note')} placeholder={hints.usesNote} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>{t('Add')}</button></div>
    </form>
  );
}

function SessionForm({ projectId, kind, onDone }) {
  const [form, setForm] = useState({ day: toDateInput(new Date()), hours: '', minutes: '', note: '' });
  const [error, setError] = useState('');
  // What kept the session company, from the collection: found by typing, checked to add.
  const [titles, setTitles] = useState([]);
  const [chosen, setChosen] = useState([]);
  const [find, setFind] = useState('');
  useEffect(() => { axios.get('/api/media').then(({ data }) => setTitles(data)).catch(() => {}); }, []);
  const word = find.trim().toLowerCase();
  const offered = word ? titles.filter((m) => !chosen.includes(m.id) && [m.title, m.creator].some((v) => String(v ?? '').toLowerCase().includes(word))).slice(0, 6) : [];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const total = form.hours === '' && form.minutes === '' ? null : Math.round(Number(form.hours || 0) * 60 + Number(form.minutes || 0));
    try { onDone((await axios.post(`/api/projects/${projectId}/sessions`, { day: form.day, minutes: total, note: form.note || null, media_ids: chosen })).data); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('Day *')}><input required type="date" value={form.day} onChange={set('day')} className={inputClass} /></Field>
        <Field label={t('Hours')}><input type="number" min="0" step="any" value={form.hours} onChange={set('hours')} className={inputClass} /></Field>
        <Field label={t('Minutes')}><input type="number" min="0" step="1" value={form.minutes} onChange={set('minutes')} className={inputClass} /></Field>
      </div>
      <Field label={t('What you did')}><input value={form.note} onChange={set('note')} placeholder={hintsFor(kind).did} className={inputClass} /></Field>
      {titles.length > 0 && (
        <div className="space-y-1">
          <Field label={t('Watched or listened to meanwhile, from your collection')}><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Type a title')} className={inputClass} /></Field>
          {offered.map((m) => (
            <button key={m.id} type="button" onClick={() => { setChosen([...chosen, m.id]); setFind(''); }} className="mr-1 rounded-full bg-card px-3 py-1 text-sm text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700">+ {m.title}{m.year ? ` (${m.year})` : ''}</button>
          ))}
          {chosen.map((id) => {
            const m = titles.find((title) => title.id === id);
            return <button key={id} type="button" onClick={() => setChosen(chosen.filter((c) => c !== id))} className="mr-1 rounded-full bg-life-600 px-3 py-1 text-sm text-white" aria-label={t('Take off {title}', { title: m?.title })}>{m?.title} ✕</button>;
          })}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-right"><button type="submit" className={buttonClass}>{t('Add')}</button></div>
    </form>
  );
}

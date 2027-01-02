import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import axios from 'axios';
import { onApple, onDevice } from '../where';
import CookingView from '../components/CookingView';
import { withoutNumber } from '../cookShape';
import Picture from '../components/Picture';
import RecipeFile from '../components/RecipeFile';
import MealBoardPaste from '../components/MealBoardPaste';
import RecipeBook from '../components/RecipeBook';
import RecipeCooked from '../components/RecipeCooked';
import NutritionBox from '../components/NutritionBox';
import { shrink } from '../components/shrink';
import { BulkBar, PickBox, SelectButton, TagChips, TagFilter, TagPicker, saveTags, useSelecting } from '../components/tags';
import { RecipePrep } from '../components/PrepSteps';
import { PrintMenu, printSoon } from '../print/PrintFrame';
import RecipeSheets from '../print/RecipeSheets';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, minutesText, toDateInput, MoreTools } from '../components/ui';
import { searchNow } from '../browserDemo.js';
import AiBadge from '../components/AiBadge';
import { visibleAi } from '../components/useAi';
import { StarBadges, StarButtons, StarMark } from '../components/RecipeStars';
import { useSignInKind } from '../components/signInKind';
import { LineFlags, RecipeMark, useFlaggedRecipes, useRecipeFlags } from '../components/Allergies';
import { plural, t, said } from '../lang.js';
import { rich } from '../components/Rich';
import { SendCardButton } from '../components/SendCard';
import { photoHandoff } from '../photoHandoff';
import { publicAddress, recipeShared } from '../recipeShared';
import { PhotoKindLine } from '../components/PhotoChoice';
import { FullNote, NeedUnlock, PaidInline, RecipesLeftLine, accessChanged, useFeatureGate, useRecipeRoom } from '../components/PaidGate';
import NoteText from '../components/NoteText';
import { noteParts } from '../noteLinks.js';

/** Where a recipe's picture is asked for; the version makes a changed picture show at once instead of the one remembered. */
const photoAddress = (r) => `/api/kitchen/recipes/${r.id}/photo?v=${encodeURIComponent(r.photo_added_at || '')}`;

/** Stars as words: 4.5 is "4.5 of 5". No pictures of stars. */
const STAR_CHOICES = [...Array(10)].map((_, i) => (i + 1) / 2);
const ratingWords = (n) => t('{n} of 5', { n });

/** Where a recipe is from. A web address becomes a link that shows just the site's name; other words stay as written. */
function RecipeSource({ of }) {
  return noteParts(of).map((part, i) => (part.href
    ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" data-recipe-source className="inline-flex min-h-11 items-center text-life-600 underline dark:text-life-200">{new URL(part.href).hostname.replace(/^www\./, '')}</a>
    : <span key={i}>{part.text}</span>));
}

/** The recipe box: search, tags, add, paste in, export. */
export default function Recipes() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  // Only the recipes with a star on them: the household's go-tos and the person's own.
  const [starred, setStarred] = useState(false);
  // The Starred toggle shows only once a recipe has a star (or while it is on).
  const [anyStar, setAnyStar] = useState(false);
  // With an allergen watched: mark the recipes that hold a watched word, and offer to hide them.
  const flagged = useFlaggedRecipes();
  const [hideFlagged, setHideFlagged] = useState(false);
  const sel = useSelecting();
  const [modal, setModal] = useState(null);
  const navigate = useNavigate();
  // In the phone app, before the unlock: 25 free recipes. At the limit, adding and importing open the note, not a form.
  const room = useRecipeRoom();
  const shown = room.full && (modal === 'new' || modal === 'import') ? 'full' : modal;
  // A recipe photo picked in the Ask box opens "Import a recipe" on its photo reader (held in memory only, see photoHandoff.js).
  useEffect(() => {
    if (photoHandoff.has('recipe')) setModal('import');
    return photoHandoff.listen((kind) => { if (kind === 'recipe') setModal('import'); });
  }, []);
  // A recipe shared from another app (device/sharedIn.js) opens "Import a recipe" with it filled in. It waits while another
  // recipe is being written or looked over, so nothing unsaved is lost.
  const [shared, setShared] = useState(null);
  const busy = Boolean(modal) && modal !== 'import';
  useEffect(() => {
    const look = () => { if (!busy && recipeShared.has()) { setShared({ ...recipeShared.take(), at: Date.now() }); setModal('import'); } };
    look();
    return recipeShared.listen(look);
  }, [busy]);
  const closeImport = () => { setShared(null); setModal(null); recipeShared.next(); };
  // With more shared recipes waiting, saving or closing one brings up the next.
  const after = (to) => { if (recipeShared.waiting() === 0) { navigate(to); return; } closeImport(); load(); };
  const load = useCallback(() => {
    axios.get('/api/kitchen/recipes', { params: { q: q || undefined, tag: tag || undefined, starred: starred ? 1 : undefined } }).then(({ data }) => {
      setRows(data);
      accessChanged();
      const some = data.some((r) => r.go_to || r.starred);
      if (some) setAnyStar(true); else if (!q && !tag && !starred) setAnyStar(false);
    }).catch(() => setRows([]));
  }, [q, tag, starred]);
  useEffect(() => { const wait = setTimeout(load, 200); return () => clearTimeout(wait); }, [load]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Recipes')}</h1>
        <button type="button" onClick={() => setModal('new')} className={buttonClass}>{t('+ New recipe')}</button>
      </div>
      <RecipesLeftLine room={room} />
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Find a recipe or an ingredient')} aria-label={t('Search recipes')} className={`${inputClass} max-w-sm`} />
        {(anyStar || starred) && <button type="button" aria-pressed={starred} onClick={() => setStarred((on) => !on)} data-starred-filter
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${starred ? 'border-life-600 bg-life-100 text-life-800 dark:border-life-300 dark:bg-life-700 dark:text-life-50' : 'border-life-200 text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-800'}`}>
          <StarMark filled={starred} size={18} /> {starred ? t('Starred: on') : t('Starred: off')}
        </button>}
        <MoreTools startOpen={Boolean(tag) || sel.on}>
          <button type="button" onClick={() => setModal('import')} className={`${quietButtonClass} min-h-[44px]`}>{t('Import one')}</button>
          <TagFilter kind="recipe" value={tag} onChange={setTag} />
          {flagged.on && <button type="button" aria-pressed={hideFlagged} onClick={() => setHideFlagged((on) => !on)} className={`${quietButtonClass} min-h-[44px]`} data-allergy-hide>{hideFlagged ? t('Hide ones with a watched word found: on') : t('Hide ones with a watched word found: off')}</button>}
          {rows && rows.length > 0 && <SelectButton sel={sel} />}
        </MoreTools>
      </div>
      <BulkBar sel={sel} kind="recipe" list={(rows || []).map((r) => r.id)} noun="recipes" onDone={load} />
      {rows && rows.length === 0 ? (
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>
          {starred && !q && !tag ? t('No starred recipes yet. Open a recipe and use Go-to for the household or Star for me to star it.') : q || tag || starred ? t('Nothing matches.') : t('No recipes yet. Add one, or paste one in from anywhere: it’s kept exactly as written.')}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(rows || []).filter((r) => !(hideFlagged && flagged.ids.includes(r.id))).map((r) => (
            <li key={r.id}>
              <div className={`${cardClass} flex h-full flex-col gap-2 hover:ring-life-300`}>
              <div className="flex gap-2">
              <PickBox sel={sel} id={r.id} name={r.title} />
              <Link to={`/recipes/${r.id}`} className="flex min-h-11 min-w-0 flex-1 gap-3">
                {r.has_photo && (
                  <Picture src={photoAddress(r)} alt={r.title} loading="lazy" decoding="async" className="h-16 w-16 shrink-0 rounded-lg bg-life-50 object-cover dark:bg-life-700" />
                )}
                <span className="block min-w-0 flex-1">
                  <span className="block font-medium text-life-800 dark:text-life-50">{r.title}</span>
                  <span className="block text-xs text-gray-500 dark:text-life-200">
                    {[r.servings && t('serves {n}', { n: r.servings }),(r.prep_minutes || r.cook_minutes) && minutesText((r.prep_minutes || 0) + (r.cook_minutes || 0))].filter(Boolean).join(' · ')}
                  </span>
                  <StarBadges recipe={r} className="mt-1" />
                  {flagged.ids.includes(r.id) && <span className="mt-1 block"><RecipeMark /></span>}
                  {r.description && <span className="mt-1 block line-clamp-2 text-sm text-gray-600 dark:text-life-100">{r.description}</span>}
                </span>
              </Link>
              </div>
              <TagChips tags={r.tag_list} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {shown === 'full' && (
        <Modal title={t('Free recipes')} onClose={closeImport}><FullNote free={room.free} price={room.price} /></Modal>
      )}
      {shown === 'new' && (
        <Modal title={t('New recipe')} onClose={() => setModal(null)} wide>
          <RecipeForm onSaved={(r) => navigate(`/recipes/${r.id}`)} />
        </Modal>
      )}
      {shown === 'import' && (
        <Modal title={t('Import a recipe')} onClose={closeImport} wide>
          <BringIn key={shared?.at ?? 0} shared={shared} onDraft={(draft) => { setShared(null); setModal({ draft }); }} onDone={(made) => (made.length === 1 ? after(`/recipes/${made[0].id}`) : (closeImport(), load()))} />
        </Modal>
      )}
      {modal?.draft && (
        <Modal title={t('Look it over, then save')} onClose={closeImport} wide>
          <p className="mb-3 rounded-lg bg-honey-100 px-3 py-2 text-sm text-honey-700">{t('This is what was read. Nothing is saved until you press Save, so fix anything that came out wrong.')}</p>
          {recipeShared.waiting() > 0 && <p className="mb-3 text-sm text-gray-600 dark:text-life-100" data-shared-waiting>{plural(recipeShared.waiting(), '{n} more shared recipe comes up after this one.', '{n} more shared recipes come up after this one.')}</p>}
          <RecipeForm draft={modal.draft} onSaved={(r) => after(`/recipes/${r.id}`)} />
        </Modal>
      )}
    </div>
  );
}

const WAYS = [['web', t('From a website')], ['photo', t('From a photo or a book')], ['text', t('Paste the text')], ['file', t('Many, from another app')], ['mealboard', t('From MealBoard')]];
// Offered only on a Life Is you host, once a person in charge has turned it on in Settings (the server refuses it otherwise).
const BOOK_WAY = ['book', t('From an epub book')];

/** A recipe from somewhere else: a web page, a photo of a page or a card, or text pasted in. */
function BringIn({ shared = null, onDraft, onDone }) {
  const [way, setWay] = useState(() => (shared?.text ? 'text' : photoHandoff.has('recipe') && !shared ? 'photo' : 'web'));
  const [bookOn, setBookOn] = useState(false);
  const gate = useFeatureGate();
  useEffect(() => photoHandoff.listen((kind) => { if (kind === 'recipe') setWay('photo'); }), []);
  useEffect(() => { if (!onDevice()) axios.get('/api/kitchen/book-import').then(({ data }) => setBookOn(Boolean(data.available && data.on))).catch(() => {}); }, []);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Where the recipe is')}>
        {(bookOn ? [...WAYS, BOOK_WAY] : WAYS).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setWay(key)} aria-pressed={way === key}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-1 text-sm ${way === key ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{label}</button>
        ))}
      </div>
      {way === 'web' && <FromWeb shared={shared?.url} page={shared?.page} onDraft={onDraft} />}
      {way === 'photo' && (gate.ended ? <PaidInline feature={t('Importing from a photo or a book page')} price={gate.price} /> : <FromPhoto onDraft={onDraft} />)}
      {way === 'text' && <ImportForm shared={shared?.text} onDone={onDone} />}
      {way === 'file' && <RecipeFile onDone={() => onDone([])} />}
      {way === 'mealboard' && <MealBoardPaste onDone={() => onDone([])} />}
      {way === 'book' && bookOn && <RecipeBook onDone={() => onDone([])} />}
    </div>
  );
}

// `page` is the recipe Safari read from the page that was open when it was shared (iPhone and iPad), for that address only.
function FromWeb({ shared = '', page = '', onDraft }) {
  const [url, setUrl] = useState(shared);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [about, setAbout] = useState(null);
  useEffect(() => { axios.get('/api/kitchen/recipes/from-web').then(({ data }) => setAbout(data)).catch(() => {}); }, []);
  const read = async () => {
    setBusy(true); setError('');
    try { onDraft((await axios.post('/api/kitchen/recipes/from-web', { url, page: url === shared && page ? page : undefined })).data); } catch (err) { setError(errorMessage(err, t("Couldn't read that page"))); }
    setBusy(false);
  };
  const submit = (e) => { e.preventDefault(); read(); };
  // A page shared to Life Is is read at once: sharing it was the asking. An address at home waits for a tap (recipeShared.js).
  const begun = useRef(false);
  useEffect(() => { if (shared && !begun.current && publicAddress(shared)) { begun.current = true; read(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (about && !about.available && !page) return <p className="text-sm text-gray-600 dark:text-life-100">{t('This copy of Life Is isn\'t set up to reach outside, so it can\'t fetch a page. Copy the recipe\'s text from the page and use "Paste the text".')}</p>;
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t("The recipe's web address")}><input required type="url" inputMode="url" autoFocus={!shared} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={inputClass} /></Field>
      {about && <p className="text-xs text-gray-500 dark:text-life-300"><span className="font-medium">{t('What this does:')}</span> {said(about.service.sends)}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {error && onApple() && !page && <p className="text-sm text-gray-600 dark:text-life-100" data-try-safari>{t('You can also open the page in Safari, tap Share, then Life Is. It reads the recipe from the page you have open.')}</p>}
      <div className="flex justify-end"><button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Reading the page…') : t('Read it')}</button></div>
    </form>
  );
}

function FromPhoto({ onDraft }) {
  const [text, setText] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  // Handwriting: a model you chose in Settings can copy it out. Offered only when one is turned on at an address.
  const [helper, setHelper] = useState(null);
  useEffect(() => { axios.get('/api/assistant').then(({ data }) => setHelper(visibleAi(data))).catch(() => {}); }, []);
  const canWrite = helper?.enabled && helper.source === 'address';
  const [source, setSource] = useState(null);         // how a photo from the Ask box was read: { file, words, by, chosen }
  const [last, setLast] = useState([]);               // the photo or photos just given, so "It's handwritten" can use them again (memory only)
  const readHandwritten = async (files) => {
    setError('');
    try {
      const { photoForModel } = await import('../components/readPhoto');
      let page = 0;
      for (const file of files) {
        page += 1;
        setProgress(files.length > 1 ? t('The model is reading page {page} of {total}… this can take a minute.', { page, total: files.length }) : t('The model is reading… this can take a minute.'));
        const { data } = await axios.post('/api/assistant/read-recipe', await photoForModel(file));
        setText((before) => [before, data.text].filter((part) => part && part.trim()).join('\n\n'));
      }
    } catch (err) {
      // No answer from Life Is at all means the photo never left: it couldn't be opened here.
      setError(err?.response ? errorMessage(err, t("The model couldn't read that photo.")) : t("That file couldn't be opened as a photo. Try a JPEG or PNG."));
    }
    setProgress(null);
  };
  const handwritten = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length > 0) { setSource(null); setLast(files); readHandwritten(files); }
  };
  const readLocal = async (files) => {
    setLast(files);
    setError(''); setProgress(t('Getting ready…'));
    try {
      const { readPhotos } = await import('../components/readPhoto');
      const read = await readPhotos(files, setProgress);
      if (!read.trim()) setError(t("No words could be read from that. A sharper photo, straight on and in good light, reads best."));
      setText((before) => [before, read].filter((part) => part && part.trim()).join('\n\n'));
    } catch (problem) {
      console.error(problem);
      setError(t("The photo couldn't be read on this device."));
    }
    setProgress(null);
  };
  const picked = (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length > 0) { setSource(null); readLocal(files); }
  };
  // A recipe photo handed over from the Ask box is read here, on this device, as soon as this opens (or at once if it is already open).
  useEffect(() => {
    const receive = () => {
      const got = photoHandoff.take('recipe');
      if (!got) return;
      setSource(got);
      // With the words already read (on this device, or by the person's AI), nothing is read twice: they go straight into the box to check.
      if (got.words && got.words.trim()) { setLast([got.file]); setError(''); setText((before) => [before, got.words].filter((part) => part && part.trim()).join('\n\n')); } else readLocal([got.file]);
    };
    receive();
    return photoHandoff.listen((kind) => { if (kind === 'recipe') receive(); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const next = async () => {
    setError('');
    try { onDraft((await axios.post('/api/kitchen/recipes/read', { text })).data); } catch (err) { setError(errorMessage(err, t("Couldn't make a recipe of that"))); }
  };
  return (
    <div className="space-y-3">
      <PhotoKindLine kind="recipe" source={source} />
      {!source?.sent && <p className="text-sm text-gray-600 dark:text-life-100">
        {rich(t('Take a photo of a recipe card or a page in a book, or choose one you have. The words are read off it {here}: the photo is not sent anywhere and is not kept. Printed pages read well this way; handwriting needs the button below.'), { here: <span className="font-medium">{t('here on this device')}</span> })}
      </p>}
      <label className={`${quietButtonClass} inline-block cursor-pointer`}>
        {text ? t('Add another page') : t('Choose or take a photo')}
        <input type="file" accept="image/*" multiple onChange={picked} disabled={progress !== null} className="sr-only" aria-label={t('Choose or take a photo of a recipe')} />
      </label>
      {canWrite ? (
        <div className="space-y-1 rounded-lg bg-life-50 p-3 dark:bg-life-700">
          <div className="flex flex-wrap gap-2">
          <label className={`${quietButtonClass} flex-auto cursor-pointer sm:flex-none`}>
            <Icon of="handwritten" /> {t("It's handwritten")}
            <input type="file" accept="image/*" multiple onChange={handwritten} disabled={progress !== null} className="sr-only" aria-label={t('Choose or take a photo of a handwritten recipe')} />
          </label>
          {last.length > 0 && <button type="button" onClick={() => { setText(null); readHandwritten(last); }} disabled={progress !== null} className={`${quietButtonClass} flex-auto sm:flex-none`} data-handwritten-same>{t('Use the same photo')}</button>}
          </div>
          <p className="text-xs text-gray-600 dark:text-life-200">
            <AiBadge className="mr-1" />{' '}
            {rich(helper.model ? t('Handwriting is read by the AI model you chose in {settings} ({model}).', { model: helper.model }) : t('Handwriting is read by the AI model you chose in {settings}.'), { settings: <Link to="/settings#assistant" className="underline">{t('Settings')}</Link> })}
            {' '}{helper.local ? t("It is on your own computer or network, so the photo doesn't leave home.") : t('It is a cloud AI: the photo is sent to it, and nothing else is.')}
            {' '}{t('It copies out what is written; check it against the card before saving.')}
          </p>
        </div>
      ) : helper?.hidden ? null : (
        <p className="text-xs text-gray-500 dark:text-life-300">
          {rich(t('For handwriting, turn on the assistant in {settings} with a model that can look at pictures. Then a handwritten card can be read too.'), { settings: <Link to="/settings#assistant" className="underline">{t('Settings')}</Link> })}
        </p>
      )}
      {progress !== null && <p className="text-sm text-life-700 dark:text-life-200" role="status">{progress}</p>}
      {text !== null && (
        <>
          <Field label={t('What was read (fix anything obvious: the name first, then the ingredients, then the method)')}>
            <textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} font-mono text-xs`} />
          </Field>
          <div className="flex justify-end"><button type="button" onClick={next} disabled={!text.trim()} className={buttonClass}>{t('Make it a recipe')}</button></div>
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function ImportForm({ shared = '', onDone }) {
  const [text, setText] = useState(shared);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    try {
      const { data } = await axios.post('/api/kitchen/recipes/import', { text });
      onDone(data.recipes);
    } catch (err) {
      setError(errorMessage(err, t("Couldn't read that")));
      setLimit(onDevice() && err?.response?.status === 402);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-100">
        {t('Paste a recipe from anywhere: the name on the first line, then the ingredients and the method. Headings like "Ingredients" and "Method" help. Or paste the text of a recipe file from another app or a recipe website. Nothing is shortened or rewritten, and what you paste is kept alongside.')}
      </p>
      <textarea required rows={14} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} font-mono text-xs`} aria-label={t('Recipe text')} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {limit && <NeedUnlock />}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Import it')}</button></div>
    </form>
  );
}

/** A recipe being changed (`recipe`), a new one, or a new one started from what was read somewhere (`draft`). */
export function RecipeForm({ recipe, draft, onSaved }) {
  const from = recipe ?? draft;
  const [form, setForm] = useState({
    title: from?.title || '', description: from?.description || '', servings: from?.servings ?? '',
    prep_minutes: from?.prep_minutes ?? '', cook_minutes: from?.cook_minutes ?? '', source_url: from?.source_url || '',
    ingredients_text: from?.ingredients_text || '', steps_text: from?.steps_text || '', notes: from?.notes || '',
    rating: from?.rating ?? '', nutrition: from?.nutrition || '',
  });
  // What it came in with (a file, a page) is names with no tag behind them yet; each is found or made when the recipe is saved.
  const [tags, setTags] = useState(() => (from?.tag_list ?? (from?.tags || []).map((t) => ({ id: null, name: t, path: t }))));
  // What it's cooked in: each row is one of your things, or a name typed in.
  const [equipment, setEquipment] = useState(() => (recipe?.equipment || []).map((e) => ({ item_id: e.item_id ?? '', label: e.item_id ? '' : e.label, quantity: e.quantity, note: e.note || '' })));
  const [things, setThings] = useState([]);
  useEffect(() => { axios.get('/api/things/items').then(({ data }) => setThings(data)).catch(() => {}); }, []);
  const setRow = (i, change) => setEquipment(equipment.map((row, n) => (n === i ? { ...row, ...change } : row)));
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const num = (v) => (v === '' ? null : Number(v));
  const submit = async (e) => {
    e.preventDefault();
    // What was read is kept alongside, as it was, so a correction can always be checked against it.
    const body = { ...form, ...(draft?.original_text ? { original_text: draft.original_text } : {}), servings: num(form.servings), prep_minutes: num(form.prep_minutes), cook_minutes: num(form.cook_minutes),
      rating: num(form.rating), nutrition: form.nutrition.trim() ? form.nutrition : null,
      equipment: equipment.filter((row) => row.item_id !== '' || row.label.trim()).map((row) => ({
        item_id: row.item_id === '' ? null : Number(row.item_id), label: row.item_id === '' ? row.label : null,
        quantity: row.quantity === '' ? null : Number(row.quantity), note: row.note || null })) };
    try {
      const { data } = recipe ? await axios.put(`/api/kitchen/recipes/${recipe.id}`, body) : await axios.post('/api/kitchen/recipes', body);
      await saveTags('recipe', data.id, tags);
      onSaved(data);
    } catch (err) {
      // The form stays open with every word in it. At the free limit the way to unlock is right here.
      setError(errorMessage(err, t("Couldn't save")));
      setLimit(onDevice() && err?.response?.status === 402);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Name *')}><input required autoFocus={!recipe} value={form.title} onChange={set('title')} className={inputClass} /></Field>
      {!recipe && <p className="-mt-1 text-xs text-gray-500 dark:text-life-300">{t('Only the name is needed. Add details later.')}</p>}
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('Serves')}><input type="number" min="0.5" step="0.5" value={form.servings} onChange={set('servings')} className={inputClass} /></Field>
        <Field label={t('Prep (min)')}><input type="number" min="0" value={form.prep_minutes} onChange={set('prep_minutes')} className={inputClass} /></Field>
        <Field label={t('Cook (min)')}><input type="number" min="0" value={form.cook_minutes} onChange={set('cook_minutes')} className={inputClass} /></Field>
      </div>
      <Field label={t('About it')}><textarea rows={2} value={form.description} onChange={set('description')} className={inputClass} /></Field>
      <Field label={t('Ingredients: one a line. A line starting with # is a section, like # For the sauce')}>
        <textarea rows={10} value={form.ingredients_text} onChange={set('ingredients_text')} placeholder={t('# For the sauce\n2 tbsp olive oil\n1 onion, finely chopped')} className={`${inputClass} font-mono text-xs`} />
      </Field>
      <p className="-mt-1 text-xs text-gray-500 dark:text-life-300">{t('Any one of a few will do? Write the choices after a colon: 1 lb ground meat: ground turkey or ground beef')}</p>
      <Field label={t('Method: one step a paragraph (a blank line between steps). # starts a section')}>
        <textarea rows={12} value={form.steps_text} onChange={set('steps_text')} className={`${inputClass} text-sm`} />
      </Field>
      <div className="space-y-2">
        <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t("What it's cooked in: pans, dishes and tools, from your things or just by name")}</span>
        {equipment.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input type="number" min="1" step="1" value={row.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} aria-label={t('How many')} className={`${inputClass} !w-16`} />
            <select value={row.item_id} onChange={(e) => setRow(i, { item_id: e.target.value })} aria-label={t('Which of your things')} className={`${inputClass} !w-auto flex-1`}>
              <option value="">{t('Something not in my things…')}</option>
              {[...new Set(things.map((t) => t.kind))].map((kind) => (
                <optgroup key={kind} label={kind}>{things.filter((t) => t.kind === kind).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
              ))}
            </select>
            {row.item_id === '' && <input value={row.label} onChange={(e) => setRow(i, { label: e.target.value })} placeholder={t('e.g. 8x8 baking dish')} aria-label={t('What it is')} className={`${inputClass} !w-auto flex-1`} />}
            <input value={row.note} onChange={(e) => setRow(i, { note: e.target.value })} placeholder={t('note')} aria-label={t('A note')} className={`${inputClass} !w-28`} />
            <button type="button" onClick={() => setEquipment(equipment.filter((_, n) => n !== i))} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600" aria-label={t('Take this off')}>✕</button>
          </div>
        ))}
        <button type="button" onClick={() => setEquipment([...equipment, { item_id: things[0] ? String(things[0].id) : '', label: '', quantity: 1, note: '' }])} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add a pan, dish or tool')}</button>
      </div>
      <Field label={t('Notes')}><textarea rows={3} value={form.notes} onChange={set('notes')} className={inputClass} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Your rating')}>
          <select value={form.rating} onChange={set('rating')} className={`${inputClass} min-h-[44px]`}>
            <option value="">{t('None')}</option>
            {STAR_CHOICES.map((n) => <option key={n} value={n}>{ratingWords(n)}</option>)}
          </select>
        </Field>
      </div>
      <Field label={t('Nutrition')}><textarea rows={3} value={form.nutrition} onChange={set('nutrition')} placeholder={t('Calories 320, protein 12 g')} className={inputClass} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <TagPicker value={tags} onChange={setTags} />
        <Field label={t("Where it's from")}><input value={form.source_url} onChange={set('source_url')} placeholder={t('A link, a book, Grandma')} className={inputClass} /></Field>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {limit && <NeedUnlock />}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Save')}</button></div>
    </form>
  );
}

/** One recipe, exactly as written, with a servings scaler and "add to the week". */
export function RecipePage() {
  const { id } = useParams();
  const adult = useSignInKind() === 'adult';
  const navigate = useNavigate();
  const [r, setR] = useState(null);
  const [servings, setServings] = useState('');
  const [modal, setModal] = useState(null);
  const [missing, setMissing] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [pictureError, setPictureError] = useState('');
  const [cooking, setCooking] = useState(false);
  const [can, setCan] = useState(null);
  const gate = useFeatureGate();
  const allergy = useRecipeFlags(id);
  // On paper: the recipe page unless another way was chosen (?print=card opens the cards).
  const [way, setWay] = useState(() => { const w = new URLSearchParams(searchNow()).get('print'); return w === 'card' || w === 'page' ? w : null; });
  const stopCooking = useCallback(() => setCooking(false), []);
  const picker = useRef(null);
  const load = useCallback(() => {
    axios.get(`/api/kitchen/recipes/${id}`, { params: { servings: servings ? Number(servings) : undefined } })
      .then(({ data }) => setR(data)).catch(() => setMissing(true));
    axios.get(`/api/kitchen/recipes/${id}/can-make`).then(({ data }) => setCan(data)).catch(() => setCan(null));
  }, [id, servings]);
  useEffect(() => { load(); }, [load]);
  if (missing) return <p className="text-sm text-gray-500">{t("That recipe isn't here anymore. It may have been deleted.")} <Link to="/recipes" className="underline">{t('All recipes')}</Link></p>;
  if (!r) return null;
  const remove = async () => {
    if (!window.confirm(t('Delete "{title}"? It can\'t be brought back.', { title: r.title }))) return;
    await axios.delete(`/api/kitchen/recipes/${r.id}`).catch(() => {});
    navigate('/recipes');
  };
  const picture = async (file) => {
    if (!file) return;
    setPictureError('');
    try { await axios.put(`/api/kitchen/recipes/${r.id}/photo`, { data: await shrink(file) }); load(); } catch (err) {
      setPictureError(err?.response ? errorMessage(err, t("The picture couldn't be kept")) : t("That file couldn't be opened as a picture. Try a JPEG or PNG."));
    }
  };
  const removePicture = async () => {
    setPictureError('');
    try { await axios.delete(`/api/kitchen/recipes/${r.id}/photo`); load(); } catch (err) { setPictureError(errorMessage(err, t("The picture couldn't be removed"))); }
  };
  let stepNumber = 0;
  return (
    <>
    <RecipeSheets way={way ?? 'page'} recipe={r} servings={servings === '' ? r.servings : Number(servings)} photo={r.has_photo ? photoAddress(r) : null} />
    <article className="space-y-4 print:hidden">
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto">
          <Link to="/recipes" className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('← Recipes')}</Link>
          <h1 className="text-2xl font-semibold text-life-800 dark:text-life-50">{r.title}</h1>
          <p className="text-sm text-gray-500 [overflow-wrap:anywhere] dark:text-life-200">
            {[r.prep_minutes != null && t('prep {time}', { time: minutesText(r.prep_minutes) }), r.cook_minutes != null && t('cook {time}', { time: minutesText(r.cook_minutes) })].filter(Boolean).join(' · ')}
            {r.source_url && <>{(r.prep_minutes != null || r.cook_minutes != null) && ' · '}<RecipeSource of={r.source_url} /></>}
          </p>
          {r.rating != null && <p className="text-sm text-gray-600 dark:text-life-100" data-rating>{t('Rated {rating}', { rating: ratingWords(r.rating) })}</p>}
          {adult ? <div className="mt-2"><StarButtons recipe={r} onChange={() => load()} /></div> : <StarBadges recipe={r} className="mt-1" />}
        </div>
        <button type="button" onClick={() => setCooking(true)} className={`${buttonClass} w-full sm:w-auto`}>{t('Start cooking')}</button>
        <button type="button" onClick={() => setModal('plan')} className={`${quietButtonClass} flex-1 sm:flex-none`}>{t('Add to the week')}</button>
        <button type="button" onClick={() => setModal('edit')} className={quietButtonClass}>{t('Edit')}</button>
        <MoreTools startOpen={way !== null}>
          {!r.from_book && <SendCardButton card={{ kind: 'recipe', title: r.title, lines: r.ingredients.filter((l) => !l.is_heading).map((l) => l.text), steps: r.steps.filter((s) => !s.is_heading).map((s) => s.text) }} />}
          <PrintMenu inline ways={[['page', t('Recipe page (letter)')], ['card', t('Recipe card (4 x 6 inch)')]]} onPrint={gate.run(t('Printing recipes'), (id) => printSoon(setWay, id))}>
            <p className="text-sm text-gray-600 dark:text-life-100">
              {rich(t('{page}: the title, the picture, the ingredients beside the steps, and the notes. {card}: 4 x 6 inch cards, two to a letter sheet with cut lines, and a second card when it runs long. They are made here and go nowhere.'), { page: <b>{t('Recipe page')}</b>, card: <b>{t('Recipe card')}</b> })}
            </p>
          </PrintMenu>
        </MoreTools>
      </div>
      {r.description && <p className="whitespace-pre-wrap text-gray-700 dark:text-life-100"><NoteText of={r.description} /></p>}
      <div className="space-y-2" data-section="picture">
        {r.has_photo && <Picture src={photoAddress(r)} alt={r.title} loading="lazy" decoding="async" className="max-h-72 w-full rounded-xl bg-life-50 object-contain dark:bg-life-700 sm:max-w-md" />}
        <input ref={picker} type="file" accept="image/*" className="hidden" aria-label={t('Choose or take a picture of the recipe')} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; picture(file); }} />
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => picker.current?.click()} className={r.has_photo ? `${quietButtonClass} min-h-[44px]` : 'min-h-[44px] rounded-lg px-1 text-life-600 hover:underline dark:text-life-200'}>
            {r.has_photo ? t('Change the picture') : t('Add a picture')}
          </button>
          {r.has_photo && <button type="button" onClick={removePicture} className="min-h-[44px] rounded-lg px-3 text-gray-600 hover:underline dark:text-life-200">{t('Remove')}</button>}
        </div>
        {pictureError && <p className="text-sm text-red-600">{pictureError}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-[2fr_3fr]">
        <section className={cardClass}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Ingredients')}</h2>
            {r.servings && (
              <label className="flex items-center gap-1 text-xs text-gray-500 dark:text-life-200">{t('Serves')}
                <input type="number" min="0.5" step="0.5" value={servings === '' ? r.servings : servings} onChange={(e) => setServings(e.target.value)} className={`${inputClass} !w-16 !py-1`} />
                {servings !== '' && Number(servings) !== r.servings && <button type="button" onClick={() => setServings('')} className="underline">{t('reset')}</button>}
              </label>
            )}
          </div>
          <ul className="space-y-1 text-sm">
            {r.ingredients.map((l) => (l.is_heading
              ? <li key={l.id} className="pt-2 text-xs font-semibold text-life-600 first-letter:uppercase dark:text-life-300">{l.text}</li>
              : <li key={l.id} className="text-gray-800 dark:text-life-50">{l.text}{l.scaled && <span className="ml-2 rounded bg-honey-100 px-1.5 text-xs text-honey-700">{l.scaled}</span>}<LineFlags flags={allergy.flags[String(l.id)]} /></li>))}
          </ul>
          {!r.ingredients.some((l) => !l.is_heading) && <button type="button" onClick={() => setModal('edit')} data-prompt="ingredients" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add ingredients')}</button>}
          {can && can.total > 0 && (
            <p className="mt-2 text-xs text-gray-600 dark:text-life-200" data-can-make>
              {can.missing.length === 0 ? t('Your pantry has everything on this list.') : t('Your pantry has {have} of {total}. Missing: {missing}.', { have: can.have, total: can.total, missing: can.missing.join('; ') })}
            </p>
          )}
          {servings !== '' && Number(servings) !== r.servings && <p className="mt-2 text-xs text-gray-500 dark:text-life-300">{t('The highlighted amounts are for {servings}. The lines stay as written.', { servings })}</p>}
        </section>
        <section className={cardClass}>
          {r.equipment?.length > 0 && (
            <div className="mb-4">
              <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Cooked in')}</h2>
              <ul className="space-y-1 text-sm">
                {r.equipment.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-gray-800 dark:text-life-50">{e.quantity !== 1 ? `${e.quantity} × ` : ''}{e.label}</span>
                    {e.note && <span className="text-xs text-gray-500 dark:text-life-300"><NoteText of={e.note} /></span>}
                    {e.place && <span className="text-xs text-gray-500 dark:text-life-300"><Icon of="place" /> {e.place}</span>}
                    {e.have === null ? <span className="rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">{t('not in your things')}</span>
                      : e.have < e.quantity && <span className="rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('you have {n}', { n: e.have })}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <h2 className="mb-2 font-semibold text-life-800 dark:text-life-50">{t('Method')}</h2>
          {!r.steps.some((l) => !l.is_heading) && <button type="button" onClick={() => setModal('edit')} data-prompt="steps" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('+ Add steps')}</button>}
          <ol className="space-y-3">
            {r.steps.map((s) => (s.is_heading
              ? <li key={s.id} className="pt-1 text-xs font-semibold text-life-600 first-letter:uppercase dark:text-life-300">{s.text}</li>
              : (
                <li key={s.id} className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-life-100 text-xs font-semibold text-life-700 dark:bg-life-700 dark:text-life-100">{++stepNumber}</span>
                  <span className="whitespace-pre-wrap text-gray-800 dark:text-life-50">{withoutNumber(s.text)}</span>
                </li>
              )))}
          </ol>
        </section>
      </div>
      <RecipeCooked recipe={r} servings={servings === '' ? r.servings : Number(servings)} onChanged={load} />
      <RecipePrep recipeId={r.id} />
      <NutritionBox recipe={r} adult={adult} />
      {r.nutrition && <section className={cardClass} data-section="nutrition"><h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Nutrition')}</h2><p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-life-100">{r.nutrition}</p></section>}
      {r.notes && <section className={cardClass}><h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Notes')}</h2><p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-life-100"><NoteText of={r.notes} /></p></section>}
      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-life-300">
        {r.original_text && <button type="button" onClick={() => setShowOriginal(!showOriginal)} className="underline">{showOriginal ? t('Hide the original as it came in') : t('Show the original as it came in')}</button>}
        <button type="button" onClick={remove} className="ml-auto text-red-700 hover:underline dark:text-red-300">{t('Delete recipe')}</button>
      </div>
      {showOriginal && <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-life-50 p-3 text-xs text-gray-700 dark:bg-life-800 dark:text-life-100">{r.original_text}</pre>}
      {gate.note}
      {cooking && <CookingView starts={[{ recipeId: r.id, servings: servings === '' ? r.servings : Number(servings) }]} onDone={() => { stopCooking(); load(); }} />}
      {modal === 'edit' && (
        <Modal title={t('Edit {title}', { title: r.title })} onClose={() => setModal(null)} wide>
          <RecipeForm recipe={r} onSaved={() => { setModal(null); load(); }} />
        </Modal>
      )}
      {modal === 'plan' && (
        <Modal title={t('Add {title} to the week', { title: r.title })} onClose={() => setModal(null)}>
          <AddToWeek recipe={r} servings={servings === '' ? r.servings : Number(servings)} onDone={() => navigate('/week')} />
        </Modal>
      )}
    </article>
    </>
  );
}

function AddToWeek({ recipe, servings, onDone }) {
  const [form, setForm] = useState({ day: toDateInput(new Date()), meal: 'dinner', servings: servings || '' });
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await axios.post('/api/kitchen/plan', { ...form, recipe_id: recipe.id, servings: form.servings === '' ? null : Number(form.servings) });
      onDone();
    } catch (err) {
      setError(errorMessage(err, t("Couldn't add it")));
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Field label={t('Day')}><input type="date" required value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} className={inputClass} /></Field></div>
        <Field label={t('Meal')}>
          <select value={form.meal} onChange={(e) => setForm({ ...form, meal: e.target.value })} className={inputClass}>
            {['breakfast', 'lunch', 'dinner', 'snack'].map((m) => <option key={m} value={m}>{t(m[0].toUpperCase() + m.slice(1))}</option>)}
          </select>
        </Field>
        <Field label={t('Servings')}><input type="number" min="0.5" step="0.5" value={form.servings} onChange={(e) => setForm({ ...form, servings: e.target.value })} className={inputClass} /></Field>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Add')}</button></div>
    </form>
  );
}

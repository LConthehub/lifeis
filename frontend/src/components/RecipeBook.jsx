import { useState } from 'react';
import axios from 'axios';
import { Field, HowThisWorks, buttonClass, quietButtonClass, errorMessage, minutesText } from './ui';

const MOST_MB = 50;
const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The file as base64 text, read in pieces so a big book does not need one giant string at once. */
async function asBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** What will be saved for one recipe, as plain lines. */
function Preview({ recipe }) {
  const r = recipe.input;
  const facts = [r.servings && `Serves ${r.servings}`, r.prep_minutes != null && `prep ${minutesText(r.prep_minutes)}`, r.cook_minutes != null && `cook ${minutesText(r.cook_minutes)}`].filter(Boolean).join(' · ');
  return (
    <div className="space-y-2 text-sm text-gray-700 dark:text-life-100" data-preview>
      {facts && <p>{facts}</p>}
      {r.description && <p className="break-words">{r.description}</p>}
      <p className="text-xs font-medium text-gray-600 dark:text-life-200">Ingredients</p>
      <ul className="list-disc space-y-0.5 pl-5">{r.ingredients_text.split('\n').filter(Boolean).map((line, i) => <li key={i} className="break-words">{line.replace(/^#\s*/, '')}</li>)}</ul>
      <p className="text-xs font-medium text-gray-600 dark:text-life-200">Steps</p>
      <ol className="list-decimal space-y-1 pl-5">{r.steps_text.split(/\n\s*\n/).filter(Boolean).map((line, i) => <li key={i} className="break-words">{line.replace(/^#\s*/, '')}</li>)}</ol>
      {r.notes && <p className="break-words text-xs text-gray-600 dark:text-life-200">Notes: {r.notes}</p>}
    </div>
  );
}

/**
 * Recipes from a book (an epub), on a Life Is you host. The book is read on the server and not kept; what is found is
 * shown first, and only what is checked or picked is saved. Two ways: the whole book, or one recipe at a time.
 */
export default function RecipeBook({ onDone }) {
  const [book, setBook] = useState(null);       // { title, chapters, recipes }
  const [how, setHow] = useState('whole');
  const [off, setOff] = useState(() => new Set());    // ids unchecked in the whole-book list
  const [open, setOpen] = useState(null);       // the recipe being looked at in the one at a time list
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [done, setDone] = useState(null);

  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setLocked(false); setBook(null); setDone(null); setOpen(null); setOff(new Set());
    if (file.size > MOST_MB * 1024 * 1024) { setError(`That file is too big. Life Is reads books up to ${MOST_MB} MB.`); return; }
    setBusy(true);
    try {
      const { data } = await axios.post('/api/kitchen/book-import/read', { file: await asBase64(file) });
      setBook(data);
    } catch (err) {
      const said = errorMessage(err, "Couldn't read that file");
      setLocked(/\(DRM\)/.test(said));
      setError(err?.response ? said : err?.message || "Couldn't read that file");
    }
    setBusy(false);
  };

  const save = async (chosen) => {
    setError(''); setBusy(true);
    try {
      const { data } = await axios.post('/api/kitchen/book-import/save', { book: book.title, recipes: chosen.map((r) => r.input) });
      setDone({ ...data, title: book.title }); setBook(null);
    } catch (err) { setError(errorMessage(err, "Couldn't save them")); }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" data-done="book">
          Saved {plural(done.added, 'recipe', 'recipes')}{done.already > 0 ? `, ${done.already} already there` : ''}{done.failed.length > 0 ? `, ${done.failed.length} could not be saved` : ''}.
          Look them over in your recipes. Each one names "{done.title}" as where it is from.
        </p>
        <div className="text-right"><button type="button" onClick={() => onDone()} className={buttonClass}>Done</button></div>
      </div>
    );
  }

  const chosen = book ? book.recipes.filter((r) => !off.has(r.id)) : [];
  const byId = book ? new Map(book.recipes.map((r) => [r.id, r])) : null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-100">Choose an epub book. Life Is finds its recipes and shows them before it saves any.</p>
      <Field label="A book (.epub)">
        <input type="file" accept=".epub,application/epub+zip" onChange={choose} disabled={busy}
          className="block min-h-[44px] w-full text-sm text-gray-700 dark:text-life-100" aria-label="Choose an epub book" />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300" data-private>Recipes from your books stay private to your household.</p>
      <HowThisWorks>
        <p>The book is read here, on your own Life Is. Nothing is sent anywhere, and the file is not kept after it is read.</p>
        <p>Recipes are found by plain rules: a part with ingredients, then steps. Pictures in the book are left out.</p>
        <p>Only books without DRM can be read. A recipe from a book says which book it is from, and is never shared or sent out.</p>
      </HowThisWorks>
      {busy && !book && <p className="text-sm text-life-700 dark:text-life-200" role="status">Reading the book…</p>}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200" role="alert" data-locked={locked ? 'yes' : undefined}>{error}</p>}
      {book && (
        <div className="space-y-3" data-look="book">
          <p className="font-medium text-life-800 dark:text-life-50 break-words">{book.title}</p>
          {book.recipes.length === 0 ? (
            <p className="text-sm text-gray-700 dark:text-life-100">No recipes were found in this book. Life Is looks for ingredients followed by steps.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="How to choose">
                {[['whole', 'The whole book'], ['one', 'One at a time']].map(([key, label]) => (
                  <button key={key} type="button" onClick={() => { setHow(key); setOpen(null); }} aria-pressed={how === key}
                    className={`inline-flex min-h-11 items-center rounded-full px-3 py-1 text-sm ${how === key ? 'bg-life-600 text-white' : 'bg-card text-life-700 ring-1 ring-life-100 hover:bg-life-50 dark:bg-life-800 dark:text-life-100 dark:ring-life-700'}`}>{label}</button>
                ))}
              </div>
              {how === 'whole' && (
                <div className="space-y-2" data-way="whole">
                  <p className="text-sm text-gray-700 dark:text-life-100">{plural(book.recipes.length, 'recipe', 'recipes')} found. Uncheck any you do not want. Look them over after they are saved.</p>
                  <ul className="space-y-2">
                    {book.recipes.map((r) => (
                      <li key={r.id} className="rounded-lg bg-life-50 px-3 dark:bg-life-700">
                        <label className="flex min-h-[44px] items-center gap-3 text-sm font-medium text-gray-800 dark:text-life-50">
                          <input type="checkbox" checked={!off.has(r.id)} onChange={(e) => setOff((was) => { const next = new Set(was); if (e.target.checked) next.delete(r.id); else next.add(r.id); return next; })} className="h-5 w-5 flex-none accent-life-600" />
                          <span className="min-w-0 break-words">{r.title}<span className="block text-xs font-normal text-gray-600 dark:text-life-200">{plural(r.ingredients, 'ingredient', 'ingredients')}, {plural(r.steps, 'step', 'steps')}</span></span>
                        </label>
                        <details className="pb-2"><summary className="flex min-h-[44px] cursor-pointer items-center text-xs text-life-700 underline dark:text-life-200">What will be saved</summary><Preview recipe={r} /></details>
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-end">
                    <button type="button" disabled={busy || chosen.length === 0} onClick={() => save(chosen)} className={buttonClass}>
                      {busy ? 'Saving…' : chosen.length === 0 ? 'Check a recipe to save' : `Save ${plural(chosen.length, 'recipe', 'recipes')}`}
                    </button>
                  </div>
                </div>
              )}
              {how === 'one' && !open && (
                <div className="space-y-3" data-way="one">
                  <p className="text-sm text-gray-700 dark:text-life-100">Pick a recipe to see what will be saved.</p>
                  {book.chapters.map((c, i) => (
                    <section key={i} aria-label={c.title} className="space-y-1">
                      <h3 className="text-xs font-medium text-gray-600 dark:text-life-200 break-words">{c.title}</h3>
                      {c.recipes.length === 0 ? <p className="text-xs text-gray-500 dark:text-life-300">No recipe found here.</p> : c.recipes.map((id) => (
                        <button key={id} type="button" onClick={() => setOpen(id)} className={`${quietButtonClass} w-full justify-between text-left`}>
                          <span className="min-w-0 break-words">{byId.get(id).title}</span><span className="flex-none text-xs text-gray-500 dark:text-life-300">{plural(byId.get(id).steps, 'step', 'steps')}</span>
                        </button>
                      ))}
                    </section>
                  ))}
                </div>
              )}
              {how === 'one' && open && (
                <div className="space-y-3" data-way="one-open">
                  <h3 className="font-semibold text-life-800 dark:text-life-50 break-words">{byId.get(open).title}</h3>
                  <Preview recipe={byId.get(open)} />
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setOpen(null)} className={quietButtonClass}>Back to the list</button>
                    <button type="button" disabled={busy} onClick={() => save([byId.get(open)])} className={buttonClass}>{busy ? 'Saving…' : 'Save this recipe'}</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// What Safari hands the iPhone's share extension from the page being read (ios/App/ShareExt/SharedPage.js), and that Life Is can read it.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { recipeFromPage, recipeFromWeb } from '../src/recipeWeb.ts';

const script = readFileSync(new URL('../../frontend/ios/App/ShareExt/SharedPage.js', import.meta.url), 'utf8');
type Given = { url: string; page: string };

/** Runs the script the way Safari does, in a made-up page with these blocks and tags. */
function shared(blocks: unknown[], metas: Record<string, string> = {}): Given {
  const document = {
    URL: 'https://blog.example/cornbread', title: 'Skillet "Cornbread" & more | A Blog',
    querySelectorAll: () => blocks.map((one) => ({ textContent: typeof one === 'string' ? one : JSON.stringify(one) })),
    querySelector: (wanted: string) => { const name = /property="([^"]+)"/.exec(wanted)![1]!; return name in metas ? { getAttribute: () => metas[name] } : null; },
  };
  let given: Given | null = null;
  new Function('document', 'given', `${script}\nExtensionPreprocessingJS.run(given);`)(document, { completionFunction: (one: Given) => { given = one; } });
  return given!;
}
const CORNBREAD = { '@type': 'Recipe', name: 'Skillet cornbread', recipeIngredient: ['2 cups cornmeal', '1 tsp salt &amp; a pinch'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Bake 20 minutes.' }] };

it('takes the recipe the page publishes, word for word, and leaves the rest of the page', () => {
  const { url, page } = shared(['{"@type":"Organization","name":"A Blog"}', { '@graph': [CORNBREAD] }], { 'og:site_name': 'A "Blog"' });
  expect(url).toBe('https://blog.example/cornbread');
  expect(page).not.toContain('Organization');
  expect(recipeFromPage(page, url)).toMatchObject({ title: 'Skillet cornbread', ingredients_text: '2 cups cornmeal\n1 tsp salt & a pinch', steps_text: 'Bake 20 minutes.', source_url: url });
});

it('falls back to the page title, as a fetched page does', () => {
  const { url, page } = shared([{ ...CORNBREAD, name: 'SKIP TO CONTENT' }], { 'og:site_name': 'A Blog' });
  expect(recipeFromPage(page, url).title).toBe('Skillet "Cornbread" & more');
});

it('hands over only the address when there is no recipe, or the page is broken', () => {
  expect(shared([])).toEqual({ url: 'https://blog.example/cornbread', page: '' });
  expect(shared(['{"@type":"Article"}']).page).toBe('');
});

it('leaves readers\' comments behind when they would make it too long, and never the recipe', () => {
  const { url, page } = shared([{ ...CORNBREAD, review: Array.from({ length: 2000 }, (_, i) => ({ '@type': 'Review', reviewBody: `Made this ${i} times. `.repeat(6) })) }]);
  expect(page.length).toBeLessThan(5_000);
  expect(recipeFromPage(page, url).ingredients_text).toBe('2 cups cornmeal\n1 tsp salt & a pinch');
});

it('reads the page that was handed over without asking the site, and asks only when it has no recipe', async () => {
  const asked: string[] = [];
  const refuses = async (address: string) => { asked.push(address); return { status: 402, type: 'text/html', json: async () => ({}), bytes: async () => new Uint8Array() }; };
  const { url, page } = shared([CORNBREAD]);
  expect((await recipeFromWeb(refuses, url, page)).title).toBe('Skillet cornbread');
  expect((await recipeFromWeb(undefined, url, page)).title).toBe('Skillet cornbread');
  expect(asked).toEqual([]);
  await expect(recipeFromWeb(refuses, url, '')).rejects.toThrow(/wouldn't give the page/);
  await expect(recipeFromWeb(refuses, url, '<title>No recipe</title>')).rejects.toThrow(/wouldn't give the page/);
  expect(asked).toEqual([url, url]);
  await expect(recipeFromWeb(refuses, 'javascript:alert(1)', page)).rejects.toThrow();
});

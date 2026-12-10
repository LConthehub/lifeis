import { describe, expect, it } from 'vitest';
import { DRM_MESSAGE, PAGE_CAP, findBookRecipes, pageBlocks, refuseLocked, decodeText } from '../src/bookRecipes.ts';
import { filesOf, weeknightFiles } from './bookFixture.ts';

describe('finding recipes in a book', () => {
  it('reads the title, the chapters and both recipes, and not the chapter with none', () => {
    const book = findBookRecipes(filesOf(weeknightFiles()));
    expect(book.title).toBe('Weeknight Suppers');
    expect(book.chapters.map((c) => c.title)).toEqual(['About this book', 'Bean rice', 'Chicken and rice']);
    expect(book.chapters[0]!.recipes).toEqual([]);
    expect(book.recipes.map((r) => r.title)).toEqual(['Bean rice', 'Chicken and rice']);
  });

  it('keeps the parts of a recipe with headings: servings, times, ingredients, steps, notes', () => {
    const bean = findBookRecipes(filesOf(weeknightFiles())).recipes[0]!;
    expect(bean.input).toMatchObject({ servings: 4, prep_minutes: 10, cook_minutes: 25, notes: 'Good the next day.' });
    expect(bean.input.ingredients_text).toBe('1 cup rice\n1 can (15 oz) black beans\n2 cups water\n1 tsp salt');
    expect(bean.input.steps_text).toContain('Rinse the rice.');
    expect(bean.input.steps_text).not.toMatch(/^1\./m);
    expect([bean.ingredients, bean.steps]).toEqual([4, 3]);
    expect(bean.input.original_text).toBeNull();
  });

  it('finds a recipe with no headings: amounts, then numbered steps', () => {
    const chicken = findBookRecipes(filesOf(weeknightFiles())).recipes[1]!;
    expect(chicken.input).toMatchObject({ servings: 6, description: 'A one pot supper.' });
    expect(chicken.input.ingredients_text).toBe('4 chicken thighs\n1 1/2 cups rice\n3 cups broth');
    expect(chicken.steps).toBe(3);
  });

  it('splits one page that holds several recipes at its headings', () => {
    const many = weeknightFiles({
      'OEBPS/text/bean.xhtml': '<body><h1>Two suppers</h1><h2>Soup</h2><h3>Ingredients</h3><p>2 cups stock</p><p>1 onion</p><h3>Method</h3><p>Simmer it.</p><h2>Toast</h2><h3>Ingredients</h3><p>2 slices bread</p><h3>Method</h3><p>Toast the bread.</p></body>',
    });
    const book = findBookRecipes(filesOf(many));
    expect(book.recipes.map((r) => r.title)).toEqual(['Soup', 'Toast', 'Chicken and rice']);
  });

  it('does not take a list of amounts with no steps, or a story, for a recipe', () => {
    const files = weeknightFiles({ 'OEBPS/about.xhtml': '<body><h1>Shopping</h1><ul><li>2 apples</li><li>3 pears</li></ul><p>Then go home.</p></body>' });
    expect(findBookRecipes(filesOf(files)).recipes).toHaveLength(2);
  });

  it('leaves out scripts, pictures and styles, and expands no entity beyond a plain character', () => {
    const blocks = pageBlocks('<body><script>alert(1)</script><p>A &amp; B &#233; &xxe; <img src="x.png"/></p><!-- hidden --></body>');
    expect(blocks).toEqual([{ kind: 'p', text: 'A & B é &xxe;' }]);
    expect(decodeText('&#0; &#x110000;')).toBe('   ');
    const lol = '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><body><p>&b;</p></body>';
    expect(pageBlocks(lol)[0]!.text).toBe('&b;');
  });
});

describe('a locked book', () => {
  const locked = (extra: Record<string, string>, encrypted = false) => () => findBookRecipes(filesOf(weeknightFiles(extra), encrypted));
  it('is refused, with the plain words, when it has a rights.xml', () => {
    expect(locked({ 'META-INF/rights.xml': '<rights/>' })).toThrow(DRM_MESSAGE);
  });
  it('is refused when encryption.xml names a real cipher', () => {
    const enc = '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></enc:EncryptedData></encryption>';
    expect(locked({ 'META-INF/encryption.xml': enc })).toThrow(DRM_MESSAGE);
  });
  it('is refused when a file in the zip is marked encrypted', () => {
    expect(locked({}, true)).toThrow(DRM_MESSAGE);
  });
  it('is not refused for a book that only hides its fonts', () => {
    const enc = '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></EncryptedData></encryption>';
    expect(() => refuseLocked(filesOf(weeknightFiles({ 'META-INF/encryption.xml': enc })))).not.toThrow();
  });
  it('is refused before anything else is read', () => {
    expect(() => findBookRecipes(filesOf({ 'META-INF/rights.xml': '<rights/>' }))).toThrow(DRM_MESSAGE);
  });

  it('keeps table cells and neighboring spans apart', () => {
    const blocks = pageBlocks('<table><tr><td>1 cup</td><td>flour</td></tr><tr><th>2</th><td><span>3</span><span>eggs</span></td></tr></table>');
    expect(blocks.map((b) => b.text)).toEqual(['1 cup flour', '2 3 eggs']);
    expect(pageBlocks('<ul><li>2</li><li>pears</li></ul>').map((b) => b.text)).toEqual(['2', 'pears']);
  });

  it('reads a hostile page in a moment: unclosed pieces repeated for millions of characters', () => {
    const started = Date.now();
    for (const piece of ['<head ', '<a ', '<!-- ', '<script>', '<svg><', '<!DOCTYPE x [']) {
      const note = { cut: false };
      const blocks = pageBlocks(`<p>Salt</p>${piece.repeat(Math.ceil(5_000_000 / piece.length))}`, note);
      expect(note.cut).toBe(true);
      expect(blocks[0]).toEqual({ kind: 'p', text: 'Salt' });
    }
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('cuts a page at the cap and says so in the book', () => {
    const files = weeknightFiles({ 'OEBPS/about.xhtml': `<body><h1>Big</h1><p>${'word '.repeat(PAGE_CAP / 5 + 10)}</p></body>` });
    expect(findBookRecipes(filesOf(files)).pages_cut).toBe(1);
    expect(findBookRecipes(filesOf(weeknightFiles())).pages_cut).toBe(0);
  });
});

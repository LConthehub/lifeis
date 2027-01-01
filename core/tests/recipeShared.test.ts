// A recipe shared from another app (frontend/src/recipeShared.js): what counts as its address, and what is read at once.
import { expect, it } from 'vitest';

type Shared = { url?: string; text?: string };
const { readShared, publicAddress, recipeShared } = (await import('../../frontend/src/recipeShared.js' as string)) as {
  readShared: (words: unknown) => Shared | null; publicAddress: (address: string) => boolean;
  recipeShared: { give(s: Shared, left?: number): void; has(): boolean; take(): Shared | null; waiting(): number; next(): void; from(fn: () => void): void; listen(fn: () => void): () => void };
};

it('finds the address with or without a page title in front', () => {
  expect(readShared('https://example.com/cornbread')).toEqual({ url: 'https://example.com/cornbread' });
  expect(readShared('Skillet cornbread (so good) https://example.com/cornbread?x=1.')).toEqual({ url: 'https://example.com/cornbread?x=1' });
});

it('keeps words with no address as words, and nothing as nothing', () => {
  expect(readShared('Skillet cornbread\n\n2 cups cornmeal')).toEqual({ text: 'Skillet cornbread\n\n2 cups cornmeal' });
  expect(readShared('  ')).toBeNull();
  expect(readShared(undefined)).toBeNull();
  expect(readShared('x'.repeat(30_000))?.text).toHaveLength(20_000);
});

it('reads only an ordinary website without another tap', () => {
  for (const yes of ['https://example.com/a', 'http://www.example.co.uk/soup#card']) expect(publicAddress(yes), yes).toBe(true);
  for (const no of ['http://192.168.1.1/', 'http://localhost/x', 'http://[::1]/', 'http://nas/recipe', 'https://server.local/', 'https://box.home.arpa/', 'https://example.com:8443/', 'https://a:b@example.com/', 'ftp://example.com/', 'http://2130706433/', 'http://192.168.1.1./', 'nonsense']) expect(publicAddress(no), no).toBe(false);
});

it('gives them out one at a time, and asks the phone for the next only when none is held', () => {
  let asked = 0; let heard = 0;
  recipeShared.from(() => { asked += 1; });
  const stop = recipeShared.listen(() => { heard += 1; });
  recipeShared.give({ url: 'https://example.com/1' }, 2);
  recipeShared.give({ url: 'https://example.com/2' }, 1);
  expect(heard).toBe(2);
  expect(recipeShared.waiting()).toBe(3);
  recipeShared.next();
  expect(asked).toBe(0);
  expect(recipeShared.take()).toEqual({ url: 'https://example.com/1' });
  expect(recipeShared.take()).toEqual({ url: 'https://example.com/2' });
  expect(recipeShared.take()).toBeNull();
  recipeShared.next();
  recipeShared.next();
  expect(asked).toBe(1);
  expect(recipeShared.waiting()).toBe(0);
  stop();
});

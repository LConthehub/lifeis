import { describe, expect, it } from 'vitest';
import { BOOK_LIMITS, openZip, trickyPath } from '../src/zipRead.ts';
import { zip } from '../src/zip.ts';

const make = (files: Record<string, string>) => zip(Object.entries(files).map(([path, text]) => ({ path, text })));
const small = { maxBytes: 100_000, maxEntries: 5, maxEntryBytes: 10_000, maxTotalBytes: 15_000 };

describe('the zip reader', () => {
  it('lists and reads entries, and says null for one that is not there', () => {
    const opened = openZip(make({ 'a.txt': 'hello', 'dir/b.txt': 'world' }));
    expect(opened.names).toEqual(['a.txt', 'dir/b.txt']);
    expect(opened.read('dir/b.txt')!.toString()).toBe('world');
    expect(opened.read('nope')).toBeNull();
    expect(opened.encrypted).toBe(false);
  });

  it('refuses a file over the size limit', () => {
    expect(() => openZip(make({ 'a.txt': 'x'.repeat(2000) }), { ...small, maxBytes: 50 })).toThrow(/too big/);
    expect(BOOK_LIMITS.maxBytes).toBe(50 * 1024 * 1024);
  });

  it('refuses a file with too many entries', () => {
    const many = Object.fromEntries([...Array(6)].map((_, i) => [`f${i}.txt`, 'x']));
    expect(() => openZip(make(many), small)).toThrow(/too many files/);
    expect(() => openZip(make(Object.fromEntries([...Array(5)].map((_, i) => [`f${i}.txt`, 'x']))), small)).not.toThrow();
  });

  it('skips names that lead outside a folder, or repeat, and still reads the rest of the book', () => {
    for (const name of ['../evil.txt', 'a/../../evil.txt', '/etc/passwd', 'C:/evil.txt', 'a\\b.txt', './a.txt', 'a/./b.txt']) {
      const opened = openZip(make({ [name]: 'x', 'good.txt': 'fine' }));
      expect(opened.names, name).toEqual(['good.txt']);
      expect(opened.read('good.txt')!.toString()).toBe('fine');
    }
    const twice = openZip(zip([{ path: 'a.txt', text: 'first' }, { path: 'a.txt', text: 'second' }, { path: 'b.txt', text: 'other' }]));
    expect(twice.names).toEqual(['a.txt', 'b.txt']);
    expect(twice.read('a.txt')!.toString()).toBe('first');
    expect(trickyPath('OEBPS/text/ch1.xhtml')).toBe(false);
    expect(trickyPath('a/..b/c')).toBe(false);
  });

  it('stops a zip bomb: a small file that inflates to far more than allowed', () => {
    const bomb = make({ 'big.txt': '0'.repeat(5_000_000) });
    expect(bomb.length).toBeLessThan(10_000);
    expect(() => openZip(bomb, small)).toThrow(/too big/); // said at the start: its sizes add up to far too much
    const opened = openZip(bomb, { ...small, maxTotalBytes: 2_000_000, maxEntryBytes: 1_000_000 });
    expect(() => opened.read('big.txt')).toThrow(/too big/); // and held at the ceiling when read
  });

  it('stops a file that lies about its size', () => {
    const lie = Buffer.from(make({ 'big.txt': '0'.repeat(5_000_000) }));
    // The size said in the list (central directory entry) is set to a small number; inflating still stops at the ceiling.
    const at = lie.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    lie.writeUInt32LE(100, at + 24);
    const opened = openZip(lie, small);
    expect(() => opened.read('big.txt')).toThrow();
  });

  it('holds everything read together to a total, so many medium entries cannot add up to a bomb', () => {
    const files = Object.fromEntries([...Array(4)].map((_, i) => [`f${i}.txt`, 'y'.repeat(6000)]));
    const opened = openZip(make(files), small);
    opened.read('f0.txt'); opened.read('f1.txt');
    expect(() => opened.read('f2.txt')).toThrow(/too big/);
  });

  it('never reads an entry marked encrypted, and says so', () => {
    const marked = Buffer.from(make({ 'a.txt': 'secret' }));
    const at = marked.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    marked.writeUInt16LE(marked.readUInt16LE(at + 8) | 1, at + 8);
    const opened = openZip(marked);
    expect(opened.encrypted).toBe(true);
    expect(() => opened.read('a.txt')).toThrow(/locked \(DRM\)/);
  });

  it('refuses what is not a zip, and a damaged entry', () => {
    expect(() => openZip(new Uint8Array(10))).toThrow(/can't be read as a book/);
    expect(() => openZip(Buffer.from('this is not a zip file but it is long enough to look at'))).toThrow(/can't be read as a book/);
    const damaged = Buffer.from(make({ 'a.txt': 'hello there' }));
    damaged.writeUInt32LE(0x12345678, damaged.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 16);
    expect(() => openZip(damaged).read('a.txt')).toThrow(/can't be read as a book/);
  });
});

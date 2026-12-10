/**
 * A small zip reader, for the one place Life Is opens a zip it did not make: a book (an epub).
 *
 * It reads the file's list of entries and inflates only the ones asked for, with Node's own zlib. It never writes
 * anything to disk, so there is nothing to escape from, but it still refuses what a careful reader refuses:
 *   - a file over `maxBytes`, or with more than `maxEntries` entries;
 *   - an entry name that is absolute, has a drive letter, a backslash, a NUL, a "." or ".." step, or appears twice is
 *     skipped (the rest of the book still reads; the first of two entries with one name is the one kept);
 *   - a zip bomb: each entry is inflated with a hard ceiling (`maxEntryBytes`), and everything asked for together
 *     is held to `maxTotalBytes`, whatever the file says its sizes are;
 *   - zip64 and split files (they are far past the size limit anyway).
 * An entry marked encrypted can be listed but is never read: `encrypted` says so.
 */
import { crc32, inflateRawSync } from 'node:zlib';
import { Problem } from '../../core/src/index.ts';

export type ZipLimits = { maxBytes: number; maxEntries: number; maxEntryBytes: number; maxTotalBytes: number };
export const BOOK_LIMITS: ZipLimits = { maxBytes: 50 * 1024 * 1024, maxEntries: 3000, maxEntryBytes: 20 * 1024 * 1024, maxTotalBytes: 120 * 1024 * 1024 };

export const NOT_A_BOOK = "That file can't be read as a book. Life Is reads epub files.";

type Entry = { name: string; method: number; packed: number; size: number; offset: number; encrypted: boolean; crc: number };
export type Zip = {
  names: string[];
  /** True when any entry is marked encrypted. */
  encrypted: boolean;
  has(name: string): boolean;
  /** The bytes of one entry, or null when it is not there. Throws a Problem when it is encrypted, too big or damaged. */
  read(name: string): Buffer | null;
  /** How many bytes have been inflated so far. */
  inflated(): number;
};

const bad = () => new Problem(400, NOT_A_BOOK);
/** A name that could lead outside the folder it is unpacked into, or is not one name at all. */
export function trickyPath(name: string): boolean {
  return name === '' || name.length > 500 || /[\\\0]/.test(name) || name.startsWith('/') || /^[A-Za-z]:/.test(name)
    || name.split('/').some((part) => part === '..' || part === '.');
}

export function openZip(file: Uint8Array, limits: ZipLimits = BOOK_LIMITS): Zip {
  if (file.length > limits.maxBytes) throw new Problem(400, `That file is too big. Life Is reads books up to ${Math.floor(limits.maxBytes / 1024 / 1024)} MB.`);
  const data = Buffer.from(file.buffer, file.byteOffset, file.length);
  if (data.length < 22) throw bad();
  // The end-of-directory record sits at the very end, before a comment of up to 65535 bytes.
  let end = -1;
  for (let at = data.length - 22; at >= Math.max(0, data.length - 22 - 65535); at -= 1) {
    if (data.readUInt32LE(at) === 0x06054b50) { end = at; break; }
  }
  if (end === -1) throw bad();
  const count = data.readUInt16LE(end + 10);
  const directorySize = data.readUInt32LE(end + 12);
  const directoryAt = data.readUInt32LE(end + 16);
  if (data.readUInt16LE(end + 4) !== 0 || count === 0xffff || directoryAt === 0xffffffff || directorySize === 0xffffffff) throw bad();
  if (count > limits.maxEntries) throw new Problem(400, 'That book has too many files in it to read safely.');
  if (directoryAt + directorySize > end) throw bad();

  const entries = new Map<string, Entry>();
  let at = directoryAt;
  let declared = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw bad();
    const flags = data.readUInt16LE(at + 8);
    const nameLength = data.readUInt16LE(at + 28);
    const extraLength = data.readUInt16LE(at + 30);
    const commentLength = data.readUInt16LE(at + 32);
    if (at + 46 + nameLength > data.length) throw bad();
    const name = data.toString(flags & 0x0800 ? 'utf8' : 'latin1', at + 46, at + 46 + nameLength);
    const entry: Entry = {
      name, method: data.readUInt16LE(at + 10), crc: data.readUInt32LE(at + 16), packed: data.readUInt32LE(at + 20), size: data.readUInt32LE(at + 24),
      offset: data.readUInt32LE(at + 42), encrypted: (flags & 0x0001) !== 0,
    };
    at += 46 + nameLength + extraLength + commentLength;
    if (entry.size === 0xffffffff || entry.packed === 0xffffffff || entry.offset === 0xffffffff) throw bad();
    const folder = name.endsWith('/');
    // An entry with a path that could lead out of the book, or a name already used, is left out. Nothing is ever written to disk, and the rest of the book still reads.
    if (trickyPath(folder ? name.slice(0, -1) : name) || entries.has(name)) continue;
    if (folder) continue;
    declared += entry.size;
    if (declared > limits.maxTotalBytes * 4) throw new Problem(400, 'That book is too big once opened. Life Is reads books up to 50 MB.');
    entries.set(name, entry);
  }

  let total = 0;
  const zip: Zip = {
    names: [...entries.keys()],
    encrypted: [...entries.values()].some((e) => e.encrypted),
    has: (name) => entries.has(name),
    inflated: () => total,
    read(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      if (entry.encrypted) throw new Problem(400, 'This book is locked (DRM). Life Is only reads books without DRM.');
      if (entry.size > limits.maxEntryBytes) throw new Problem(400, 'That book has a part that is too big to read safely.');
      if (entry.offset + 30 > data.length || data.readUInt32LE(entry.offset) !== 0x04034b50) throw bad();
      const start = entry.offset + 30 + data.readUInt16LE(entry.offset + 26) + data.readUInt16LE(entry.offset + 28);
      if (start + entry.packed > data.length) throw bad();
      const packed = data.subarray(start, start + entry.packed);
      let out: Buffer;
      if (entry.method === 0) out = Buffer.from(packed);
      else if (entry.method === 8) {
        // The ceiling is what makes a bomb harmless: inflating stops there, whatever the entry says its size is.
        try { out = inflateRawSync(packed, { maxOutputLength: Math.min(limits.maxEntryBytes, Math.max(0, limits.maxTotalBytes - total), entry.size + 1) }); } catch { throw new Problem(400, 'That book has a part that is too big or damaged to read safely.'); }
      } else throw bad();
      if (out.length !== entry.size || crc32(out) !== entry.crc) throw bad();
      total += out.length;
      if (total > limits.maxTotalBytes) throw new Problem(400, 'That book is too big once opened. Life Is reads books up to 50 MB.');
      return out;
    },
  };
  return zip;
}

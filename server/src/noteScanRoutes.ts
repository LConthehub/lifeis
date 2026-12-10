/**
 * The address for "Scan a note" (/api/kitchen/grocery/note/read). The words of a handwritten note, read on the device
 * or copied out by the person's own model, are turned into lines and a guess at which list they belong on. Nothing
 * is added and nothing is kept: the page shows the lines to check, and adds them through the grocery list's own add or
 * Jottings. What it does is core/'s noteScan.ts.
 */
import { readNote } from '../../core/src/index.ts';
import { read, type Route } from './http.ts';

export function noteScanRoutes(): Route[] {
  return [
    ['POST', /^\/api\/kitchen\/grocery\/note\/read$/, async (c) => ({ json: readNote(read.text(c.body, 'text')) })],
  ];
}

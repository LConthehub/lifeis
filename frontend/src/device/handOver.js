/**
 * Hands a file the app has made (a backup) to the person, to keep where they choose.
 *
 * On a phone it goes to the phone's own "share" sheet, which offers whatever the person has: Files, Google
 * Drive, iCloud Drive, a message to themselves. Life Is itself never talks to any of those. In a browser,
 * where the app is only tried out, it is an ordinary download.
 *
 * Gives back false when the person closed the share sheet without choosing anywhere: that is not a failure, and nothing was
 * kept, so the caller says nothing was made. Gives back true otherwise.
 */
import { Capacitor } from '@capacitor/core';

/** Whether the share sheet turned the file down because the person closed it. */
export const closedShareSheet = (err) => /cancel|dismiss/i.test(String(err?.message ?? err ?? '')) || /cancel|dismiss/i.test(String(err?.code ?? ''));

export async function handOver(bytes, name) {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    let text = '';
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    const { uri } = await Filesystem.writeFile({ path: name, data: btoa(text), directory: Directory.Cache });
    try {
      await Share.share({ title: name, files: [uri] });
    } catch (err) {
      if (closedShareSheet(err)) return false;
      throw err;
    } finally { await Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => {}); }
    return true;
  }
  const address = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const link = Object.assign(document.createElement('a'), { href: address, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 10000);
  return true;
}

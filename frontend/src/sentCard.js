/**
 * The picture "Send a card" hands to another app on Android (components/SendCard.jsx). The chat app may read it after the
 * share sheet has closed, so it stays in the app's own temporary folder for a while. It is cleared before the next one is
 * made, when the app is opened again, and on signing out (App.jsx).
 */
import { Capacitor } from '@capacitor/core';

export const CARD_FOLDER = 'cards';

export async function clearSentCard() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    await Filesystem.rmdir({ path: CARD_FOLDER, directory: Directory.Cache, recursive: true });
  } catch { /* none kept */ }
}

/**
 * Printing in the phone app. Every page prints with window.print(), which does nothing inside an Android app.
 * Here it opens the phone's own print screen instead (LifeIsPrint.java), so no page has to know where it runs.
 */
import { registerPlugin } from '@capacitor/core';
import { t } from '../lang.js';

const Printer = registerPlugin('LifeIsPrint');

/** Whether the sheet showing asks for paper on its side, in its own @page rule. */
export const wantsLandscape = (doc = document) => [...doc.querySelectorAll('style')].some((style) => /@page[^{]*\{[^}]*\blandscape\b/.test(style.textContent));

/** Sends window.print() to the phone's print screen. */
export function printOnPhone(printer = Printer) {
  window.print = () => {
    printer.print({ landscape: wantsLandscape() }).catch(() => window.alert(t("The print screen didn't open. Try again.")));
  };
}

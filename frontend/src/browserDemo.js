// The few places the pages differ in the demo that runs in a browser as plain files (frontend/vite.demo.config.js).
// There, the pages live in a sub-folder (/demo/) and their address is kept after a # (so a refresh works on a plain
// file host). In every other build these answer exactly as before.
export const isBrowserDemo = import.meta.env.VITE_BROWSER_DEMO === '1';

/** The address of a file from public/ (art/x.png, mark-192.png, ocr/): under the folder the pages are served from. */
export const asset = (path) => `${import.meta.env.BASE_URL}${path}`;

/** The "?day=..." part of the address, wherever it is kept (after the # in the browser demo). */
export const searchNow = () => (isBrowserDemo ? `?${window.location.hash.split('?')[1] ?? ''}` : window.location.search);

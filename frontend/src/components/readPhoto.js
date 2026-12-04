/**
 * Reads the words off photos of a recipe, on this device.
 *
 * The reader (Tesseract, compiled to run in the page) and everything it needs are loaded from Life Is itself
 * (/ocr), so no photo, and no request at all, goes to anyone else. It is only loaded when a photo is chosen.
 */
import { asset } from '../browserDemo.js';

const LONGEST_SIDE = 2400;

/** How long getting the reader ready may take before Life Is says so, instead of waiting for good. */
const READY_WITHIN_MS = 90_000;

/**
 * In the phone app the word file is plain, not packed. Android's app builder unpacks .gz files and drops the ".gz"
 * from their names, so asking for eng.traineddata.gz there finds nothing, and the reader waited for ever (seen on the
 * test phone, Dec 3, 2026). A browser or a hosted Life Is gets the packed file, as before.
 */
const inPhoneApp = () => typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());

/** `promise`, or an error once `ms` have passed with no answer. */
function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The reader did not get ready in time.')), ms); })])
    .finally(() => clearTimeout(timer));
}

/** The photo, no larger than the reader needs: phone photos are far bigger than helps, and slow to read. */
async function prepared(file) {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close?.();
  return canvas;
}

/** The text of each photo in turn, joined. `say` is told how it's going, in words. */
export async function readPhotos(files, say = () => {}) {
  const { createWorker } = await import('tesseract.js');
  let page = 0;
  const worker = await within(createWorker('eng', 1, {
    workerPath: asset('ocr/worker.min.js'), corePath: asset('ocr/'), langPath: asset('ocr/'), workerBlobURL: false, gzip: !inPhoneApp(),
    logger: (m) => {
      if (m.status === 'recognizing text') say(`Reading${files.length > 1 ? ` page ${page} of ${files.length}` : ''}… ${Math.round(m.progress * 100)}%`);
      else say('Getting the reader ready…');
    },
  }), READY_WITHIN_MS);
  try {
    const texts = [];
    for (const file of files) {
      page += 1;
      const { data } = await worker.recognize(await prepared(file));
      texts.push(data.text.trim());
    }
    return texts.filter(Boolean).join('\n\n');
  } finally {
    await worker.terminate();
  }
}

/** A receipt photo made small enough to keep with the spending: at most 1400 across, as a JPEG, base64. Done here, on the device. */
export async function receiptPicture(file) {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1400 / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close?.();
  return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
}

/**
 * A photo made ready to hand to a model you chose, for handwriting: a JPEG no larger than a model needs,
 * as the letters and digits a request carries. Nothing is sent here; this only prepares it.
 */
export async function photoForModel(file, longest = 1600) {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close?.();
  return { type: 'image/jpeg', base64: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] };
}

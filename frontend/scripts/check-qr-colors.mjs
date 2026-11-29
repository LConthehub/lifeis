// Checks the code colors: strong contrast, light background, and that a real code is drawn in them.
// Run: node frontend/scripts/check-qr-colors.mjs
import { QR_BRAND, QR_PLAIN, QR_MIN_CONTRAST, contrastRatio, qrColors } from '../src/qr.js';
import QRCode from 'qrcode';
let bad = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) bad++; };
const brand = contrastRatio(QR_BRAND.dark, QR_BRAND.light);
console.log(`brand contrast ${brand.toFixed(2)} to 1, plain ${contrastRatio(QR_PLAIN.dark, QR_PLAIN.light).toFixed(2)} to 1`);
check(`brand colors are at least ${QR_MIN_CONTRAST} to 1`, brand >= QR_MIN_CONTRAST);
check('the background is lighter than the modules', contrastRatio(QR_BRAND.light, '#ffffff') < contrastRatio(QR_BRAND.dark, '#ffffff'));
check('plain is black on white', qrColors(true).dark === '#000000' && qrColors(true).light === '#ffffff');
check('brand is used by default', qrColors().dark === QR_BRAND.dark);
const svg = await QRCode.toString('WIFI:T:WPA;S:Home;P:secret;;', { type: 'svg', errorCorrectionLevel: 'M', margin: 3, color: qrColors() });
check('a real code is drawn in the brand colors', svg.includes(QR_BRAND.dark) && svg.includes(QR_BRAND.light));
const qr = QRCode.create('WIFI:T:WPA;S:Home;P:secret;;', { errorCorrectionLevel: 'M' });
check('the code has modules', qr.modules.size >= 21);
process.exit(bad ? 1 : 0);

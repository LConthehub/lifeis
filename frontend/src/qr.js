// Every QR code in the app is drawn here, on the device. Flat color only: deep chocolate modules on the cream
// (the app's own life-800 and life-50), a light background always, and a quiet zone of 3 modules all round.
// In dark mode the code is not inverted: it keeps its cream background, and that quiet zone is its small light frame.
// Phone cameras read dark on light, so the contrast stays high (checked by frontend/scripts/check-qr-colors.mjs).

export const QR_BRAND = { dark: '#422a17', light: '#fbf4e4' };
// The plain fallback, used where a code must scan in the worst light (the sign-in app setup).
export const QR_PLAIN = { dark: '#000000', light: '#ffffff' };
export const QR_QUIET_ZONE = 3;
export const QR_MIN_CONTRAST = 7;

const channel = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function luminance(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
/** WCAG contrast ratio between two #rrggbb colors (1 to 21). */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The colors a code is drawn in: the brand pair, or the plain pair if asked or if the brand pair is too weak. */
export function qrColors(plain = false) {
  return plain || contrastRatio(QR_BRAND.dark, QR_BRAND.light) < QR_MIN_CONTRAST ? QR_PLAIN : QR_BRAND;
}

/** A picture (data address) of a code for `text`, `width` pixels wide. Pass { plain: true } for black on white. */
export async function qrPicture(text, width, { plain = false } = {}) {
  const { default: QRCode } = await import('qrcode');
  return QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: QR_QUIET_ZONE, width, color: qrColors(plain) });
}

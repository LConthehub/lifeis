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

/** The heart's width as a share of the code's width (the same as the server's stickerSheet.ts). */
export const HEART_SHARE = 0.25;

/** A picture (data address) of a code for `text`, `width` pixels wide. Pass { plain: true } for black on white,
 *  or { heart: true } for the Life Is code: the outlined heart in the middle, in the owner's own shape (qrHeart.js). */
export async function qrPicture(text, width, { plain = false, heart = false, colors = null } = {}) {
  const { default: QRCode } = await import('qrcode');
  if (heart && !plain) {
    // Level H, so the heart can cover some squares and the code still reads.
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'H' });
    const { HEART_INNER, HEART_OUTER } = await import('./qrHeart.js');
    // `colors` is for the sticker maker's themes: the theme's own dark and light, checked to keep 7 to 1 (themes.mjs).
    const { dark, light } = colors ?? qrColors();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = width;
    const ctx = canvas.getContext('2d');
    const m = width / (modules.size + 2 * QR_QUIET_ZONE);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, width, width);
    ctx.fillStyle = dark;
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.data[y * modules.size + x]) ctx.fillRect((QR_QUIET_ZONE + x) * m - 0.25, (QR_QUIET_ZONE + y) * m - 0.25, m + 0.5, m + 0.5);
      }
    }
    const h = modules.size * m * HEART_SHARE;
    ctx.save();
    ctx.translate(width / 2, width / 2);
    ctx.scale(h, h);
    const outer = new Path2D(HEART_OUTER);
    ctx.lineJoin = 'round';
    ctx.lineWidth = (m * 0.9) / h;
    ctx.strokeStyle = light;
    ctx.fillStyle = light;
    ctx.stroke(outer);
    ctx.fill(outer);
    ctx.fillStyle = dark;
    ctx.fill(outer);
    ctx.fillStyle = light;
    ctx.fill(new Path2D(HEART_INNER));
    ctx.restore();
    return canvas.toDataURL('image/png');
  }
  return QRCode.toDataURL(text, { errorCorrectionLevel: 'M', margin: QR_QUIET_ZONE, width, color: qrColors(plain) });
}

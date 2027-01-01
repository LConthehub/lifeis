// Builds src/themes.css, src/themeList.js, src/device/watchColors.js and the message cards' looks (src/cardLooks.js and
// ios/App/Messages/CardLooks.swift) from the theme colors below, and checks that words stay readable.
//   node scripts/themes.mjs          write src/themes.css, then print the reading check
//   node scripts/themes.mjs --check  only check (exits 1 if a pair is too faint)
//
// The colors are the owner's design desk picks (design desk, Dec 13, 2026): page, box, bar, headings and so on, light
// and dark. The rest of the app's palette (the "life" browns, the gold, plum and green accents, the greys) is made from
// them: every shade keeps the brightness it has in the classic look and only takes the theme's hue. So every pair of
// colors the app already checked for reading (words on a box, white on a button) stays as readable as it was.
// To change a theme: change its colors here, run this, look at the pictures. Nothing else needs touching.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The classic palette, as tailwind.config.js has it. Shades listed here get a CSS variable.
export const CLASSIC = {
  life: { 50: '#fbf4e4', 100: '#f3e6c9', 200: '#e4cfa4', 300: '#d2b184', 400: '#c29a68', 500: '#8c5a33', 600: '#734825', 700: '#533519', 800: '#422a17', 900: '#2e1c0d' },
  honey: { 100: '#fbe9bd', 400: '#eead3e', 500: '#e7602b', 700: '#8c3a14' },
  plum: { 500: '#60304f', 300: '#b98aa8' },
  avocado: { 100: '#e6efd3', 400: '#498f54', 600: '#3a742f', 800: '#25461f' },
  gray: { 50: '#faf6ef', 100: '#f3ede1', 200: '#e5dccb', 300: '#cfc3ac', 400: '#706351', 500: '#6f6252', 600: '#5a4e40', 700: '#473d31', 800: '#33291f', 900: '#231b13' },
  red: { 600: '#c81e1e' },
  coral: '#e7602b', cream: '#faf3e3', card: '#fbf3e0', paper: '#f1e5c8', night: '#2a190d', white: '#ffffff',
  bar: '#5f361b',
};

// Each theme: its name (Settings > Look), whether it is free, its fonts, its shape, and its colors in light and dark.
// `hue` says which theme color each family of the palette takes its hue from, and `soft` how strong (0 to 1).
export const THEMES = {
  plain: {
    name: 'Plain and quiet', free: true,
    fonts: { display: '"Inter Theme"', sans: '"Inter Theme"' }, corner: 10, shadow: 'none', edge: 'line',
    light: { page: '#f4f5f6', box: '#ffffff', line: '#dcdfe3', bar: '#e9ebee', barText: '#2b3138', mark: '#2a6661', title: '#1f242a', titleShade: '#dcdfe3', head: '#1f242a', headShade: '#dcdfe3', text: '#262b31', quiet: '#5b636d', link: '#2a6661', glow: '#f0c987',
      hue: { life: ['#2a6661', 0.45], honey: ['#b5793a', 0.6], plum: ['#4f5d7a', 0.6], avocado: ['#2a6661', 0.8], gray: ['#5b636d', 1] } },
    dark: { page: '#15171a', box: '#1f2226', line: '#353a40', bar: '#1b1d21', barText: '#e6e8eb', mark: '#7fc8c1', title: '#f0f1f3', titleShade: '#353a40', head: '#f0f1f3', headShade: '#353a40', text: '#e3e5e8', quiet: '#a2a9b2', link: '#7fc8c1', glow: '#7fc8c1',
      hue: { life: ['#7fc8c1', 0.25], honey: ['#e0b070', 0.6], plum: ['#9aa6c4', 0.6], avocado: ['#7fc8c1', 0.8], gray: ['#a2a9b2', 1] } },
  },
  cyber: {
    name: 'Cyberpunk', free: false,
    fonts: { display: '"Space Mono Theme"', sans: '"Space Grotesk Theme"' }, corner: 4, shadow: 'glow', edge: 'glow', wide: true,
    light: { page: '#f3efff', box: '#ffffff', line: '#cfc4f2', bar: '#1d0b3d', barText: '#f3efff', mark: '#ff7ae2', title: '#a3008a', titleShade: '#e7b3ff', head: '#3d2bd6', headShade: '#c9c2ff', text: '#1b1033', quiet: '#5a4d80', link: '#3d2bd6', glow: '#b98cff', rain: '#a47cff',
      hue: { life: ['#5b22c9', 0.9], honey: ['#c4009f', 0.8], plum: ['#a3008a', 1], avocado: ['#3d2bd6', 0.9], gray: ['#5a4d80', 1] } },
    dark: { page: '#0b0418', box: '#170a2e', line: '#3a2466', bar: '#050110', barText: '#e9e2ff', mark: '#ff3dd4', title: '#ff3dd4', titleShade: '#8f0078', head: '#8fa2ff', headShade: '#2c26ad', text: '#ece6ff', quiet: '#a99bd1', link: '#8fb0ff', glow: '#b44dff', rain: '#b48cff',
      hue: { life: ['#7a3cff', 0.9], honey: ['#ff3dd4', 0.8], plum: ['#f000c0', 1], avocado: ['#5a5cff', 0.9], gray: ['#a99bd1', 1] } },
  },
  school: {
    name: 'Schoolroom', free: false,
    fonts: { display: '"My Print Theme", "Lexend Theme"', sans: '"Atkinson Theme"' }, corner: 10, shadow: 'none', edge: 'line',
    light: { page: '#f6edd6', box: '#fffdf6', line: '#c9b78f', bar: '#8a5a33', barText: '#ffffff', mark: '#fff6dc', title: '#24503f', titleShade: '#d9cba6', head: '#0b2a6b', headShade: '#d9cba6', text: '#26221c', quiet: '#5a5040', link: '#1450b8', glow: '#f0cf5a', s1: '#d81e2c',
      hue: { life: ['#0b2a6b', 0.75], honey: ['#c98a1a', 0.8], plum: ['#d81e2c', 0.7], avocado: ['#24503f', 0.9], gray: ['#5a5040', 1] } },
    dark: { page: '#24503f', box: '#1b4032', line: '#7fa596', bar: '#8a5a33', barText: '#ffffff', mark: '#fff6dc', title: '#ffffff', titleShade: '#1b4032', head: '#ffffff', headShade: '#1b4032', text: '#ffffff', quiet: '#cfe0d6', link: '#9ccaff', glow: '#f3d76b', s1: '#ffffff',
      hue: { life: ['#24503f', 0.8], honey: ['#f3d76b', 0.8], plum: ['#ff8a8a', 0.6], avocado: ['#9dbdb0', 0.9], gray: ['#cfe0d6', 1] } },
  },
  term: {
    name: 'Terminal', free: false,
    fonts: { display: '"VT323 Theme"', sans: '"Plex Mono Theme"' }, corner: 0, shadow: 'glow', edge: 'line', wide: true, big: true,
    light: { page: '#f3f5ef', box: '#fbfcf8', line: '#b8c7b8', bar: '#10210f', barText: '#d6ffd9', mark: '#9bf0a6', title: '#0f5a1f', titleShade: '#b8e6c0', head: '#0f5a1f', headShade: '#b8e6c0', text: '#142016', quiet: '#4d5f50', link: '#0b6b24', glow: '#3fbf5a',
      hue: { life: ['#0f5a1f', 0.8], honey: ['#7a6a00', 0.7], plum: ['#0b6b24', 0.6], avocado: ['#0f5a1f', 0.9], gray: ['#4d5f50', 1] } },
    dark: { page: '#050805', box: '#0b120b', line: '#1f5f2a', bar: '#000000', barText: '#5cff7a', mark: '#5cff7a', title: '#5cff7a', titleShade: '#1f7a33', head: '#5cff7a', headShade: '#1f7a33', text: '#c9f7d0', quiet: '#7fb98a', link: '#8dffa3', glow: '#2fd15a',
      hue: { life: ['#2fd15a', 0.7], honey: ['#d6ff5c', 0.7], plum: ['#8dffa3', 0.6], avocado: ['#5cff7a', 0.9], gray: ['#7fb98a', 1] } },
  },
  cute: {
    name: 'Cutesy', free: false,
    fonts: { display: '"Fredoka Theme"', sans: '"Nunito Variable"' }, corner: 22, shadow: 'offset', edge: 'none',
    light: { page: '#fff0f7', box: '#ffffff', line: '#ffd9eb', bar: '#922b69', barText: '#ffffff', mark: '#ffd9eb', title: '#a73178', titleShade: '#fbb3d5', head: '#542b5c', headShade: '#ffd9eb', text: '#3a1e40', quiet: '#6b5670', link: '#a73178', glow: '#fc4c9c',
      hue: { life: ['#a73178', 0.8], honey: ['#fc4c9c', 0.7], plum: ['#542b5c', 1], avocado: ['#4b86a6', 0.8], gray: ['#6b5670', 1] } },
    dark: { page: '#1b141e', box: '#221a26', line: '#3a2a3e', bar: '#33182f', barText: '#f2e7ee', mark: '#e67eb6', title: '#f08cc3', titleShade: '#5a2140', head: '#e67eb6', headShade: '#4a1f42', text: '#f2e7ee', quiet: '#b9a7b8', link: '#f08cc3', glow: '#fc4c9c',
      hue: { life: ['#e67eb6', 0.6], honey: ['#fc4c9c', 0.7], plum: ['#e67eb6', 1], avocado: ['#4b86a6', 0.8], gray: ['#b9a7b8', 1] } },
  },
  // Five more (owner, Dec 23, 2026), from the same desk. Small words sit right on the page in the app, so Life Is A Beach and Rust bucket
  // have a paler light page than on the first sketch.
  cape: {
    name: 'Life Is A Beach', free: false,
    fonts: { display: '"Righteous Theme"', sans: '"Nunito Variable"' }, corner: 16, shadow: 'none', edge: 'none',
    light: { page: '#dcebf6', box: '#fcf3e0', line: '#e0d2b4', bar: '#e9dcc0', barText: '#4a2463', mark: '#4a2463', title: '#4a2463', titleShade: '#fbf1dc', head: '#4a2463', headShade: '#e9dcc0', text: '#1c1430', quiet: '#3a2c44', link: '#4a2463', glow: '#ffd38a',
      hue: { life: ['#4a2463', 0.8], honey: ['#d9572b', 0.8], plum: ['#4a2463', 1], avocado: ['#2f6f9e', 0.8], gray: ['#3a2c44', 1] } },
    dark: { page: '#1c1430', box: '#2e1f40', line: '#5b3f63', bar: '#5b3f63', barText: '#f7eee6', mark: '#ffcb7a', title: '#ffcb7a', titleShade: '#5b3f63', head: '#ffcb7a', headShade: '#5b3f63', text: '#f7eee6', quiet: '#c7b6c9', link: '#7bafd4', glow: '#ffb15c',
      hue: { life: ['#5b8fc0', 0.55], honey: ['#ffcb7a', 0.8], plum: ['#c58ad6', 0.8], avocado: ['#7bafd4', 0.8], gray: ['#c7b6c9', 1] } },
  },
  ship: {
    name: 'Rust bucket', free: false,
    fonts: { display: '"Orbitron Theme"', sans: '"Space Grotesk Theme"' }, corner: 5, shadow: 'none', edge: 'line', wide: true,
    light: { page: '#e9e6de', box: '#efece4', line: '#b3ab9d', bar: '#8a1c12', barText: '#fff3e4', mark: '#f2b632', title: '#8a1c12', titleShade: '#c9b9a8', head: '#3b3835', headShade: '#c9b9a8', text: '#231f1d', quiet: '#4d4540', link: '#8a1c12', glow: '#e0432a',
      hue: { life: ['#a3240f', 0.75], honey: ['#c98a1a', 0.9], plum: ['#8a1c12', 0.8], avocado: ['#5a6b3a', 0.7], gray: ['#4d4540', 1] } },
    dark: { page: '#151110', box: '#231c1a', line: '#4a3a35', bar: '#5e110b', barText: '#ffe9d6', mark: '#f2b632', title: '#ff6a4d', titleShade: '#5e110b', head: '#f2b632', headShade: '#5e110b', text: '#f3e8df', quiet: '#b8a69b', link: '#ffb38a', glow: '#ff5a3c',
      hue: { life: ['#ea4e33', 0.35], honey: ['#f2b632', 0.9], plum: ['#ff6a4d', 0.8], avocado: ['#a8b860', 0.7], gray: ['#b8a69b', 1] } },
  },
  motel: {
    name: 'Motel dusk', free: false,
    fonts: { display: '"Bodoni Theme"', sans: '"Jost Theme"' }, corner: 16, shadow: 'glow', edge: 'line',
    light: { page: '#fbf1dc', box: '#fffaf0', line: '#ead9b6', bar: '#1d2f74', barText: '#fbf1dc', mark: '#ffcb7a', title: '#1d2f74', titleShade: '#ffcb7a', head: '#2b1838', headShade: '#ead9b6', text: '#2b1838', quiet: '#62506d', link: '#4a2463', glow: '#ffcb7a',
      hue: { life: ['#4a2463', 0.75], honey: ['#b5762a', 0.8], plum: ['#5b3f63', 1], avocado: ['#1d2f74', 0.8], gray: ['#62506d', 1] } },
    dark: { page: '#1c1430', box: '#261a3d', line: '#3e2e5c', bar: '#17286b', barText: '#fbf1dc', mark: '#ffcb7a', title: '#ffe1ad', titleShade: '#8a4a52', head: '#ffcb7a', headShade: '#5b3f63', text: '#fbf1dc', quiet: '#c9b8d6', link: '#a9cdea', glow: '#ffcb7a',
      hue: { life: ['#8a5fb0', 0.6], honey: ['#ffcb7a', 0.8], plum: ['#c58ad6', 0.8], avocado: ['#7bafd4', 0.8], gray: ['#c9b8d6', 1] } },
  },
  frog: {
    name: 'Frog pond', free: false,
    fonts: { display: '"Grandstander Theme"', sans: '"Nunito Variable"' }, corner: 20, shadow: 'none', edge: 'none',
    light: { page: '#e3f1cf', box: '#fbfff3', line: '#c4dca6', bar: '#23602b', barText: '#f4ffe6', mark: '#ffd447', title: '#23602b', titleShade: '#bfe08f', head: '#1d5f78', headShade: '#c4dca6', text: '#1c2b1a', quiet: '#3d5038', link: '#17506a', glow: '#8fdc4a',
      hue: { life: ['#23602b', 0.8], honey: ['#c43e0a', 0.9], plum: ['#1d5f78', 0.9], avocado: ['#23602b', 0.9], gray: ['#3d5038', 1] } },
    dark: { page: '#0c1f1a', box: '#14302a', line: '#2a5145', bar: '#07140f', barText: '#dff7c8', mark: '#8fdc4a', title: '#9be84f', titleShade: '#1f5a2a', head: '#7fd3e6', headShade: '#1f5a2a', text: '#eaf6e0', quiet: '#a5c2a8', link: '#7fd3e6', glow: '#8fdc4a',
      hue: { life: ['#4fae5a', 0.6], honey: ['#ff8a3c', 0.9], plum: ['#7fd3e6', 0.8], avocado: ['#8fdc4a', 0.9], gray: ['#a5c2a8', 1] } },
  },
  island: {
    name: 'Dream island', free: false,
    fonts: { display: '"Pixelify Theme"', sans: '"Figtree Theme"' }, corner: 0, shadow: 'none', edge: 'line', wide: true,
    light: { page: '#f6e7b8', box: '#fffbe9', line: '#dccb94', bar: '#1b6480', barText: '#fffbe9', mark: '#ffe08a', title: '#2a6336', titleShade: '#f2d07e', head: '#1b5a74', headShade: '#dccb94', text: '#2b2a1c', quiet: '#5a5333', link: '#1b5a74', glow: '#f2b84b',
      hue: { life: ['#1b5a74', 0.75], honey: ['#c98a1a', 0.8], plum: ['#2a6336', 0.9], avocado: ['#2f6b3c', 0.9], gray: ['#5a5333', 1] } },
    dark: { page: '#0f380f', box: '#0f380f', line: '#306230', bar: '#8bac0f', barText: '#0f380f', mark: '#0f380f', title: '#9bbc0f', titleShade: '#306230', head: '#9bbc0f', headShade: '#306230', text: '#9bbc0f', quiet: '#8bac0f', link: '#9bbc0f', glow: '#8bac0f',
      hue: { life: ['#5f9a3a', 0.7], honey: ['#9bbc0f', 1], plum: ['#9bbc0f', 0.8], avocado: ['#8bac0f', 0.9], gray: ['#8bac0f', 1] } },
  },
  // The owner's Southern swamp colors (Dec 16, 2026): magnolia, azalea, blush, Spanish moss, cypress and blackwater by
  // day; swamp night, azalea, dusk, moss, cypress and firefly after dark. Colors only, in the classic fonts and shapes.
  // Where each one goes is chosen for reading: white or blackwater on light azalea is under 4.5 to 1, so light buttons
  // and the bar are cypress and azalea is for the big page heading; light moss is too faint for words, so it is for lines.
  // Blush is too dark to hold the app's small gray words, green words and red error words (under 4.5 to 1), so light
  // boxes are magnolia with a moss edge, and blush is the shadow under the headings and the spot you are on.
  azalea: {
    name: 'Azalea Swamp Princess', free: false, hidden: true, // held back (Dec 24, 2026): take `hidden` out and run this to offer it
    fonts: { display: '"Fraunces Variable"', sans: '"Nunito Variable"' }, corner: 20, shadow: 'offset', edge: 'line',
    light: { page: '#FBF1EC', box: '#FBF1EC', line: '#9AA38B', bar: '#2F4A3A', barText: '#FBF1EC', mark: '#F6C4D6', title: '#D94F87', titleShade: '#F6C4D6', head: '#2F4A3A', headShade: '#F6C4D6', text: '#3B2A20', quiet: '#2F4A3A', link: '#2F4A3A', glow: '#D94F87',
      hue: { life: ['#2F4A3A', 0.9], honey: ['#D94F87', 0.8], plum: ['#D94F87', 1], avocado: ['#2F4A3A', 0.9], gray: ['#3B2A20', 1] } },
    dark: { page: '#18231D', box: '#2A3D31', line: '#7E8A72', bar: '#5E2A43', barText: '#FBF1EC', mark: '#F2D16B', title: '#F06BA0', titleShade: '#5E2A43', head: '#F2D16B', headShade: '#5E2A43', text: '#FBF1EC', quiet: '#F6C4D6', link: '#F06BA0', glow: '#F2D16B',
      hue: { life: ['#5E2A43', 0.7], honey: ['#F2D16B', 0.8], plum: ['#F06BA0', 1], avocado: ['#7E8A72', 0.9], gray: ['#7E8A72', 1] } },
  },
};

// ---- Color math: sRGB, OKLab and WCAG contrast ----
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgb2hex = (c) => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const unlin = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const lum = (h) => { const [r, g, b] = hex2rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function toLab(h) {
  const [r, g, b] = hex2rgb(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), H: Math.atan2(B, A) };
}
function fromLch(L, C, H) {
  const A = C * Math.cos(H), B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return { inGamut: rgb.every((v) => v >= -0.0005 && v <= 1.0005), hex: rgb2hex(rgb.map((v) => unlin(Math.min(1, Math.max(0, v))))) };
}
// A color with the theme color's hue, `chroma` strength, and the brightness (WCAG luminance) of `target`.
function shade(target, source, chroma) {
  const want = typeof target === 'number' ? target : lum(target), { H } = toLab(source);
  let lo = 0, hi = 1, out = target;
  for (let i = 0; i < 40; i += 1) {
    const L = (lo + hi) / 2;
    let C = chroma, c = fromLch(L, C, H);
    while (!c.inGamut && C > 0.001) { C *= 0.92; c = fromLch(L, C, H); }
    out = c.hex;
    if (lum(out) < want) lo = L; else hi = L;
  }
  return out;
}
const triplet = (h) => hex2rgb(h).map((v) => Math.round(v * 255)).join(' ');

// The palette one theme and mode makes.
export function palette(theme, mode) {
  const t = THEMES[theme][mode], out = {};
  for (const fam of ['life', 'honey', 'plum', 'avocado', 'gray']) {
    const [src, soft] = t.hue[fam], peak = Math.max(...Object.values(CLASSIC[fam]).map((h) => toLab(h).C));
    const srcC = toLab(src).C;
    for (const [k, h] of Object.entries(CLASSIC[fam])) out[`${fam}-${k}`] = shade(h, src, srcC * soft * Math.min(1, toLab(h).C / peak + 0.25));
  }
  // Dark words must read on the theme's own page, which may be lighter than the classic chocolate (Schoolroom's board).
  if (mode === 'dark') {
    const need = 4.6 * (lum(t.page) + 0.05) - 0.05;
    for (const k of [50, 100, 200, 300, 400]) if (lum(out[`life-${k}`]) < need) out[`life-${k}`] = shade(need, t.hue.life[0], toLab(t.hue.life[0]).C * t.hue.life[1] * 0.5);
  }
  out.coral = shade(CLASSIC.coral, t.hue.honey[0], toLab(t.hue.honey[0]).C);
  out.paper = t.page; out.night = t.page; out.card = t.box; out.cream = t.box; out.bar = t.bar;
  return out;
}

// Where the app's dark boxes sit: the theme's box, made darker if the app's faintest dark-mode words would not read on it.
function darkBox(theme, p) {
  let box = THEMES[theme].dark.box;
  const faint = [p['life-400'], p['life-300']];
  while (faint.some((f) => contrast(f, box) < 4.5) && lum(box) > 0.0005) box = rgb2hex(hex2rgb(box).map((v) => v * 0.93));
  return box;
}

// ---- The reading check: the pairs the app uses most, on the colors a theme changes outright ----
export function check(theme) {
  const bad = [], all = [];
  const say = (mode, what, fg, bg, min, was = Infinity) => { const r = contrast(fg, bg), ok = r >= min || r >= was - 0.05; all.push([mode, what, r, min, was, ok]); if (!ok) bad.push(`${theme} ${mode}: ${what} ${fg} on ${bg} is ${r.toFixed(2)} (needs ${min})`); };
  const L = palette(theme, 'light'), D = palette(theme, 'dark'), t = THEMES[theme];
  // The classic look's own value for the same pair: a pair that was already under the line there is not this theme's doing.
  const K = { paper: CLASSIC.paper, card: CLASSIC.card, night: CLASSIC.night, box: '#4a301b' };
  for (const fam of ['life', 'honey', 'plum', 'avocado', 'gray']) for (const [k, h] of Object.entries(CLASSIC[fam])) K[`${fam}-${k}`] = h;
  for (const bg of ['paper', 'card', 'life-50', 'life-100']) {
    for (const fg of ['gray-500', 'gray-600', 'gray-800', 'life-600', 'life-700', 'life-800', 'honey-700', 'avocado-600', 'plum-500']) say('light', `${fg} on ${bg}`, L[fg], L[bg], 4.5, contrast(K[fg], K[bg]));
    say('light', `red-600 on ${bg}`, CLASSIC.red[600], L[bg], 4.5);
  }
  say('light', 'white on button', '#ffffff', L['life-600'], 4.5);
  say('light', 'white on button top', '#ffffff', L['life-500'], 4.5);
  say('light', 'bar words', t.light.barText, t.light.bar, 4.5);
  say('light', 'page heading', t.light.title, t.light.page, 3);
  say('light', 'box heading on box', t.light.head, t.light.box, 3);
  say('light', 'box heading on page', t.light.head, t.light.page, 3);
  say('light', 'current spot', t.light.mark, t.light.bar, 3);
  const box = darkBox(theme, D);
  for (const bg of [['night', D.night], ['box', box], ['life-700', D['life-700']], ['life-800', D['life-800']]]) {
    for (const fg of ['life-50', 'life-100', 'life-200', 'life-300', 'life-400', 'honey-100']) say('dark', `${fg} on ${bg[0]}`, D[fg], bg[1], 4.5, contrast(K[fg], K[bg[0]]));
    say('dark', `red-300 on ${bg[0]}`, '#fca5a5', bg[1], 4.5);
  }
  say('dark', 'white on button', '#ffffff', D['life-600'], 4.5);
  // The Apple Watch and the Lock Screen (watchColors, below): timers on the page, and white on Next step.
  say('dark', 'watch timer on night', D['honey-400'], D.night, 4.5);
  say('dark', 'white on watch button', '#ffffff', D['life-500'], 4.5);
  say('dark', 'watch circle on life-800', D['honey-400'], D['life-800'], 3);
  say('dark', 'bar words', t.dark.barText, t.dark.bar, 4.5);
  say('dark', 'page heading', t.dark.title, t.dark.page, 3);
  say('dark', 'box heading on box', t.dark.head, box, 3);
  say('dark', 'box heading on page', t.dark.head, t.dark.page, 3);
  say('dark', 'current spot', t.dark.mark, t.dark.bar, 3);
  return { bad, all, box };
}

// ---- The Apple Watch and the iPhone's Lock Screen: a few of each theme's dark colors (ios/App/Shared/Look.swift) ----
export function watchColors(theme) {
  const p = theme ? palette(theme, 'dark') : { night: CLASSIC.night, 'honey-400': CLASSIC.honey[400], ...Object.fromEntries(Object.entries(CLASSIC.life).map(([k, h]) => [`life-${k}`, h])) };
  return { page: p.night, text: p['life-50'], soft: p['life-200'], button: p['life-500'], mark: p['honey-400'], row: p['life-800'] };
}

// ---- Message cards: the card a person sends in a chat (the owner's pick, "Paper", Dec 23, 2026) ----
// The theme's bar on top, then its paper, box, heading color, font and corner. The iPhone's Messages app draws it in
// Swift and the pages draw it on a canvas, both from what is written here, so the two match.
// Fonts are the files in ios/App/Messages/Fonts (scripts/make-card-fonts.py) and the pages' own font names.
const CARD_FONTS = {
  classic: { display: ['fraunces-600'], sans: 'nunito-600', bold: 'nunito-800', web: ['"Fraunces Card"', 600, '"Nunito Variable"', 600, 800] },
  plain: { display: ['inter-800'], sans: 'inter-500', bold: 'inter-800', web: ['"Inter Theme"', 800, '"Inter Theme"', 500, 800] },
  cyber: { display: ['space-mono-700'], sans: 'space-grotesk-500', bold: 'space-grotesk-700', web: ['"Space Mono Theme"', 700, '"Space Grotesk Theme"', 500, 700] },
  // The owner's printing has no accented letters: the second font fills those in.
  school: { display: ['my-print-bold', 'lexend-800'], sans: 'atkinson-400', bold: 'atkinson-700', web: ['"My Print Theme", "Lexend Theme"', 800, '"Atkinson Theme"', 400, 700] },
  term: { display: ['vt323-400'], sans: 'plex-mono-500', bold: 'plex-mono-700', web: ['"VT323 Theme"', 400, '"Plex Mono Theme"', 500, 700] },
  azalea: { display: ['fraunces-600'], sans: 'nunito-600', bold: 'nunito-800', web: ['"Fraunces Card"', 600, '"Nunito Variable"', 600, 800] },
  cute: { display: ['fredoka-700'], sans: 'nunito-600', bold: 'nunito-800', web: ['"Fredoka Theme"', 700, '"Nunito Variable"', 600, 800] },
};
// Two heading fonts run small, so the app sets them a size up (themeTouches.css). The cards do the same.
const CARD_BIGGER = { school: 1.25, term: 1.2 };
const CLASSIC_CARD = {
  light: { page: CLASSIC.paper, box: CLASSIC.card, line: CLASSIC.life[200], bar: CLASSIC.bar, barText: '#ffffff', title: '#c2470f', shade: '#f9d27a', head: '#2f6b2a', text: CLASSIC.gray[800], button: CLASSIC.life[600] },
  dark: { page: CLASSIC.night, box: '#4a301b', line: '#6b4a2b', bar: CLASSIC.bar, barText: '#ffffff', title: '#f9d27a', shade: '#c2470f', head: '#f9d27a', text: CLASSIC.life[50], button: CLASSIC.life[500] },
};
export function cardColors(id, mode) {
  if (id === 'classic') return CLASSIC_CARD[mode];
  const c = THEMES[id][mode], p = palette(id, mode);
  // The small heading (a day, "and 2 more") takes the theme's accent, as on the picked design.
  const head = id === 'plain' || id === 'term' ? c.link : id === 'school' && mode === 'dark' ? c.glow : c.head;
  const button = id === 'plain' && mode === 'light' ? c.link : p[mode === 'dark' ? 'life-500' : 'life-600'];
  return { page: c.page, box: mode === 'dark' ? check(id).box : c.box, line: c.line, bar: c.bar, barText: c.barText, title: c.title, shade: c.titleShade, head, text: c.text, button };
}
export const cardLooks = () => Object.fromEntries(['classic', ...Object.keys(THEMES)].map((id) => [id, {
  corner: THEMES[id]?.corner ?? 14, shadow: THEMES[id]?.shadow ?? 'offset', bigger: CARD_BIGGER[id] ?? 1, fonts: CARD_FONTS[id] ?? CARD_FONTS.classic,   // a new theme has the classic fonts until it is named above
  light: cardColors(id, 'light'), dark: cardColors(id, 'dark'),
}]));
export function checkCards() {
  const bad = [];
  let low = Infinity;
  for (const [id, look] of Object.entries(cardLooks())) for (const mode of ['light', 'dark']) {
    const c = look[mode];
    for (const [what, fg, bg, min] of [['words', c.text, c.box, 4.5], ['words on the page', c.text, c.page, 4.5], ['small heading', c.head, c.box, 4.5], ['title', c.title, c.box, 3], ['bar words', c.barText, c.bar, 4.5], ['white on the button', '#ffffff', c.button, 4.5]]) {
      const r = contrast(fg, bg);
      low = Math.min(low, r / min * 4.5);
      if (r < min) bad.push(`card ${id} ${mode}: ${what} ${fg} on ${bg} is ${r.toFixed(2)} (needs ${min})`);
    }
  }
  return { bad, low };
}
function cardSwift() {
  const text = (s) => JSON.stringify(s);
  const colors = (c) => `CardColors(${Object.entries(c).map(([k, h]) => `${k}: 0x${h.slice(1)}`).join(', ')})`;
  return `// Made by frontend/scripts/themes.mjs. Do not change by hand. How a message card looks in each theme, light and dark.
// The pages draw the same card from frontend/src/cardLooks.js, made at the same time.

struct CardColors {
    let page: UInt32
    let box: UInt32
    let line: UInt32
    let bar: UInt32
    let barText: UInt32
    let title: UInt32
    let shade: UInt32
    let head: UInt32
    let text: UInt32
    let button: UInt32
}

struct CardTheme {
    let corner: Double
    /// "offset" (a flat second color behind the title), "glow" or "none".
    let shadow: String
    /// How much larger this theme's headings are set.
    let bigger: Double
    /// Files in Fonts, without ".ttf". A second display font fills in letters the first lacks.
    let display: [String]
    let sans: String
    let bold: String
    let light: CardColors
    let dark: CardColors
}

let cardThemes: [String: CardTheme] = [
${Object.entries(cardLooks()).map(([id, x]) => `    ${text(id)}: CardTheme(
        corner: ${x.corner}, shadow: ${text(x.shadow)}, bigger: ${x.bigger},
        display: [${x.fonts.display.map(text).join(', ')}], sans: ${text(x.fonts.sans)}, bold: ${text(x.fonts.bold)},
        light: ${colors(x.light)},
        dark: ${colors(x.dark)}),`).join('\n')}
]
`;
}
function cardJs() {
  const looks = Object.fromEntries(Object.entries(cardLooks()).map(([id, x]) => {
    const [display, displayWeight, sans, weight, boldWeight] = x.fonts.web;
    return [id, { ...x, fonts: { display, displayWeight, sans, weight, boldWeight } }];
  }));
  return `// Made by scripts/themes.mjs. Do not change by hand. How a message card looks in each theme, light and dark (cardPicture.js draws it).\nexport const CARD_LOOKS = ${JSON.stringify(looks, null, 1)};\n`;
}

// ---- Writing the CSS ----
const SHADOW = {
  none: { title: '0 0 0', box: '0 0 0', shade: false },
  offset: { title: '2px 3px 0', box: '1px 2px 0', shade: true },
  glow: { title: '0 0 10px', box: '0 0 8px', shade: true },
};
function block(theme, mode) {
  const t = THEMES[theme], c = t[mode], p = palette(theme, mode), s = SHADOW[t.shadow];
  const v = Object.entries(p).map(([k, h]) => `--c-${k}: ${triplet(h)};`);
  const box = mode === 'dark' ? check(theme).box : c.box;
  v.push(`--look-title: ${c.title}; --look-title-shade: ${s.shade ? c.titleShade : 'transparent'};`);
  v.push(`--look-first: ${c.head}; --look-first-shade: ${s.shade ? c.headShade : 'transparent'};`);
  v.push(`--look-second: ${c.head}; --look-second-shade: ${s.shade ? c.headShade : 'transparent'};`);
  v.push(`--look-shadow-size: ${s.title}; --look-box-shadow-size: ${s.box};`);
  v.push(`--look-box: ${box}; --look-rule: ${c.line}; --look-corner: ${t.corner}px;`);
  v.push(`--t-bar: ${c.bar}; --t-bar-text: ${triplet(c.barText)}; --t-mark: ${c.mark}; --t-mark-rgb: ${triplet(c.mark)}; --t-glow: ${c.glow}; --t-line: ${c.line}; --t-link: ${c.link}; --t-title: ${c.title}; --t-rain: ${c.rain ?? c.barText}; --t-heart: ${c.s1 ?? c.mark};`);
  if (mode === 'light') v.push(`--font-display: ${t.fonts.display}; --font-sans: ${t.fonts.sans};`);
  const sel = mode === 'dark' ? `html[data-theme='${theme}'].dark` : `html[data-theme='${theme}']`;
  return `${sel} {\n  ${v.join('\n  ')}\n}`;
}

/**
 * The sticker looks, one for each theme (and the classic look): the colors a printed sticker takes from the theme's light
 * colors. The bar is the sticker's background, with the bar's words on it; the code is always dark on a light tile. The
 * stripe is four of the theme's own colors. core/src/stickerThemes.ts is made from this; the code check below makes
 * sure each code keeps at least 7 to 1 between its dark and light (the same floor as frontend/src/qr.js).
 */
const labDist = (a, b) => { const x = toLab(a), y = toLab(b); return Math.hypot(x.L - y.L, x.C * Math.cos(x.H) - y.C * Math.cos(y.H), x.C * Math.sin(x.H) - y.C * Math.sin(y.H)); };
/** Four of the theme's own colors that can be told apart, and from the sticker's background, where the theme has them. */
function stripeOf(t) {
  const c = t.light;
  const pool = [c.title, c.mark, c.head, c.link, c.glow, c.s1, c.rain, c.line, c.barText, t.light.hue.honey?.[0], t.light.hue.plum?.[0], t.light.hue.avocado?.[0], t.light.hue.life?.[0]].filter(Boolean).map((x) => x.toLowerCase());
  const out = [];
  for (const min of [0.12, 0.08, 0.04]) {
    for (const x of pool) if (out.length < 4 && labDist(x, c.bar) > min && out.every((y) => labDist(x, y) > min)) out.push(x);
  }
  while (out.length < 4) out.push(out[out.length - 1] ?? c.mark.toLowerCase());
  return out;
}

export function stickerLooks() {
  const looks = [{ id: 'classic', name: 'Life Is', bg: CLASSIC.bar, text: '#ffffff', accent: '#f2ce47', tile: CLASSIC.life[50], ink: CLASSIC.life[800], stripe: ['#60304f', '#3a742f', '#f2ce47', '#e7602c'], page: CLASSIC.paper, line: CLASSIC.life[200], title: CLASSIC.life[800], head: CLASSIC.life[800], quiet: CLASSIC.gray[600], glow: '#f2ce47', link: CLASSIC.life[600] }];
  for (const [id, t] of Object.entries(THEMES)) {
    if (t.hidden) continue;
    const c = t.light;
    looks.push({ id, name: t.name, bg: c.bar, text: c.barText, accent: c.mark, tile: c.box, ink: c.text, page: c.page, line: c.line, title: c.title, head: c.head, quiet: c.quiet, glow: c.glow ?? c.title, link: c.link ?? c.title, stripe: [] });
  }
  return looks.map((l) => ({ ...l, ...Object.fromEntries(['bg', 'text', 'accent', 'tile', 'ink', 'page', 'line', 'title', 'head', 'quiet', 'glow', 'link'].map((k) => [k, l[k].toLowerCase()])), stripe: l.stripe.map((x) => x.toLowerCase()) }));
}

export function css() {
  const head = '/* Made by scripts/themes.mjs from the theme colors there. Do not change by hand: change the script and run it. */\n';
  return head + Object.keys(THEMES).map((k) => `/* ${THEMES[k].name} */\n${block(k, 'light')}\n${block(k, 'dark')}`).join('\n\n') + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const only = process.argv.includes('--check');
  if (!only) {
    writeFileSync(new URL('../src/themes.css', import.meta.url), css());
    // The list Settings shows: names, free or not, fonts, and a few flat colors for each sample.
    const list = Object.entries(THEMES).map(([id, t]) => ({ id, name: t.name, free: t.free, ...(t.hidden ? { hidden: true } : {}), display: t.fonts.display, sans: t.fonts.sans,
      light: { page: t.light.page, box: t.light.box, bar: t.light.bar, barText: t.light.barText, title: t.light.title, text: t.light.text },
      dark: { page: t.dark.page, box: check(id).box, bar: t.dark.bar, barText: t.dark.barText, title: t.dark.title, text: t.dark.text } }));
    writeFileSync(new URL('../src/themeList.js', import.meta.url), `// Made by scripts/themes.mjs. Do not change by hand.\nexport const THEME_LIST = ${JSON.stringify(list, null, 1)};\n`);
  }
  if (!only) {
    const colors = { classic: watchColors(null), ...Object.fromEntries(Object.keys(THEMES).map((k) => [k, watchColors(k)])) };
    writeFileSync(new URL('../src/device/watchColors.js', import.meta.url), `// Made by scripts/themes.mjs. Do not change by hand. Each theme's dark colors for the Apple Watch and the Lock Screen.\nexport const WATCH_COLORS = ${JSON.stringify(colors, null, 1)};\n`);
    writeFileSync(new URL('../src/cardLooks.js', import.meta.url), cardJs());
    writeFileSync(new URL('../src/stickerLooks.js', import.meta.url), `// Made by scripts/themes.mjs. Do not change by hand. The colors a printed sticker takes from each theme (the sticker maker's preview).\nexport const STICKER_LOOKS = ${JSON.stringify(stickerLooks(), null, 1)};\n`);
    writeFileSync(new URL('../../core/src/stickerThemes.ts', import.meta.url), `// Made by frontend/scripts/themes.mjs from the theme colors there. Do not change by hand.\n// The colors a printed sticker takes from each theme (light colors only, so the code stays dark on light).\nexport type StickerLook = { id: string; name: string; bg: string; text: string; accent: string; tile: string; ink: string; page: string; line: string; title: string; head: string; quiet: string; glow: string; link: string; stripe: string[] };\nexport const STICKER_LOOKS: StickerLook[] = ${JSON.stringify(stickerLooks(), null, 1)};\n`);
    writeFileSync(new URL('../ios/App/Messages/CardLooks.swift', import.meta.url), cardSwift());
  }
  let bad = [];
  for (const l of stickerLooks()) {
    const codeGap = contrast(l.ink, l.tile), words = contrast(l.text, l.bg);
    if (codeGap < 7) bad.push(`sticker ${l.id}: the code is ${codeGap.toFixed(2)} to 1 (needs 7)`);
    if (words < 4.5) bad.push(`sticker ${l.id}: words on the sticker are ${words.toFixed(2)} to 1 (needs 4.5)`);
    for (const k of ['title', 'head', 'quiet']) if (l.id !== 'classic' && contrast(l[k], l.tile) < 4.5) bad.push(`sticker ${l.id}: ${k} words on the card are ${contrast(l[k], l.tile).toFixed(2)} to 1 (needs 4.5)`);
    if (contrast(l.accent, l.bg) < 3) bad.push(`sticker ${l.id}: the small gold words are ${contrast(l.accent, l.bg).toFixed(2)} to 1 (needs 3)`);
  }
  for (const k of Object.keys(THEMES)) {
    const r = check(k); bad = bad.concat(r.bad);
    const low = Math.min(...r.all.map((x) => x[2]));
    console.log(`${r.bad.length ? 'FAIL' : 'PASS'} ${k}: ${r.all.length} pairs, lowest ${low.toFixed(2)}`);
  }
  const cards = checkCards();
  bad = bad.concat(cards.bad);
  console.log(`${cards.bad.length ? 'FAIL' : 'PASS'} message cards: every theme, light and dark, lowest ${cards.low.toFixed(2)}`);
  for (const b of bad) console.log('  ' + b);
  if (bad.length) process.exit(1);
}

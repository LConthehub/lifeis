// A color as the variable that holds it (see src/colors.css), in the form Tailwind needs for see-through shades (bg-card/70).
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const steps = (name, list) => Object.fromEntries(list.map((n) => [n, v(`${name}-${n}`)]));

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  // The person chooses: Light, Dark or "same as this device". index.html puts the `dark` class on <html> before the
  // page draws (see the script there), and Settings > Look changes it.
  darkMode: 'class',
  theme: {
    extend: {
      // THE COLOURS LIVE IN src/colors.css (and in docs/build-site.mjs for the website). Each name below reads a CSS
      // variable there, so a set of colors picked in Settings > Look (Azalea Swamp Princess) changes them all at once.
      // The usual base is chocolate browns on cream; the accents (plum, green, gold, orange) come from the owner's own
      // artwork and are used sparingly. Lightness is chosen so words pass WCAG AA: check with node e2e/redesign-shots.mjs
      // and node e2e/azalea-shots.mjs (each audits every word on the main pages).
      colors: {
        // "life" runs from cream paper (50) down to chocolate (900). 600 carries white text on buttons, 800 is the heading
        // brown, 50 and 100 are the soft backgrounds. In dark mode 900, 800 and 700 are the chocolate backgrounds and
        // 50 to 400 are the cream and toffee words.
        life: steps('life', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
        // Harvest gold, orange and a deep rust (700: white or cream text sits on it).
        honey: steps('honey', [100, 400, 500, 700]),
        // The mushroom-cap orange.
        coral: v('coral'),
        cream: v('cream'),
        card: v('card'),
        // The page behind the sheet: light, and the dark chocolate night.
        paper: v('paper'),
        night: v('night'),
        // The artwork's accents: plum (a tint for dark mode), and green for the section you are in and for success.
        plum: steps('plum', [500, 300]),
        avocado: steps('avocado', [100, 400, 600, 800]),
        // A red for mistakes that reads at 4.5 to 1 on the cream.
        red: steps('red', [600]),
        // Greys with a little brown in them.
        gray: steps('gray', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
      },
      backgroundImage: {
        // The header, the phone's bottom menu and the section menu: one flat wood brown, where white text reads well. Flat,
        // not a fade (owner, Dec 3, 2026: "too much gradient doesn't say 70s"). Kept as a background image so the wavy
        // strip under the bar, which wears the same color through a mask, matches it exactly.
        'life-bar': 'linear-gradient(var(--bar), var(--bar))',
        // The artwork's stripe order, as plain flat bands: plum, green, gold, orange, cream. A placeholder for the owner's wave.
        'life-all': 'linear-gradient(180deg, #60304f 0 20%, #3a742f 20% 40%, #f2ce47 40% 60%, #e7602c 60% 80%, #f5e8cd 80% 100%)',
        'life-sunrise': 'linear-gradient(135deg, #60304f 0 20%, #3a742f 20% 40%, #f2ce47 40% 60%, #e7602c 60% 80%, #f5e8cd 80% 100%)',
      },
      fontFamily: {
        // Everything else: Nunito, rounded like the Soft Fraunces, also bundled with the app (SIL Open Font License).
        sans: ['"Nunito Variable"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        // Headings and the name: Fraunces, soft and a little wonky, from the font files bundled with the app.
        display: ['"Fraunces Variable"', 'Georgia', 'Cambria', 'serif'],
      },
      borderRadius: { '2xl': '1.25rem', '3xl': '1.75rem' },
    },
  },
  plugins: [],
};

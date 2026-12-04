// Draws the wavy bands that hang under the top bar, and writes them as two small pictures in frontend/public/art/.
//
//   node scripts/make-wave.mjs              the look the app uses (LOOK below)
//   node scripts/make-wave.mjs --all <dir>  every look in LOOKS, into <dir>, for comparing samples
//
// The owner's rule is that Life Is has no drawn or generated art. The wavy bands are the one exception (owner, Dec 3,
// 2026): they may be drawn in code. So the shape is plain arithmetic, kept here where it can be read and re-tuned: one
// flowing line, and bands that follow it side by side like the stripes of a wide brush, in the artwork's colors and order.
// Nothing here is traced or copied from a picture. Run it again after changing a number, and commit the two files.
//
//   wave-bands.svg  the colored bands, see-through above and below them
//   wave-edge.svg   the outline: everything from the top of the strip down to the lower edge of the last band. The page
//                   uses it to cut the top bar's own color off along the wave (see .wave-edge in frontend/src/index.css)
//
// Both repeat left to right with no seam, and both are drawn to the same box, so they always line up.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// The artwork's bands, from the top bar down: the invitation's order turned around (owner, Dec 3, 2026: "Reverse the
// order"). The bar itself stands in for the brown band of the invitation.
const BANDS = ['#e7602c', '#f2ce47', '#3a742f', '#60304f']; // orange, gold, green, plum
const BETWEEN = '#f5e8cd'; // the thin cream line between bands

// One repeat is LENGTH wide. The line is a few slow swells laid over each other, each fitting a whole number of times
// into one repeat (that is what makes the ends meet): [how many fit, how tall next to the others, where it starts].
// One swell alone is an even ripple; the others make it wander a little, the way a line drawn by hand does.
const LENGTH = 1200;
const SWELLS = [[8, 1, 0.4], [5, 0.42, 2.1], [3, 0.25, 4.0]];

// The looks. All sizes are in the picture's own units: one unit is one pixel on a phone, a little more on wider screens.
//   rise  how far the line climbs and falls, top to bottom
//   band  how thick each colored band is
//   gap   how thick the cream line between bands is
//   swells  (calm looks only) their own slower, smoother line in place of SWELLS
// The owner asked for smaller, calmer waves (Dec 3, 2026): "calm" and "still" are the two calmer tries.
const CALM_SWELLS = [[4, 1, 0.4], [3, 0.3, 2.1]];
const LOOKS = {
  still: { rise: 3, band: 2.5, gap: 0.75, swells: CALM_SWELLS },
  calm: { rise: 5, band: 3, gap: 0.75, swells: CALM_SWELLS },
  gentle: { rise: 5, band: 2.5, gap: 0.75 },
  ribbon: { rise: 10, band: 4, gap: 1 },
  bold: { rise: 18, band: 6, gap: 1.5 },
};
const LOOK = 'calm'; // the owner's pick from phone samples, Dec 3, 2026

const TOP = 1.5; // the bar's color always fills at least this much at the top, so the strip joins the bar with no line
const STEPS = 96; // pieces of curve in one repeat
const r = (v) => String(+v.toFixed(2));

/** The flowing line for a look: its height at x, and how steeply it runs there. */
function lineFor({ rise, swells = SWELLS }) {
  const turn = (n, x) => (2 * Math.PI * n * x) / LENGTH;
  const raw = (x) => swells.reduce((sum, [n, tall, start]) => sum + tall * Math.sin(turn(n, x) + start), 0);
  const rawSlope = (x) => swells.reduce((sum, [n, tall, start]) => sum + tall * ((2 * Math.PI * n) / LENGTH) * Math.cos(turn(n, x) + start), 0);
  let low = Infinity, high = -Infinity;
  for (let x = 0; x <= LENGTH; x += 0.25) { const v = raw(x); low = Math.min(low, v); high = Math.max(high, v); }
  const scale = rise / (high - low);
  return { y: (x) => TOP + (raw(x) - low) * scale, slope: (x) => rawSlope(x) * scale };
}

/** The line as smooth curves, running a little past both ends of the repeat so the bands reach the edges. */
const PAST = 4; // pieces of curve past each end
function pathFor(line) {
  const step = LENGTH / STEPS;
  const from = -PAST * step;
  let d = `M${r(from)},${r(line.y(from))}`;
  for (let i = 0; i < STEPS + 2 * PAST; i += 1) {
    const x0 = from + i * step, x1 = x0 + step;
    const before = `${r(x1 - step / 3)},${r(line.y(x1) - (line.slope(x1) * step) / 3)} ${r(x1)},${r(line.y(x1))}`;
    d += i === 0 ? `C${r(x0 + step / 3)},${r(line.y(x0) + (line.slope(x0) * step) / 3)} ${before}` : `S${before}`;
  }
  return { d, from, to: from + (STEPS + 2 * PAST) * step };
}

/** The tightest bend of the line, as the radius of the circle that fits it. The bands must be thinner than this. */
function tightestBend(line) {
  let tight = Infinity;
  for (let x = 0; x <= LENGTH; x += 0.5) {
    const s = line.slope(x), bend = Math.abs(line.slope(x + 0.01) - line.slope(x - 0.01)) / 0.02;
    if (bend > 1e-9) tight = Math.min(tight, (1 + s * s) ** 1.5 / bend);
  }
  return tight;
}

function draw(name) {
  const look = LOOKS[name];
  const line = lineFor(look);
  const { d, from, to } = pathFor(line);
  const deep = BANDS.length * (look.band + look.gap); // from the line down to the lower edge of the last band
  const height = Math.ceil(TOP + look.rise + deep + 0.5);
  const tight = tightestBend(line);
  if (tight < deep * 1.5) throw new Error(`${name}: the line bends too tightly (${tight.toFixed(0)}) for bands ${deep} deep`);
  if (deep + 2 > (PAST * LENGTH) / STEPS) throw new Error(`${name}: the bands are deeper than the line runs past the ends`);
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LENGTH} ${height}" width="${LENGTH}" height="${height}" preserveAspectRatio="none">`;

  // The bands are one line drawn again and again with a narrower and narrower brush, the last color drawn first, so
  // each band keeps its thickness however the line turns. Only the part below the line is kept.
  const strokes = [];
  let reach = deep + 2; // the last band runs a little past the outline, so the outline alone makes its lower edge
  for (let i = BANDS.length - 1; i >= 0; i -= 1) {
    strokes.push(`<use href="#l" stroke="${BANDS[i]}" stroke-width="${r(2 * reach)}"/>`);
    reach = (i + 1) * look.gap + i * look.band; // the cream line above this band starts here
    strokes.push(`<use href="#l" stroke="${BETWEEN}" stroke-width="${r(2 * reach)}"/>`);
    reach -= look.gap;
  }
  const bands = `${open}<defs><path id="l" d="${d}"/><clipPath id="b"><path d="${d}L${r(to)},${height + 9}L${r(from)},${height + 9}Z"/></clipPath></defs>`
    + `<g clip-path="url(#b)" fill="none">${strokes.join('')}</g></svg>\n`;
  const edge = `${open}<path d="${d}L${r(to)},${-deep - 9}L${r(from)},${-deep - 9}Z" stroke="#000" stroke-width="${r(2 * deep)}"/></svg>\n`;
  return { bands, edge, height, deep, tight };
}

const all = process.argv.indexOf('--all');
if (all > -1) {
  const dir = path.resolve(process.argv[all + 1]);
  mkdirSync(dir, { recursive: true });
  for (const name of Object.keys(LOOKS)) {
    const made = draw(name);
    writeFileSync(path.join(dir, `${name}-bands.svg`), made.bands);
    writeFileSync(path.join(dir, `${name}-edge.svg`), made.edge);
    console.log(`${name}: ${LENGTH} x ${made.height}, bands ${made.deep} deep, tightest bend ${made.tight.toFixed(0)}, ${made.bands.length} + ${made.edge.length} bytes`);
  }
} else {
  const dir = path.join(here, '..', 'frontend', 'public', 'art');
  const made = draw(LOOK);
  writeFileSync(path.join(dir, 'wave-bands.svg'), made.bands);
  writeFileSync(path.join(dir, 'wave-edge.svg'), made.edge);
  console.log(`${LOOK}: ${LENGTH} x ${made.height} (--wave-h in frontend/src/index.css starts at ${made.height}px on a phone), ${made.bands.length} + ${made.edge.length} bytes`);
}

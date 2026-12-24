/**
 * The message card as a picture, for phones whose Messages can't hold a real card (Android). The same "Paper" card the
 * iPhone's Messages app draws (ios/App/Messages/CardPicture.swift): the theme's bar on top, then its paper, box,
 * heading color, font and corner. Colors, corners and fonts come from cardLooks.js, made by scripts/themes.mjs.
 *
 * Nobody can tap a picture, so a dinner vote asks for a number and "Can you grab this?" asks for a yes. The same
 * card in plain words (cardWords) goes along with it, for apps that keep both and for people who can't see the picture.
 *
 * A card: { kind: 'list' | 'event' | 'recipe' | 'vote' | 'grab', title, lines, steps, day, time, options }
 */
import { CARD_LOOKS } from './cardLooks.js';
import frauncesCard from './fonts/fraunces-card-600.woff2?url';
import { plural, t } from './lang.js';

const WIDTH = 300;
const PIXELS = 1080;   // the finished picture's width: clear on any phone, small to send

const flat = (words) => String(words ?? '').replace(/\s+/g, ' ').trim();
const kindWords = (kind) => ({ list: t('List'), event: t('Event'), recipe: t('Recipe'), vote: t('Dinner vote'), grab: t('Can you grab this?') }[kind] ?? '');

// Nobody can open a picture to see the rest, and some apps drop the words, so it holds more than the iPhone's card does.
const MOST_LINES = 30;
const MOST_INGREDIENTS = 20;

/** What the picture says. */
export function cardFace(card) {
  const lines = (card.lines ?? []).map(flat).filter(Boolean);
  const face = { kind: kindWords(card.kind), title: flat(card.title), rows: [], more: '', big: '', small: '' };
  if (card.kind === 'list') {
    face.rows = lines.slice(0, MOST_LINES).map((text) => ({ text, box: true }));
    if (lines.length > MOST_LINES) face.more = t('and {n} more', { n: lines.length - MOST_LINES });
  } else if (card.kind === 'recipe') {
    const steps = (card.steps ?? []).length;
    face.rows = lines.slice(0, MOST_INGREDIENTS).map((text) => ({ text }));
    face.more = [lines.length > MOST_INGREDIENTS && t('and {n} more', { n: lines.length - MOST_INGREDIENTS }), steps > 0 && plural(steps, '{n} step', '{n} steps')].filter(Boolean).join(', ');
  } else if (card.kind === 'event') {
    face.big = flat(card.day);
    face.small = flat(card.time);
  } else if (card.kind === 'vote') {
    face.rows = (card.options ?? []).map((text, i) => ({ text: `${i + 1}. ${flat(text)}` }));
    face.more = t('Reply with a number');
  } else if (card.kind === 'grab') face.more = t('Reply yes if you got it');
  return face;
}

/** The whole card in plain words. */
export function cardWords(card) {
  const lines = (card.lines ?? []).map(flat).filter(Boolean);
  const title = flat(card.title);
  if (card.kind === 'list') return [title, ...lines.map((l) => `- ${l}`)].join('\n');
  if (card.kind === 'recipe') {
    const steps = (card.steps ?? []).map(flat).filter(Boolean);
    return [title, lines.length && [t('Ingredients'), ...lines.map((l) => `- ${l}`)].join('\n'), steps.length && [t('Steps'), ...steps.map((s, i) => `${i + 1}. ${s}`)].join('\n')].filter(Boolean).join('\n\n');
  }
  if (card.kind === 'event') return [title, [flat(card.day), flat(card.time)].filter(Boolean).join(', ')].filter(Boolean).join('\n');
  if (card.kind === 'vote') return [`${title} ${t('Reply with a number')}:`, ...(card.options ?? []).map((o, i) => `${i + 1}. ${flat(o)}`)].join('\n');
  return `${t('Can you grab this?')} ${title}`;
}

/** The look showing on this device now (public/theme.js puts it on the page). */
export function lookNow() {
  const root = document.documentElement;
  const id = root.getAttribute('data-theme');
  return { id: CARD_LOOKS[id] ? id : 'classic', dark: root.classList.contains('dark') };
}

let fraunces = null;
async function fontsReady(fonts, face) {
  const said = `Life Is ${JSON.stringify(face)}`;
  try {
    if (!fraunces) { fraunces = new FontFace('Fraunces Card', `url(${frauncesCard})`, { weight: '600' }); document.fonts.add(fraunces); }
    await Promise.all([
      document.fonts.load(`${fonts.displayWeight} 20px ${fonts.display}`, said),
      document.fonts.load(`${fonts.weight} 20px ${fonts.sans}`, said),
      document.fonts.load(`${fonts.boldWeight} 20px ${fonts.sans}`, said),
    ]);
  } catch { /* the device's own font is used */ }
}

/** Words cut into lines that fit, at most `most` of them, the last one ending in "…" when there was more. */
function wrap(ctx, words, wide, most) {
  const out = [];
  let line = '';
  const fits = (s) => ctx.measureText(s).width <= wide;
  for (const word of words.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) { line = next; continue; }
    if (line) out.push(line);
    line = '';
    // One word wider than the line (a web address) is cut where it has to be.
    for (const letter of word) { if (line && !fits(line + letter)) { out.push(line); line = letter; } else line += letter; }
  }
  if (line) out.push(line);
  if (out.length <= most) return out;
  let last = [...out[most - 1]];
  while (last.length && !fits(`${last.join('').trimEnd()}…`)) last = last.slice(0, -1);
  return [...out.slice(0, most - 1), `${last.join('').trimEnd()}…`];
}

function box(ctx, x, y, w, h, corner) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(corner, h / 2));
}

/** Every step of the card, top to bottom. With `paint` false it only measures. Gives the full height. */
function lay(ctx, face, look, c, height, paint) {
  const { fonts, corner, shadow, bigger } = look;
  const display = (size) => `${fonts.displayWeight} ${size * bigger}px ${fonts.display}, system-ui, sans-serif`;
  const sans = (size) => `${fonts.weight} ${size}px ${fonts.sans}, system-ui, sans-serif`;
  const bold = (size) => `${fonts.boldWeight} ${size}px ${fonts.sans}, system-ui, sans-serif`;
  const fill = (color, draw) => { if (paint) { ctx.fillStyle = color; draw(); } };
  // One line of words, centered in a line `tall` high.
  const say = (words, x, y, tall, color, align = 'left') => {
    if (!paint) return;
    const m = ctx.measureText(words);
    ctx.fillStyle = color; ctx.textAlign = align;
    ctx.fillText(words, x, y + (tall + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
  };
  // Words that may take several lines. Gives the height they took.
  const put = (words, font, x, y, wide, most, tall, color) => {
    ctx.font = font;
    const lines = wrap(ctx, words, wide, most);
    lines.forEach((l, i) => say(l, x, y + i * tall, tall, color));
    return lines.length * tall;
  };

  fill(c.page, () => ctx.fillRect(0, 0, WIDTH, height));
  const bar = 40;
  fill(c.bar, () => ctx.fillRect(0, 0, WIDTH, bar));
  ctx.font = display(15);
  say('Life Is', 18, 0, bar, c.barText);
  const nameWide = ctx.measureText('Life Is').width;
  ctx.font = sans(14);
  say(wrap(ctx, face.kind, WIDTH - 48 - nameWide, 1)[0] ?? '', WIDTH - 18, 0, bar, c.barText, 'right');

  const edge = 12;
  const top = bar + 11;
  fill(c.line, () => { box(ctx, edge, top, WIDTH - edge * 2, height - top - 12, corner); ctx.fill(); });
  fill(c.box, () => { box(ctx, edge + 1, top + 1, WIDTH - edge * 2 - 2, height - top - 14, Math.max(corner - 1, 0)); ctx.fill(); });

  const x = edge + 15;
  const wide = WIDTH - x * 2;
  let y = top + 12;
  const titleTall = 23 * bigger * 1.16;
  const title = (dx, color) => put(face.title, display(23), x + dx, y + dx, wide, 4, titleTall, color);
  if (paint && shadow === 'offset') title(1.5, c.shade);
  if (paint && shadow === 'glow') {
    ctx.save(); ctx.shadowColor = c.shade; ctx.shadowBlur = 8 * (PIXELS / WIDTH); title(0, c.title); ctx.restore();
  }
  y += title(0, c.title) + 7;

  if (face.big) y += put(face.big, display(19), x, y, wide, 2, 19 * bigger * 1.25, c.head) + 1;
  if (face.small) y += put(face.small, sans(16), x, y, wide, 1, 23, c.text) + 2;
  for (const row of face.rows) {
    fill(c.line, () => ctx.fillRect(x, y, wide, 1));
    y += 7;
    if (row.box && paint) {
      ctx.strokeStyle = c.head; ctx.lineWidth = 2;
      box(ctx, x + 1, y + 4, 13, 13, Math.min(4, corner)); ctx.stroke();
    }
    y += put(row.text, sans(15), row.box ? x + 23 : x, y, row.box ? wide - 23 : wide, 2, 21, c.text) + 6;
  }
  if (face.more) {
    fill(c.line, () => ctx.fillRect(x, y, wide, 1));
    y += 8;
    y += put(face.more, bold(15), x, y, wide, 2, 21, c.head);
  }
  return Math.ceil(y + 12 + 12);
}

/** Draws the card and gives back the canvas. `look` is { id, dark }; without it, the one showing now. */
export async function drawCard(card, look = lookNow()) {
  const theme = CARD_LOOKS[look.id] ?? CARD_LOOKS.classic;
  const face = cardFace(card);
  await fontsReady(theme.fonts, face);
  const colors = theme[look.dark ? 'dark' : 'light'];
  const canvas = document.createElement('canvas');
  const scale = PIXELS / WIDTH;
  const height = lay(canvas.getContext('2d'), face, theme, colors, 0, false);
  canvas.width = PIXELS;
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  lay(ctx, face, theme, colors, height, true);
  return canvas;
}

export const cardBlob = async (card, look) => {
  const canvas = await drawCard(card, look);
  return new Promise((done, failed) => { canvas.toBlob((b) => (b ? done(b) : failed(new Error('no picture'))), 'image/png'); });
};

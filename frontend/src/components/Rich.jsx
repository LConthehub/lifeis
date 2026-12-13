import { Fragment } from 'react';

/**
 * A translated sentence with parts of the page dropped into its {names}: a link, a bold amount, a button.
 *   rich(t('Read {guide} first.'), { guide: <a href="/guide">the guide</a> })
 * The sentence is translated whole, so each language can put the part where it belongs.
 */
export const rich = (words, parts) => words.split(/(\{\w+\})/).map((piece, i) => {
  const name = piece.slice(1, -1);
  return /^\{\w+\}$/.test(piece) && name in parts ? <Fragment key={i}>{parts[name]}</Fragment> : piece;
});

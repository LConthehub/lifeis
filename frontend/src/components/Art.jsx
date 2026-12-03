// Decorative pictures come through here (the list is in ../art.js). A slot with no file renders nothing at all:
// no broken picture, no empty box. Only decoration, so hidden from screen readers.
import { ART } from '../art';
import { asset } from '../browserDemo.js';

export default function Art({ slot, className = '' }) {
  const file = ART[slot];
  if (!file) return null;
  return <img src={asset(`art/${file}`)} alt="" aria-hidden="true" draggable="false" className={className} />;
}

/** The wavy bands that hang under the top bar: the bar's own color runs down into a wave, then a thin cream line and the
 *  artwork's plum, green, gold and orange follow it. Below the last band it is see-through, so the page shows (and scrolls)
 *  right up to the wave. The two pictures are drawn by scripts/make-wave.mjs (the one kind of art that may be drawn in
 *  code: owner, Dec 3, 2026). Both repeat left to right and are sized by the strip's height (--wave-h in index.css), so
 *  the wave keeps its shape on every screen and only grows a little on wider ones. */
export function Wave() {
  const cut = `url(${asset('art/wave-edge.svg')})`;
  return (
    <div aria-hidden="true" className="wave-edge bg-life-bar" style={{ WebkitMaskImage: cut, maskImage: cut }}>
      <div style={{ backgroundImage: `url(${asset('art/wave-bands.svg')})` }} />
    </div>
  );
}

/** The colored stripe at the top of the sign-in card. Until the owner's wave is added it is plain
 *  straight bands (plum, green, gold, orange, cream); once ART.wave names a file, that picture tiles across it. */
export function Stripe({ className = '' }) {
  if (ART.wave) {
    return <div aria-hidden="true" className={`h-4 bg-repeat-x ${className}`} style={{ backgroundImage: `url(${asset(`art/${ART.wave}`)})`, backgroundSize: 'auto 100%' }} />;
  }
  return <div aria-hidden="true" className={`h-2.5 bg-life-all ${className}`} />;
}

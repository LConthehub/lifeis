// Decorative pictures come through here (the list is in ../art.js). A slot with no file renders nothing at all:
// no broken picture, no empty box. Only decoration, so hidden from screen readers.
import { ART } from '../art';
import { asset } from '../browserDemo.js';

export default function Art({ slot, className = '' }) {
  const file = ART[slot];
  if (!file) return null;
  return <img src={asset(`art/${file}`)} alt="" aria-hidden="true" draggable="false" className={className} />;
}

/** The stripe under the top bar: wide straight bands of plum, green, gold and orange with thin lines of the bar's brown
 *  between them (owner, Dec 3, 2026, chosen from phone samples over a wavy version). Flat color, 'life-stripe' in
 *  tailwind.config.js. */
export function BarStripe() {
  return <div aria-hidden="true" className="h-10 bg-life-stripe" />;
}

/** The colored stripe at the top of the sign-in card. Until the owner's wave is added it is plain
 *  straight bands (plum, green, gold, orange, cream); once ART.wave names a file, that picture tiles across it. */
export function Stripe({ className = '' }) {
  if (ART.wave) {
    return <div aria-hidden="true" className={`h-4 bg-repeat-x ${className}`} style={{ backgroundImage: `url(${asset(`art/${ART.wave}`)})`, backgroundSize: 'auto 100%' }} />;
  }
  return <div aria-hidden="true" className={`h-2.5 bg-life-all ${className}`} />;
}

import { useState } from 'react';
import { said, t } from '../lang.js';

/**
 * The lines of "things you make and do" (and the Car), as core sends them (core/src/life.ts, `lines`).
 * A line with an `area` is one check box. A line with `choices` (Arts and crafts, Outdoors) only opens and closes the choices
 * inside it: it is never saved and adds nothing itself. It starts open when something inside it is checked, and
 * unchecking it clears the choices inside, so nothing stays picked while it is out of sight.
 * Used by the guided setup (Start.jsx) and by Settings and "Choose everything myself" (LifeAreas.jsx).
 */
export default function HobbyLines({ lines, chosen, setChosen, rowClass, tickClass, showAbout = false, name = 'lines' }) {
  const [opened, setOpened] = useState([]);
  const inside = (line) => line.choices.map((c) => c.key);
  const isOpen = (line) => opened.includes(line.key) || line.choices.some((c) => chosen.includes(c.key));
  const toggle = (key) => setChosen((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));
  // A line stays open while its choices change, even when the last one is unchecked, so another can be picked.
  const toggleInside = (line, key) => {
    setOpened((list) => (list.includes(line.key) ? list : [...list, line.key]));
    toggle(key);
  };
  const toggleLine = (line) => {
    if (isOpen(line)) {
      setOpened((list) => list.filter((k) => k !== line.key));
      setChosen((list) => list.filter((k) => !inside(line).includes(k)));
    } else {
      setOpened((list) => [...list, line.key]);
    }
  };
  const about = (text) => (showAbout ? <span className="block text-xs text-gray-500 dark:text-life-300">{said(text)}</span> : null);

  return (
    <div className="space-y-2">
      {lines.map((line) => {
        if (!line.choices) {
          const on = chosen.includes(line.area);
          return (
            <label key={line.key} className={rowClass(on)}>
              <input type="checkbox" checked={on} onChange={() => toggle(line.area)} className={tickClass} />
              <span><span className="block font-medium text-gray-800 dark:text-life-50">{said(line.label)}</span>{about(line.about)}</span>
            </label>
          );
        }
        const open = isOpen(line);
        const id = `${name}-${line.key}-choices`;
        return (
          <div key={line.key} className="space-y-2">
            <label className={rowClass(open)}>
              <input type="checkbox" checked={open} aria-expanded={open} aria-controls={open ? id : undefined} onChange={() => toggleLine(line)} className={tickClass} />
              <span>
                <span className="block font-medium text-gray-800 dark:text-life-50">{said(line.label)}<span className="sr-only">, {t('opens its choices')}</span></span>
                {about(line.about)}
              </span>
            </label>
            {open && (
              <fieldset id={id} className="ml-3 space-y-1 border-l-2 border-life-100 pl-3 dark:border-life-700">
                <legend className="sr-only">{said(line.label)}</legend>
                {line.choices.map((c) => {
                  const on = chosen.includes(c.key);
                  return (
                    <label key={c.key} className={rowClass(on)}>
                      <input type="checkbox" checked={on} onChange={() => toggleInside(line, c.key)} className={tickClass} />
                      <span><span className="block text-gray-800 dark:text-life-50">{said(c.label)}</span>{about(c.about)}</span>
                    </label>
                  );
                })}
              </fieldset>
            )}
          </div>
        );
      })}
    </div>
  );
}

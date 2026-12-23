import { Fragment } from 'react';
import { noteParts } from '../noteLinks.js';

/**
 * What a person wrote in a note, with its web addresses as links. They open in the browser, outside the phone app, like
 * every other link to another site. Use it wherever a note is shown to read, and not inside a button, a link or a label.
 * The pieces are drawn as text and links, never as HTML, so nothing in a note can do more than be read or tapped.
 * Not for words from outside the house, such as mail or a recall notice: a link there is somebody else's.
 */
export default function NoteText({ of }) {
  return noteParts(of).map((part, i) => (part.href
    ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" data-note-link className="text-life-600 underline [overflow-wrap:anywhere] dark:text-life-200">{part.text}</a>
    : <Fragment key={i}>{part.text}</Fragment>));
}

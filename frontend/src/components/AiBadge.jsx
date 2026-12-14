import { t } from '../lang.js';

/**
 * The one mark every AI action carries (the chat, "Break it down for me", reading handwriting, reading a store photo),
 * so what uses the AI is easy to spot. Flat color only. Screen readers hear "AI".
 */
export default function AiBadge({ className = '' }) {
  return (
    <span className={`inline-flex items-center rounded bg-honey-100 px-1.5 text-[11px] font-semibold leading-5 text-honey-700 dark:bg-honey-700/40 dark:text-honey-100 ${className}`} data-ai-badge>
      {t('AI')}
    </span>
  );
}

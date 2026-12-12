import { t } from '../lang.js';

// Shown for a moment while a page's code loads the first time. Plain words, no picture.
export default function PageLoading() {
  return <p className="py-8 text-sm text-gray-600 dark:text-life-100" role="status">{t('Loading…')}</p>;
}

import { useEffect, useState } from 'react';
import axios from 'axios';
import Modal, { buttonClass, quietButtonClass, errorMessage } from './ui';
import PlacePicker from './PlacePicker';
import SpineReader from './SpineReader';
import { t } from '../lang.js';

/**
 * A whole shelf at once, from the Collection page, whether or not anything is on a shelf yet: say where the shelf is
 * (or name a new one), then take its photo. The reading and the checking are SpineReader's; nothing is saved until Save.
 */
export default function AddShelf({ onSaved, onClose }) {
  const [places, setPlaces] = useState([]);
  const [place, setPlace] = useState('');
  const [typed, setTyped] = useState(null);   // words typed that fit no one spot yet: Next waits for them
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch((err) => setError(errorMessage(err, t("Couldn't load your places. Try again.")))); }, []);
  const chosen = typeof place === 'number' ? places.find((p) => p.id === place) : null;

  if (reading && chosen) return <SpineReader spot={{ place_id: chosen.id, path: chosen.path }} onSaved={onSaved} onClose={onClose} />;
  return (
    <Modal title={t('Add a whole shelf')} onClose={onClose}>
      <div className="space-y-3" data-add-shelf>
        <p className="text-sm text-gray-700 dark:text-life-100">{t('Where is the shelf? Pick a spot, or type a new one such as Living room › Shelf 1.')}</p>
        <PlacePicker value={place} places={places} onPlaces={setPlaces} onChange={setPlace} onPending={setTyped} />
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setReading(true)} disabled={!chosen || !!typed} className={buttonClass}>{t('Next: take a photo')}</button>
          <button type="button" onClick={onClose} className={quietButtonClass}>{t('Cancel')}</button>
        </div>
      </div>
    </Modal>
  );
}

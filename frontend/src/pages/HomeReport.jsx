import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Picture from '../components/Picture';
import { money } from '../components/Records';
import { buttonClass, cardClass, quietButtonClass, errorMessage } from '../components/ui';
import PrintFrame, { PrintStyleChoice } from '../print/PrintFrame';
import { dateLocale, plural, t } from '../lang.js';
import { saidAmount, saidFormat, saidStarter } from '../saidThings.js';

const dayText = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
/** Dollars as typed ("1,200", "$50.5") to whole cents; null when nothing is typed, NaN when it is not an amount. */
const centsOf = (text) => {
  const typed = String(text).replace(/[$,\s]/g, '');
  if (typed === '') return null;
  return /^\d+(\.\d{0,2})?$/.test(typed) ? Math.round(Number(typed) * 100) : Number.NaN;
};

// What printing needs that the screen does not: each room can start a page, a table's headings come round again
// on every page, and a thing's row (with its photo) is never cut in two. Black on white, whatever the screen's colors.
const PRINT_RULES = `
.report-sheet table { border-collapse: collapse; width: 100%; }
.report-sheet th, .report-sheet td { overflow-wrap: anywhere; }
.report-sheet .serial { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
@media print {
  @page { margin: 0.6in; }
  .report-sheet { color: #000 !important; background: #fff !important; box-shadow: none !important; border-radius: 0 !important; font-size: 10pt; }
  .report-sheet a { color: #000 !important; text-decoration: none !important; }
  .report-sheet thead { display: table-header-group; }
  .report-sheet tr { break-inside: avoid; page-break-inside: avoid; }
  .report-sheet h3 { break-after: avoid; page-break-after: avoid; }
  .report-sheet.one-room-per-page .report-room + .report-room { break-before: page; page-break-before: always; }
}`;

/**
 * The home inventory: everything kept, room by room, with what each thing is, its make and model, serial number,
 * when and where it was bought, what it cost and is worth now, and a photo. What an insurer's claims adjuster asks
 * for after a fire, a flood or a theft. It is made here, on your own Life Is, and goes nowhere unless you send it.
 */
export default function HomeReport() {
  const [report, setReport] = useState(null);
  const [picked, setPicked] = useState(null);          // null: all rooms; else a list of room ids (0 is "no place yet")
  const [minText, setMinText] = useState('');
  const [withUnvalued, setWithUnvalued] = useState(true);
  const [insuredOnly, setInsuredOnly] = useState(false);
  const [withGuns, setWithGuns] = useState(false);
  const [photos, setPhotos] = useState(true);
  const [perPage, setPerPage] = useState(false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  const minCents = centsOf(minText);
  const minBad = Number.isNaN(minCents);
  const query = useMemo(() => {
    const params = {};
    if (picked) params.rooms = picked.join(',');
    if (minCents) params.min_cents = String(minCents);
    if (!withUnvalued) params.unvalued = '0';
    if (insuredOnly) params.insured = '1';
    if (withGuns) params.guns = '1';
    return params;
  }, [picked, minCents, withUnvalued, insuredOnly, withGuns]);

  useEffect(() => {
    if (minBad) return undefined;
    let wanted = true;
    const wait = setTimeout(() => {
      axios.get('/api/things/report', { params: query }).then(({ data }) => { if (wanted) setReport(data); }).catch(() => { if (wanted) setReport((was) => was ?? false); });
    }, report ? 250 : 0);
    return () => { wanted = false; clearTimeout(wait); };
  }, [query, minBad]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async () => {
    setProblem(''); setSaving(true);
    try {
      const { data, headers } = await axios.get('/api/things/report.csv', { params: query, responseType: 'arraybuffer' });
      const name = /filename="([^"]+)"/.exec(headers['content-disposition'] ?? '')?.[1] ?? `home-inventory-${report.day}.csv`;
      const { handOver } = await import('../device/handOver.js');
      await handOver(new Uint8Array(data), name);
    } catch (err) { setProblem(errorMessage(err, t("The spreadsheet couldn't be made just now"))); }
    setSaving(false);
  };

  if (report === null) return null;
  if (report === false) return <p className="text-sm text-gray-600 dark:text-life-200">{t("The inventory couldn't be made just now.")}</p>;
  const choiceName = (id) => report.choices.find((c) => c.id === id)?.name;
  const filtered = picked !== null || Boolean(minCents) || !withUnvalued || insuredOnly;
  const toggleRoom = (id) => setPicked((list) => { const has = list.includes(id); return has ? list.filter((x) => x !== id) : [...list, id]; });
  const nothing = report.things === 0;
  const atCost = report.rooms.reduce((n, r) => n + r.at_cost, 0);

  return (
    <div className="space-y-4">
      <style>{PRINT_RULES}</style>
      <div className="space-y-3 print:hidden">
        <Link to="/things" className="text-sm text-life-600 hover:underline dark:text-life-200">{t('← Things')}</Link>
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{t('Home inventory')}</h1>
        <p className="text-sm text-gray-600 dark:text-life-100">
          {t('What an insurer asks for after a fire, a flood or a theft: what you had, what it was worth, and proof. Keep a printed or saved copy somewhere other than home. This report and the spreadsheet are made on your own Life Is and go nowhere unless you send them.')}
          {report.things > 0 && report.unvalued > 0 && <> {plural(report.unvalued, '{n} of your {total} things has no price or value yet; open one and add its records.', '{n} of your {total} things have no price or value yet; open one and add its records.', { total: report.things })}</>}
        </p>

        {!nothing && (
          <section className={`${cardClass} space-y-2`} aria-label={t('Readiness')}>
            <h2 className="font-semibold text-life-800 dark:text-life-50">{t('How ready is it?')}</h2>
            <p className="text-sm text-gray-800 dark:text-life-50" data-ready>
              {t('{of}: {valued}, {photo}, {serial}.', {
                of: plural(report.things, 'Of {n} thing', 'Of {n} things'),
                valued: plural(report.valued, '{n} has a value', '{n} have a value'),
                photo: plural(report.with_photo, '{n} has a photo', '{n} have a photo'),
                serial: plural(report.with_serial, '{n} has a serial number', '{n} have a serial number'),
              })}
            </p>
            {report.neediest
              ? <Link to={`/things/places/${report.neediest.id}/walk`} className={`${buttonClass} inline-flex min-h-11 items-center`}>{t('Walk through {name}: most is missing there', { name: report.neediest.name })}</Link>
              : <p className="text-sm text-life-700 dark:text-life-200">{t('Every room has a photo, a value and a serial number for everything in it.')}</p>}
          </section>
        )}

        {report.warranties.length > 0 && (
          <section className={cardClass} aria-label={t('Warranties ending soon')}>
            <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Warranties ending soon')}</h2>
            <ul className="space-y-0.5 text-sm">
              {report.warranties.map((w) => <li key={w.id}><Link to={`/things/${w.id}`} className="text-gray-800 hover:underline dark:text-life-50">{w.name}</Link> <span className="text-xs text-honey-700">{w.days_left === 0 ? t('today') : plural(w.days_left, 'in {n} day', 'in {n} days')}</span></li>)}
            </ul>
          </section>
        )}

        {!nothing && (
          <section className={`${cardClass} space-y-3`} aria-label={t('What goes in the report')}>
            <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Choose what goes in it')}</h2>
            <fieldset className="space-y-1">
              <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Rooms')}</legend>
              <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="radio" name="rooms" checked={picked === null} onChange={() => setPicked(null)} className="h-4 w-4 accent-life-600" /> {t('All rooms')}</label>
              <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="radio" name="rooms" checked={picked !== null} onChange={() => setPicked((list) => list ?? report.choices.map((c) => c.id))} className="h-4 w-4 accent-life-600" /> {t('Only the rooms I choose')}</label>
              {picked !== null && (
                <ul className="grid gap-x-4 sm:grid-cols-2" aria-label={t('Rooms to include')}>
                  {report.choices.map((c) => (
                    <li key={c.id}><label className="flex min-h-11 items-center gap-2 pl-6 text-sm text-gray-800 dark:text-life-50">
                      <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggleRoom(c.id)} className="h-4 w-4 accent-life-600" /> {c.name} <span className="text-xs text-gray-500 dark:text-life-300">{c.things}</span>
                    </label></li>
                  ))}
                </ul>
              )}
            </fieldset>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('Only things worth at least (dollars)')}
                <input inputMode="decimal" value={minText} onChange={(e) => setMinText(e.target.value)} placeholder={t('No minimum')} aria-invalid={minBad}
                  className="min-h-11 w-full rounded-lg border border-life-200 bg-card px-3 py-2 text-sm text-gray-800 dark:border-life-700 dark:bg-life-800 dark:text-life-50" />
                {minBad && <span className="block text-red-600" role="alert">{t('An amount is a number, like 250 or 79.99')}</span>}
              </label>
              <div>
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={withUnvalued} onChange={(e) => setWithUnvalued(e.target.checked)} className="h-4 w-4 accent-life-600" /> {t('Include things with no value')}</label>
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={insuredOnly} onChange={(e) => setInsuredOnly(e.target.checked)} className="h-4 w-4 accent-life-600" /> {t('Only insured things')} <span className="text-xs text-gray-500 dark:text-life-300">{report.insured}</span></label>
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={withGuns} onChange={(e) => setWithGuns(e.target.checked)} className="h-4 w-4 accent-life-600" /> {t('Include my guns')} <span className="text-xs text-gray-500 dark:text-life-300">{t('guns and ammunition, with serial numbers')}</span></label>
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} className="h-4 w-4 accent-life-600" /> {t('With photos (they make it longer)')}</label>
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50"><input type="checkbox" checked={perPage} onChange={(e) => setPerPage(e.target.checked)} className="h-4 w-4 accent-life-600" /> {t('One room per page')}</label>
              </div>
            </div>
            {filtered && <p className="text-xs text-gray-600 dark:text-life-200">{picked
              ? plural(report.shown.things, 'Showing {n} thing of {total} in {rooms}.', 'Showing {n} things of {total} in {rooms}.', { total: report.things, rooms: picked.map(choiceName).filter(Boolean).join(', ') || t('no rooms') })
              : plural(report.shown.things, 'Showing {n} thing of {total}.', 'Showing {n} things of {total}.', { total: report.things })}</p>}
            <PrintStyleChoice />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!report.shown.things} onClick={() => window.print()} className={`${buttonClass} min-h-11`}>{t('Print or save as PDF')}</button>
              <button type="button" disabled={!report.shown.things || saving} onClick={download} className={`${quietButtonClass} min-h-11`}>{saving ? t('Making it…') : t('Download as a spreadsheet (CSV)')}</button>
            </div>
            <p className="text-xs text-gray-500 dark:text-life-300">{t('The spreadsheet has a row for each thing: room, where, what it is, make and model, serial number, when and where bought, cost, worth now, warranty, asset number and whether it is insured. Photos and papers are not in it.')}</p>
            {problem && <p className="text-sm text-red-600" role="alert">{problem}</p>}
          </section>
        )}
      </div>

      {/* The sheet itself: black on white whatever the page's colors. */}
      <PrintFrame phrase={t('Life is covered')} title={t('Home inventory')} className={`report-sheet space-y-5 rounded-xl bg-card print:bg-white p-4 text-black sm:p-6 ${perPage ? 'one-room-per-page' : ''}`} aria-label={t('The inventory')}>
        <header>
          <p className="text-sm text-gray-700">{t('Made on {day}', { day: dayText(report.day) })}</p>
          <p className="mt-1 text-sm" data-totals>
            {plural(report.things, '{n} thing · worth {worth} in all · {photos} with a photo · {receipts} with a receipt', '{n} things · worth {worth} in all · {photos} with a photo · {receipts} with a receipt', { worth: money(report.worth_cents), photos: report.with_photo, receipts: report.with_receipt })}
          </p>
          <p className="text-sm">{t('Cost {cost} in all · {n} with a serial number', { cost: money(report.price_cents), n: report.with_serial })}</p>
          {report.collection_copies > 0 && <p className="text-sm" data-collection-note>{plural(report.collection_copies, '{n} of them is a disc, record, book or cartridge from your Collection. Copies kept only on a server are not counted.', '{n} of them are discs, records, books or cartridges from your Collection. Copies kept only on a server are not counted.')}</p>}
          {report.unvalued > 0 && <p className="text-sm" data-unvalued>{plural(report.unvalued, '{n} thing has no value recorded, so the totals leave it out.', '{n} things have no value recorded, so the totals leave them out.')}</p>}
          {filtered && <p className="text-sm font-medium" data-shown>{plural(report.shown.things, 'This report shows {n} thing, worth {worth}.', 'This report shows {n} things, worth {worth}.', { worth: money(report.shown.worth_cents) })}</p>}
        </header>
        {nothing && <p className="text-sm text-gray-600">{t('Nothing is kept yet. Add your things, room by room, and they appear here.')}</p>}
        {!nothing && report.rooms.length === 0 && <p className="text-sm text-gray-600">{t('Nothing matches those choices.')}</p>}
        {report.rooms.map((room) => (
          <section key={room.id} className="report-room" aria-label={room.name}>
            <h3 className="border-b-2 border-gray-800 pb-0.5 font-semibold">{room.name}</h3>
            <p className="py-1 text-xs text-gray-800" data-room-totals>
              {plural(room.things, '{n} thing · cost {cost} · worth now {worth} · {photos} with a photo · {serials} with a serial number · {receipts} with a receipt', '{n} things · cost {cost} · worth now {worth} · {photos} with a photo · {serials} with a serial number · {receipts} with a receipt', { cost: money(room.price_cents), worth: `${money(room.worth_cents)}${room.at_cost > 0 ? ' *' : ''}`, photos: room.with_photo, serials: room.with_serial, receipts: room.with_receipt })}
            </p>
            <table className="w-full text-left text-xs sm:text-sm">
              <caption className="sr-only">{t('Things in {name}', { name: room.name })}</caption>
              <thead><tr className="text-[11px] text-gray-700">
                <th scope="col" className="py-1 font-medium">{t('Thing')}</th>
                <th scope="col" className="hidden py-1 pr-2 font-medium sm:table-cell print:table-cell">{t('Make, model, serial number')}</th>
                <th scope="col" className="hidden py-1 pr-2 font-medium sm:table-cell print:table-cell">{t('Bought')}</th>
                <th scope="col" className="hidden py-1 text-right font-medium sm:table-cell print:table-cell">{t('Cost')}</th>
                <th scope="col" className="py-1 text-right font-medium">{t('Worth now')}</th>
              </tr></thead>
              <tbody>
                {room.lines.map((l) => (
                  <tr key={l.id} className="border-t border-gray-300 align-top">
                    <td className="py-1.5 pr-2">
                      <div className="flex gap-2">
                        {photos && l.photo && <Picture src={`/api/things/items/${l.id}/photo`} alt={t('Photo of {name}', { name: l.name })} className="h-16 w-16 shrink-0 rounded object-cover" />}
                        <div className="min-w-0">
                          <Link to={l.collection ? `/media/${l.collection.media_id}` : `/things/${l.id}`} className="font-medium">{l.name}</Link>{l.amount !== 'some' && l.amount !== '1' && <span className="text-gray-700"> × {saidAmount(l.amount)}</span>}
                          <div className="text-[11px] text-gray-700">{[l.asset_no, saidFormat(saidStarter(l.kind)), l.where, l.insured && t('insured'), l.photo && t('photo'), l.receipt && t('receipt')].filter(Boolean).join(' · ')}</div>
                          <div className="text-[11px] text-gray-700 sm:hidden print:hidden">{[l.model, l.serial && <span key="s" className="serial">{t('S/N {serial}', { serial: l.serial })}</span>, l.bought_on, l.bought_at].filter(Boolean).reduce((out, part, i) => (i ? [...out, ' · ', part] : [part]), [])}</div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden py-1.5 pr-2 sm:table-cell print:table-cell">{l.model}{l.model && l.serial ? ', ' : ''}{l.serial && <span className="serial">{l.serial}</span>}</td>
                    <td className="hidden py-1.5 pr-2 sm:table-cell print:table-cell">{[l.bought_on, l.bought_at].filter(Boolean).join(' · ')}</td>
                    <td className="hidden whitespace-nowrap py-1.5 text-right sm:table-cell print:table-cell">{l.price_cents != null ? money(l.price_cents) : ''}</td>
                    <td className="whitespace-nowrap py-1.5 text-right">{l.worth_cents ? money(l.worth_cents) : ''}{l.value_cents === null && l.price_cents !== null && l.price_cents > 0 ? ' *' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        {atCost > 0 && (
          <p className="text-xs text-gray-700" data-footnote>{t('* Worth now is the value you gave. Where none was given, the thing is counted at what it cost ({n} here).', { n: atCost })}</p>
        )}
      </PrintFrame>
    </div>
  );
}

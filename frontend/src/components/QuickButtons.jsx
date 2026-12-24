import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import Icon from './Icon';
import CookingView from './CookingView';
import { t } from '../lang.js';
import { dishesToCook } from '../quickCook.js';

/**
 * The quick buttons (owner, Dec 23, 2026): Shop, Cook, and the project that is open right now.
 * On Home they are in the top bar: beside "Life is home" from 768px up, on a row of their own on a phone. On every other
 * page one gold button opens the same three.
 *
 * Shop opens the grocery list ready for the store (/groceries?shop=1). Cook opens cooking mode: the dish being cooked, else
 * the next meal planned today; with neither, the recipes. The third is the project marked "Working on it" that was touched
 * last, and it goes away when there is none. What each one opens comes from GET /api/home/quick (core/src/quick.ts).
 */

/** Said when cooking mode closes, so the page under it can show what changed. */
export const COOKED = 'lifeis:cooking-closed';

// Until Life Is answers (or when an older one can't), Shop and Cook are there and nothing is known to be open.
const USUAL = { shop: true, cook: true, cooking: null, meals: [], project: null };
const read = () => axios.get('/api/home/quick', { quiet: true, headers: { 'X-Background': '1' }, timeout: 6000 }).then(({ data }) => data);

/** A repair wears the wrench; any other project the hammer it has everywhere. */
const projectIcon = (project) => (/repair|\bfix/i.test(`${project.activity ?? ''} ${project.name}`) ? 'upkeep' : 'project');

export default function QuickButtons({ onHome }) {
  const [quick, setQuick] = useState(null);
  const [cooking, setCooking] = useState(null);          // what cooking mode was opened with, while it is open
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const look = useCallback(() => read().then((data) => { setQuick(data); return data; }).catch(() => null), []);
  // Asked again on each page, so a project just started or finished is right the next time the buttons are looked at.
  useEffect(() => { look(); }, [look, pathname]);
  const now = quick ?? USUAL;
  const busy = useRef(false);
  const cook = async () => {
    if (busy.current) return;
    busy.current = true;
    const dishes = dishesToCook((await look()) ?? now, new Date().getHours());
    busy.current = false;
    if (dishes.length > 0) setCooking(dishes); else navigate('/recipes');
  };
  const doneCooking = () => { setCooking(null); look(); window.dispatchEvent(new Event(COOKED)); };
  const none = !now.shop && !now.cook && !now.project;
  return (
    <>
      {!none && (onHome ? <Row now={now} onCook={cook} /> : <GoldButton now={now} onCook={cook} onOpen={look} />)}
      {cooking && <CookingView starts={cooking} onDone={doneCooking} />}
    </>
  );
}

// The gold and the green are the bar's own accents. A theme colors the green one the way it marks the section you are in (themeTouches.css).
const GOLD = 'bg-honey-400 text-life-900 hover:brightness-105';
const OPEN = 'quick-open bg-avocado-100 text-avocado-800 hover:brightness-105';

/** Home: the buttons with words on each, beside "Life is home" or, on a phone, on the next line. A long project name is cut to fit. */
function Row({ now, onCook }) {
  // Small to look at, 44px to tap: the clear top and bottom edges are part of the button but take no color.
  const shape = 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border-y-[6px] border-transparent bg-clip-padding px-3 text-sm font-bold';
  return (
    <nav aria-label={t('Quick buttons')} data-quick-row className="order-4 flex w-full min-w-0 justify-start gap-2 md:order-none md:ml-1 md:w-auto">
      {now.shop && <Link to="/groceries?shop=1" data-quick="shop" className={`${shape} ${GOLD} flex-none`}><Icon of="cart" />{t('Shop')}</Link>}
      {now.cook && <button type="button" onClick={onCook} data-quick="cook" className={`${shape} ${GOLD} flex-none`}><Icon of="cookpot" />{t('Cook')}</button>}
      {now.project && (
        <Link to={`/projects/${now.project.id}`} data-quick="open" aria-label={t('Open {name}', { name: now.project.name })} className={`${shape} ${OPEN} min-w-0 sm:max-w-xs`}>
          <Icon of={projectIcon(now.project)} /><span className="truncate" title={now.project.name}>{now.project.name}</span>
        </Link>
      )}
    </nav>
  );
}

/** Every other page: one gold button, and right under it the same choices. It closes on a choice, a tap elsewhere, Escape, or a new page. */
function GoldButton({ now, onCook, onOpen }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const { pathname, search } = useLocation();
  const menu = useRef(null);
  useEffect(() => { setOpen(false); }, [pathname, search]);
  // The menu's right edge lines up with the button's. Where that would put it off the left of the screen (a phone), it
  // moves right just far enough to fit.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const button = box.current.getBoundingClientRect();
      menu.current.style.right = `${Math.min(0, button.right - menu.current.offsetWidth - 8)}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const row = 'flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-1 text-left text-base font-bold';
  const plain = `${row} text-white hover:bg-white/15`;
  return (
    <div ref={box} className="relative print:hidden" data-quick-gold>
      <button type="button" aria-expanded={open} aria-label={t('Quick buttons')} onClick={() => { if (!open) onOpen(); setOpen(!open); }}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full">
        <span className={`flex h-9 w-9 items-center justify-center rounded-full ${GOLD}`}><Icon of="quick" size={20} /></span>
      </button>
      {open && (
        <nav ref={menu} aria-label={t('Quick buttons')} data-quick-menu className="absolute top-full z-40 mt-1 w-60 max-w-[calc(100vw-1rem)] space-y-1 rounded-2xl bg-life-bar p-2 text-white shadow-xl ring-1 ring-white/20">
          {now.shop && <Link to="/groceries?shop=1" data-quick="shop" onClick={() => setOpen(false)} className={plain}><Icon of="cart" size={22} /><span>{t('Shop')}</span></Link>}
          {now.cook && <button type="button" data-quick="cook" onClick={() => { setOpen(false); onCook(); }} className={plain}><Icon of="cookpot" size={22} /><span>{t('Cook')}</span></button>}
          {now.project && (
            <Link to={`/projects/${now.project.id}`} data-quick="open" onClick={() => setOpen(false)} aria-label={t('Open {name}', { name: now.project.name })} className={`${row} ${OPEN}`}>
              <Icon of={projectIcon(now.project)} size={22} /><span className="min-w-0 break-words">{now.project.name}</span>
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

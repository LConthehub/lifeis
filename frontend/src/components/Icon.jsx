import { Fragment } from 'react';
import {
  Archive, Bell, ChefHat, Bird, BookOpen, Cake, CalendarDays, Camera, Car, Cat, Check, CircleHelp, Clapperboard, ClipboardCheck, Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudRain,
  CloudSnow, CloudSun, CloudSunRain, CornerUpRight, Dog, FileText, Film, Fish, Flag, Gamepad2, Hammer, House, Hourglass, Image, Landmark, Link2, ListChecks,
  Lock, Mail, MapPin, Megaphone, MessageCircle, Music, Package, PackageCheck, Paperclip, PawPrint, PenLine, Phone, Pin, Plus, Rabbit, Receipt,
  Refrigerator, Repeat, Search, Settings, ShieldCheck, ShoppingCart, Siren, Smartphone, Sparkles, Sun, Tag, Thermometer, Ticket, Trophy, Truck, Tv,
  TriangleAlert, Utensils, Wrench, Gift, PartyPopper, Users, Timer, Box, Tent, Backpack,
  Cog, Volleyball, Scissors, Pencil, PenTool, Sprout, CookingPot, GraduationCap, SlidersHorizontal, Headphones, Palette, Crosshair, Guitar, Music2, Shirt,
  Footprints, Lightbulb, Laptop, Ruler, Library, Cable, Nut, UtensilsCrossed, Brush, Frame, Bike, Bed, Fuel, TreePine, Shovel, Toolbox,
  Spool, Flower2, TreeDeciduous, PaintBucket,
  Soup, ClipboardList, IdCard, Banknote, Zap,
} from 'lucide-react';

/**
 * Small single-color icons from Lucide (ISC license, drawn by people), in place of emoji.
 * Each meaning Life Is uses maps to one Lucide icon by name; nothing here is drawn by us.
 * The icon takes the text color around it and is hidden from screen readers: the words next to it say what it is.
 * Emoji that people type in their own titles and notes are not touched; this is only for ones the pages choose.
 */
const MEANINGS = {
  // What a day on the calendar can hold
  event: Pin, outside: CalendarDays, date: CalendarDays, meal: Utensils, session: Hammer, due: Hourglass, upkeep: Wrench,
  use_by: Refrigerator, media: Clapperboard, plan: Sparkles, care: Users,
  // Other meanings the pages share
  birthday: Cake, bill: Receipt, renewal: Repeat, chore: ClipboardCheck, project: Hammer, thing: Package, pet: PawPrint,
  title: Clapperboard, routine: ListChecks, coupon: Ticket, done: Check,
  // Where, what is in the photo, and the tools
  place: MapPin, scan: Camera, photo: Image, assistant: MessageCircle, bank: Landmark, car: Car, phone: Smartphone, home: House,
  email: Mail, reminder: Bell, announce: Megaphone, tag: Tag, link: Link2, lock: Lock, data: Archive, search: Search,
  warning: TriangleAlert, unknown: CircleHelp, add: Plus, trophy: Trophy, attachment: Paperclip, flag: Flag, emergency: Siren,
  contacts: Phone, handwritten: PenLine, warranty: ShieldCheck, receipt: Receipt, paper: FileText, cart: ShoppingCart, moved: CornerUpRight,
  packed: PackageCheck, moving: Truck, dog: Dog, cat: Cat, rabbit: Rabbit, bird: Bird, fish: Fish,
  // The quick buttons (components/QuickButtons.jsx). `quick` is a stand-in until the owner draws one.
  quick: Zap, cookpot: CookingPot,
  settings: Settings, recipe: ChefHat, weather: CloudSun,
  // Holidays
  gift: Gift, holiday: PartyPopper, guests: Users, timer: Timer, box: Box,
  // Outdoor trips
  trip: Tent, bring: Backpack,
  // Kinds of titles in the collection
  film: Film, show: Tv, music: Music, book: BookOpen, game: Gamepad2, other: Archive,
  // Kinds of things (emoji from core/src/catalog.ts), with and without the variation selector
  '⚙': Cog, '⚙️': Cog, '⚽': Volleyball, '⚽️': Volleyball, '✂': Scissors, '✂️': Scissors, '✏': Pencil, '✏️': Pencil, '✒': PenTool, '✒️': PenTool, '🌱': Sprout, '🌱️': Sprout, '🍳': CookingPot, '🍳️': CookingPot, '🎓': GraduationCap, '🎓️': GraduationCap, '🎛': SlidersHorizontal, '🎛️': SlidersHorizontal, '🎧': Headphones, '🎧️': Headphones, '🎨': Palette, '🎨️': Palette, '🎯': Crosshair, '🎯️': Crosshair, '🎵': Music, '🎵️': Music, '🎸': Guitar, '🎸️': Guitar, '🎼': Music2, '🎼️': Music2, '👕': Shirt, '👕️': Shirt, '👟': Footprints, '👟️': Footprints, '💡': Lightbulb, '💡️': Lightbulb, '💻': Laptop, '💻️': Laptop, '📄': FileText, '📄️': FileText, '📐': Ruler, '📐️': Ruler, '📚': Library, '📚️': Library, '📦': Package, '📦️': Package, '🔌': Cable, '🔌️': Cable, '🔧': Wrench, '🔧️': Wrench, '🔩': Nut, '🔩️': Nut, '🔪': UtensilsCrossed, '🔪️': UtensilsCrossed, '🖌': Brush, '🖌️': Brush, '🖼': Frame, '🖼️': Frame, '🚗': Car, '🚗️': Car, '🚲': Bike, '🚲️': Bike, '🛏': Bed, '🛏️': Bed, '🛢': Fuel, '🛢️': Fuel, '🥢': Spool, '🥢️': Spool, '🥧': Cake, '🥧️': Cake, '🦌': TreePine, '🦌️': TreePine, '🧑‍🌾': Shovel, '🧑‍🌾️': Shovel, '🧰': Toolbox, '🧰️': Toolbox, '🧴': PaintBucket, '🧴️': PaintBucket, '🧵': Spool, '🧵️': Spool, '🧶': Spool, '🧶️': Spool, '🪴': Flower2, '🪴️': Flower2, '🪵': TreeDeciduous, '🪵️': TreeDeciduous,
  // Weather, by what the server sends now (emoji from core/src/weather.ts)
  '☀️': Sun, '🌤': CloudSun, '⛅': CloudSun, '☁️': Cloud, '🌫': CloudFog, '🌦': CloudSunRain, '🌧': CloudRain, '🌨': CloudSnow, '⛈': CloudLightning,
  '🌡': Thermometer, drizzle: CloudDrizzle, hail: CloudHail,
  // What search and the tags page send for each kind of result (emoji from core)
  '🛒': ShoppingCart, '🏷': Tag, '🏷️': Tag, '🥫': Soup, '🥫️': Soup, '📍': MapPin, '📍️': MapPin, '📋': ClipboardList, '📋️': ClipboardList, '🔗': Link2, '🔗️': Link2, '✅': ListChecks, '✅️': ListChecks, '🐾': PawPrint, '🐾️': PawPrint, '🪪': IdCard, '🪪️': IdCard, '✨': Sparkles, '✨️': Sparkles, '💵': Banknote, '💵️': Banknote, '🎬': Clapperboard, '🎬️': Clapperboard, '📌': Pin, '📌️': Pin, '🏠': House, '🏠️': House,
};

/** True when there is an icon for this meaning. */
export const hasIcon = (meaning) => Object.prototype.hasOwnProperty.call(MEANINGS, meaning);

/** An icon when `of` is a meaning we have, otherwise the text as it is (an emoji a person typed, or one the server sent). */
export function Mark({ of, size, className }) {
  return hasIcon(of) ? <Icon of={of} size={size} className={className} /> : <span aria-hidden="true">{of}</span>;
}

/** Parts of a line, with a dot between them; empty parts are left out. Parts may hold icons. */
export function Dots({ parts }) {
  return parts.filter(Boolean).map((p, i) => <Fragment key={i}>{i > 0 && ' · '}{p}</Fragment>);
}

/** `<Icon of="birthday" />`. Size is in pixels (18 matches the text it sits beside); strokeWidth 1.75 matches regular text. */
export default function Icon({ of, size = 18, className = '' }) {
  const Shape = MEANINGS[of];
  if (!Shape) return null;
  return <Shape aria-hidden="true" focusable="false" size={size} strokeWidth={1.75} className={`inline-block shrink-0 align-[-0.15em] ${className}`} />;
}

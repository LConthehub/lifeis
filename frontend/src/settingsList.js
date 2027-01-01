/**
 * Every part of Settings: its group, its name and the words that find it. The Settings page draws them (DRAWS in
 * pages/Settings.jsx, by the same ids), its "Find a setting" box looks here, and so does the search at the top
 * (components/Search.jsx). Nothing here is sent anywhere: the looking is done on this screen.
 *
 * Each part has an id, so a link like /settings#unlock (or /settings/data#unlock) opens the right group and scrolls to it.
 * `words` are extra words people might type for it, and `es` the Spanish ones, used only when the app is in Spanish.
 * `when` leaves a part out where it doesn't apply (the phone app, a Life Is you host).
 */
import { isBrowserDemo } from './browserDemo.js';
import { inApp, linkedServer, onDevice } from './where';
import { language, t } from './lang.js';
import { phoneVoiceOffered } from './device/phoneVoice';
import { shareCardsOffered } from './device/shareCards';
import { homeWidgetOffered } from './device/homeWidget';
import { lockCould, watchCould } from './device/watchCook';

const server = () => !onDevice();
export const GROUPS = [
  {
    id: 'home', label: t('Your home'), icon: 'home',
    sections: [
      { id: 'your-name', title: t('Your name'), words: 'name call display nickname greeting called', es: 'nombre apodo saludo llamar mostrar' },
      { id: 'life', title: t('What Life Is looks after'), words: 'sections areas sewing garden cookware clothing money spending show hide', es: 'secciones áreas costura jardín cocina ropa dinero gastos mostrar ocultar' },
      { id: 'parts', title: t('Parts of Life Is'), words: 'parts sections switch turn off on hide show tuck away inventory things places pantry meals calendar house manual household in charge', es: 'partes secciones apagar encender quitar mostrar ocultar inventario cosas lugares despensa comidas calendario' },
      { id: 'tags', title: t('Tags'), words: 'tags labels organize nest merge rename categories', es: 'etiquetas organizar unir renombrar categorías' },
      { id: 'snap', title: t('SNAP / EBT'), words: 'snap ebt food stamps groceries tag eligible counts benefits shopping', es: 'snap ebt cupones alimentos comida beneficios compras' },
      { id: 'allergies', title: t('Allergies'), words: 'allergy allergies allergen label dairy eggs peanuts nuts wheat soy fish shellfish sesame swap swaps food check', es: 'alergia alergias alérgeno leche huevos cacahuates nueces trigo soya pescado mariscos ajonjolí sustituir' },
      { id: 'mail-page', title: t('Mail'), words: 'mail inbox email letters messages read', es: 'correo bandeja cartas mensajes leer' },
      { id: 'look', title: t('Look'), words: 'theme themes dark mode light night day colour color appearance device system brown cream mushroom language plain cyberpunk schoolroom terminal cutesy life is a beach cape fine rust bucket motel dusk frog pond dream island font ticker moving line scroll', es: 'tema temas modo oscuro claro noche día color colores apariencia letra idioma español inglés cinta cacharro atardecer estanque ranas isla' },
    ],
  },
  {
    id: 'people', label: t('People'), icon: 'care',
    sections: [
      { id: 'household', title: t('Your household'), words: 'children pets kids person in charge step down join same copies add rename remove adults', when: server, es: 'niños hijos mascotas familia persona a cargo agregar quitar renombrar adultos' },
      { id: 'people', title: t('People in this Life Is'), words: 'user account add family person locked out two-step passkey', when: (user) => server() && user.is_admin, es: 'usuario cuenta agregar familia persona bloqueada dos pasos llave de acceso' },
    ],
  },
  {
    id: 'reminders', label: t('Reminders'), icon: 'reminder',
    sections: [
      { id: 'reminders', title: t('Reminders that reach you'), words: 'notify notification notifications push ntfy email digest morning alert remind phone browser', es: 'avisos notificación notificaciones alertas correo resumen mañana teléfono recordar' },
    ],
  },
  {
    id: 'calendars', label: t('Calendars'), icon: 'date',
    sections: [
      { id: 'calendar-link', title: t('Your phone’s calendar'), words: 'apple google ical ics subscribe link feed outlook', when: server, es: 'apple google enlace suscribirse outlook calendario' },
      { id: 'busy-link', title: t('A link to your busy times'), words: 'busy free share link planning schedule availability times', when: server, es: 'ocupado libre compartir enlace horario disponibilidad' },
      { id: 'other-calendars', title: t('Other calendars'), words: 'follow ical ics busy google apple work', es: 'seguir ical google apple trabajo calendario' },
    ],
  },
  {
    id: 'connections', label: t('Connections'), icon: 'link', jump: false,
    hint: t('Each one is off until you turn it on, and says what it sends.'),
    how: [t('Life Is keeps what you write on this computer and works without any of these. Any of them can be turned off again.'), t("The one other time Life Is reaches out is when you give it a recipe's web page, pasted or shared: it fetches that one page.")],
    sections: [
      { id: 'what-sends', title: t('What this app sends'), words: 'sends privacy outside connections network internet check what leaves list every sentence switch', es: 'envía privacidad conexiones internet red revisar qué sale' },
      // Open-Meteo's free service is for non-commercial use, so weather is offered only on a Life Is the person hosts (like TMDB below).
      { id: 'weather', under: t('Everyday'), title: t('Weather'), words: 'forecast open-meteo town place', when: server, es: 'clima tiempo pronóstico ciudad lugar' },
      { id: 'mail', title: t('Email'), words: 'imap smtp inbox mail gmail icloud', es: 'correo electrónico bandeja gmail icloud' },
      // The Android app only: the phone's own voice typing for the mic in search, which may send the sound to Google.
      { id: 'voice-search', title: t('Voice search'), words: 'voice mic microphone speak speech talk search google', when: phoneVoiceOffered, es: 'voz micrófono hablar dictado buscar google' },
      { id: 'apple-watch', title: t('Apple Watch'), words: 'apple watch wrist grocery list meals steps next cooking remote iphone', when: watchCould, es: 'reloj apple muñeca lista compras cocinar iphone' },
      { id: 'cooking-lock-screen', title: t('Cooking on the Lock Screen'), words: 'live activity lock screen dynamic island smart stack live update notification cooking step timer iphone android', when: lockCould, es: 'pantalla bloqueada bloqueo cocinar paso temporizador notificación iphone android' },
      // The phone apps only: a plain copy of this week's dinners and the grocery list, for the widget on the Home Screen.
      { id: 'home-widget', title: t('Home Screen widget'), words: 'widget widgets home screen dinner tonight groceries list shopping glance iphone ipad android', when: homeWidgetOffered, es: 'widget pantalla de inicio cena compras lista iphone ipad android' },
      // The iPhone app only: a plain copy of lists, meals, events and recipes for the Messages app, kept on the phone.
      { id: 'messages-cards', title: t('Messages cards'), words: 'messages imessage cards share send list recipe event dinner vote chat text iphone', when: shareCardsOffered, es: 'mensajes tarjetas compartir enviar lista receta evento cena votar' },
      { id: 'recalls', title: t('Recall alerts'), words: 'car vehicle recall nhtsa safety make model year vin', es: 'carro auto vehículo retiro seguridad marca modelo año' },
      { id: 'tv-screen', title: t('TV screen'), words: 'tv television screen display living room fire stick google tv android tv week grocery list pair code', when: () => !isBrowserDemo, es: 'tele televisión pantalla semana lista compras' },
      // Not in the phone app keeping things on the phone (device/answer.js), like film, music and game lookups.
      { id: 'manual-lookup', title: t("Owner's manual lookups"), words: 'owners manual instructions guide pdf make model appliance internet archive archive.org find', when: server, es: 'manual del fabricante instrucciones guía marca modelo aparato buscar' },
      { id: 'lookups', under: t('Scanning'), title: t('Barcode and title lookups'), words: onDevice() ? 'isbn book grocery scan open library food facts' : 'isbn book grocery film music game album dvd blu-ray vinyl scan open library food facts musicbrainz upcitemdb tmdb movie database show poster director key', es: 'código de barras libro escanear comida película música juego disco' },
      { id: 'photos', under: t('Your own servers'), title: t('Photos from Immich'), words: 'immich pictures plans memories', es: 'fotos imágenes recuerdos immich' },
      { id: 'media', title: t('Jellyfin or Emby'), words: 'media server films shows music jellyfin emby', es: 'servidor películas series música jellyfin emby' },
      { id: 'bank', under: t('Money'), title: t('Bank accounts (SimpleFIN)'), words: 'bank account simplefin spending transactions read import card checking credit union token bridge', es: 'banco cuenta gastos transacciones tarjeta importar' },
    ],
  },
  // AI has a group of its own (owner, Dec 13, 2026), so it is easy to find and stays out of everything else. It was behind
  // "More" in Connections (Nov 25): many people want a space free of AI, so every part here is still off until turned on.
  {
    id: 'ai', label: t('AI'), icon: 'assistant', jump: false,
    hint: t('AI is optional. Life Is works fully without it. Each part is off until you turn it on, and says what it sends.'),
    sections: [
      { id: 'hide-ai', title: t('Hide AI'), words: 'hide ai optional off remove show hidden', es: 'ocultar ia opcional apagar quitar' },
      { id: 'assistant', title: t('AI assistant'), words: 'ai llm ollama lm studio chatgpt claude gemini model ask question', es: 'ia asistente modelo preguntar pregunta' },
      { id: 'ai-apps', title: t('Use Life Is from your AI app'), when: server, words: 'ai claude chatgpt connector connect app assistant mcp', es: 'ia conectar aplicación asistente conector' },
    ],
  },
  {
    id: 'tools', label: t('Your own tools'), icon: 'chore', jump: false,
    hint: t('For your own scripts and tools, like Home Assistant. Most homes never need these.'),
    sections: [
      { id: 'webhooks', title: t('Webhooks'), words: 'webhook webhooks home assistant automation script notify when changes hook api signed secret', es: 'automatización avisar cambios casa inteligente' },
      { id: 'api-keys', title: t('API keys'), words: 'api key keys token bearer script scripts program developer read change automation curl home assistant hacs', when: server, es: 'llaves clave programa automatización casa inteligente' },
    ],
  },
  {
    id: 'account', label: onDevice() ? t('This device') : t('Account & sign-in'), icon: 'lock',
    sections: [
      { id: 'kept-here', title: t('Kept on this device'), words: 'phone device server connect host', when: onDevice, es: 'teléfono dispositivo servidor conectar' },
      { id: 'linked', title: t('Connected to your Life Is'), words: 'server disconnect host', when: () => Boolean(linkedServer()), es: 'servidor desconectar' },
      { id: 'idle', title: t('Signing out by itself'), words: 'idle timeout log out automatic', when: server, es: 'cerrar sesión tiempo automático inactividad' },
      { id: 'hide-now', title: t('Hide now'), words: 'hide cover screen blank panic privacy quick esc escape sign out', when: () => !isBrowserDemo, es: 'ocultar cubrir pantalla privacidad rápido escape' },
      { id: 'password', title: t('Password'), words: 'change password', when: server, es: 'contraseña cambiar' },
      { id: 'security', title: t('Sign-in security'), words: 'two-step 2fa authenticator totp passkey recovery codes fingerprint face webauthn lock', when: server, es: 'seguridad dos pasos autenticador llave de acceso códigos huella cara' },
      { id: 'single-sign-on', title: t('Single sign-on'), words: 'sso openid connect oidc authentik authelia pocket id keycloak provider link unlink', when: () => server() && !linkedServer(), es: 'sso inicio de sesión único proveedor' },
      { id: 'keys', title: t('Personal keys'), words: 'siri shortcuts voice key keys iphone api token bearer ask speak', es: 'siri atajos voz llaves iphone preguntar' },
      { id: 'sign-out', title: t('Sign out'), words: 'log out leave', when: server, es: 'cerrar sesión salir' },
    ],
  },
  {
    id: 'data', label: t('Your data'), icon: 'data',
    sections: [
      { id: 'unlock', title: t('Unlocking Life Is'), words: 'trial pay price purchase buy free', when: onDevice, es: 'prueba pagar precio comprar desbloquear gratis' },
      { id: 'trash', title: t('Trash'), words: 'trash deleted delete undo bring back restore recover removed bin bring back 30 days', es: 'basura papelera borrar borrado recuperar restaurar deshacer' },
      { id: 'last-copy', title: t('Your copy'), words: 'last copy made backup download how long ago lost phone remind digest', es: 'copia respaldo descargar teléfono perdido' },
      { id: 'backup', title: t('Backups'), words: 'backup restore export file passphrase drive icloud', when: onDevice, es: 'respaldo copia de seguridad restaurar archivo frase' },
      { id: 'backup-copy', title: t('A second backup copy'), words: 'second copy off the server computer webdav nextcloud second drive backup nightly passphrase offsite', when: (user) => server() && user.is_admin, es: 'segunda copia respaldo disco nextcloud noche' },
      { id: 'restore-backup', title: t('Put a backup file back'), words: 'restore backup file lifeis replace nextcloud second copy lost server computer died recover passphrase', when: (user) => server() && user.is_admin, es: 'restaurar respaldo archivo reemplazar recuperar computadora perdida' },
      { id: 'your-files', title: t('Import and export'), words: 'download everything export import bring in zip csv spreadsheet open files data stays with you portable pictures merge', es: 'descargar exportar importar traer archivos datos hoja de cálculo fotos' },
      // Offered only on a Life Is you host, never in the phone app keeping data on the phone: the server has no such address there.
      { id: 'recipe-books', title: t('Recipes from your books'), words: 'epub book cookbook import ebook drm recipes bring in', when: server, es: 'libro recetas cocina importar epub' },
      { id: 'recipe-web', title: t('Recipes from a website'), words: 'import url link page photo ocr', es: 'importar enlace página foto receta' },
      { id: 'homebox-in', title: t('Things from HomeBox'), words: 'homebox inventory csv import bring in things list other app', es: 'homebox inventario importar traer cosas lista' },
      { id: 'recipes-out', title: t('Download recipes'), words: 'export nextcloud cookbook zip', when: () => !inApp(), es: 'exportar recetas descargar nextcloud' },
    ],
  },
];

// A kid or a helper reaches only their own sign-in and look; the rest is for adults (the server holds the line, see server/src/kinds.ts).
const OWN_ONLY = ['your-name', 'look', 'idle', 'password', 'sign-out', 'trash'];
/** The groups this person has here, each with only the parts that apply. */
export const visibleGroups = (user) => GROUPS
  .map((g) => ({ ...g, sections: g.sections.filter((s) => (!s.when || s.when(user)) && (!user?.kind || user.kind === 'adult' || OWN_ONLY.includes(s.id))) }))
  .filter((g) => g.sections.length);

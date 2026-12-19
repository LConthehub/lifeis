// Life Is for the desktop.
// Starts the Life Is server on this computer, opens a window to it, and stops it when the window closes.
// Records stay in this app's own data folder, encrypted. The key that opens them is kept in a separate folder.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

// Kept the same from visit to visit: what the window saves (the language, the look) belongs to this address.
const PREFERRED_PORT = 48008;

app.setName('Life Is');

// The window's own words, in the language the app is in (Settings, Look), else the computer's. English and Spanish,
// as the app follows only those two by itself.
const WORDS = {
  en: {
    menu: 'Let phones on my home network connect',
    quit: 'Quit',
    view: 'View',
    noAccountTitle: 'Make your account first',
    noAccount: 'Make your account in this window first. Then phones on your home network can connect.',
    askTitle: 'Let phones on your home network connect?',
    ask: 'Phones, tablets and computers on the same home network as this computer can open Life Is here.',
    askDetail:
      'Who: any device on this computer\'s home network (the same Wi-Fi or cable). Not the internet.\n\n' +
      'What they see: the Life Is sign-in page. After signing in with a Life Is account, a person sees what that ' +
      'account sees, the same as in this window. Nothing is sent anywhere else.\n\n' +
      'The address starts with http, not https, so what travels between a phone and this computer isn\'t locked. ' +
      'Use it only on your own home network.\n\n' +
      'On a phone, sign in with your password. Passkeys, the camera and phone alerts need https, so they don\'t work this way.\n\n' +
      'It stays on, even after Life Is closes and opens again, until you turn it off in the same menu. Phones can connect only while Life Is is open here.',
    turnOn: 'Turn on',
    cancel: 'Cancel',
    onTitle: 'Phones on your home network can connect',
    on: 'On a phone at home, open one of these:',
    onNone: 'This computer has no home network address right now. Check that it is on Wi-Fi or plugged in.',
    offTitle: 'Only this computer',
    off: 'Phones on your home network can no longer connect.',
    stoppedTitle: 'Life Is stopped',
    stopped: (code) => `The part of Life Is that keeps your records stopped (code ${code}). Close and open the app again.`,
    noStart: 'Life Is could not start. Close it and open it again.',
    noRestart: 'Life Is could not start again. Close it and open it again.',
  },
  es: {
    menu: 'Dejar que los teléfonos de mi red de casa se conecten',
    quit: 'Salir',
    view: 'Ver',
    noAccountTitle: 'Primero crea tu cuenta',
    noAccount: 'Primero crea tu cuenta en esta ventana. Después los teléfonos de tu red de casa se pueden conectar.',
    askTitle: '¿Dejar que los teléfonos de tu red de casa se conecten?',
    ask: 'Los teléfonos, tabletas y computadoras de la misma red de casa que esta computadora pueden abrir Life Is aquí.',
    askDetail:
      'Quién: cualquier aparato en la red de casa de esta computadora (el mismo Wi-Fi o cable). No internet.\n\n' +
      'Qué ven: la página para iniciar sesión en Life Is. Al iniciar sesión con una cuenta de Life Is, una persona ve ' +
      'lo que esa cuenta ve, igual que en esta ventana. No se envía nada a ningún otro lugar.\n\n' +
      'La dirección empieza con http, no con https, así que lo que viaja entre un teléfono y esta computadora no está ' +
      'protegido. Úsalo solo en tu propia red de casa.\n\n' +
      'En un teléfono, inicia sesión con tu contraseña. Las llaves de acceso, la cámara y los avisos del teléfono ' +
      'necesitan https, así que no funcionan de esta manera.\n\n' +
      'Queda encendido, aunque Life Is se cierre y se abra otra vez, hasta que lo apagues en el mismo menú. Los teléfonos solo se pueden conectar mientras Life Is está abierto aquí.',
    turnOn: 'Encender',
    cancel: 'Cancelar',
    onTitle: 'Los teléfonos de tu red de casa se pueden conectar',
    on: 'En un teléfono en casa, abre una de estas:',
    onNone: 'Esta computadora no tiene una dirección en la red de casa ahora. Revisa que esté en el Wi-Fi o conectada con cable.',
    offTitle: 'Solo esta computadora',
    off: 'Los teléfonos de tu red de casa ya no se pueden conectar.',
    stoppedTitle: 'Life Is se detuvo',
    stopped: (code) => `La parte de Life Is que guarda tus registros se detuvo (código ${code}). Cierra la app y ábrela otra vez.`,
    noStart: 'Life Is no pudo empezar. Ciérralo y ábrelo otra vez.',
    noRestart: 'Life Is no pudo volver a empezar. Ciérralo y ábrelo otra vez.',
  },
};
let lang = 'en';
const t = () => WORDS[lang];
function systemLanguage() {
  return String(app.getLocale() || '').toLowerCase().startsWith('es') ? 'es' : 'en';
}
// The app keeps its pick in the window's storage (frontend/src/lang.js, "lifeis.language"); no pick follows the computer.
async function appLanguage() {
  if (!win) return systemLanguage();
  try {
    const saved = await win.webContents.executeJavaScript("localStorage.getItem('lifeis.language')", true);
    if (saved === 'en' || saved === 'es') return saved;
  } catch { /* the page is not loaded yet */ }
  return systemLanguage();
}

// Where things live. In Flatpak, XDG_DATA_HOME is ~/.var/app/<id>/data. Elsewhere on Linux it is ~/.local/share.
// LIFEIS_DESKTOP_DIR: keep everything in that folder instead (only for trying it out with throwaway records).
function dataRoot() {
  if (process.env.LIFEIS_DESKTOP_DIR) return path.resolve(process.env.LIFEIS_DESKTOP_DIR);
  if (process.platform === 'linux') {
    const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    return path.join(base, 'lifeis');
  }
  return path.join(app.getPath('userData'), 'lifeis');
}
const root = dataRoot();
const dataDir = path.join(root, 'data');
const keyDir = path.join(root, 'keys');
const settingsFile = path.join(root, 'desktop-settings.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { return {}; }
}
function saveSettings(s) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2));
}

// The server's folder: next to the app when packaged, else the staged copy, else the repo (for trying it out).
function serverLocation() {
  const packaged = path.join(process.resourcesPath || '', 'lifeis');
  const staged = path.join(__dirname, 'build', 'lifeis');
  for (const base of [packaged, staged]) {
    if (fs.existsSync(path.join(base, 'server', 'src', 'main.ts'))) return { cwd: path.join(base, 'server'), pages: path.join(base, 'pages') };
  }
  const repo = path.resolve(__dirname, '..');
  return { cwd: path.join(repo, 'server'), pages: path.join(repo, 'frontend', 'dist') };
}

let child = null;
let port = 0;
let win = null;
let quitting = false;

function freePort(wanted) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      const probe = net.createServer();
      probe.once('error', () => (p === 0 ? resolve(0) : tryPort(0)));
      probe.listen(p, '0.0.0.0', () => {
        const got = probe.address().port;
        probe.close(() => resolve(got));
      });
    };
    tryPort(wanted);
  });
}

function startServer(listenOnNetwork) {
  const where = serverLocation();
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  // LIFEIS_NODE: use a normal Node instead of Electron's own (only for trying it out from the repo).
  const exe = process.env.LIFEIS_NODE || process.execPath;
  const env = {
    ...process.env,
    DATA_DIR: dataDir,
    KEY_DIR: keyDir,
    STATIC_DIR: where.pages,
    PORT: String(port),
    HOST: listenOnNetwork ? '0.0.0.0' : '127.0.0.1',
    NODE_ENV: 'production',
  };
  if (!process.env.LIFEIS_NODE) env.ELECTRON_RUN_AS_NODE = '1';
  child = spawn(exe, ['src/main.ts'], { cwd: where.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  const mine = child;
  child.on('exit', (code) => {
    if (child === mine) child = null;
    if (!quitting && mine.expected !== true) {
      dialog.showErrorBox(t().stoppedTitle, t().stopped(code));
      app.quit();
    }
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!child) return resolve();
    const c = child;
    c.expected = true;
    const timer = setTimeout(() => { try { c.kill('SIGKILL'); } catch { /* already gone */ } }, 5000);
    c.once('exit', () => { clearTimeout(timer); resolve(); });
    c.kill('SIGTERM'); // The server closes the database cleanly on this.
  });
}

function waitUntilUp(timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 1500 }, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => (Date.now() > end ? reject(new Error('The server did not start.')) : setTimeout(poll, 250));
    poll();
  });
}

const origin = () => `http://127.0.0.1:${port}`;

function lanAddresses() {
  const out = [];
  // Skip the made-up networks of Docker, virtual machines and VPNs: a phone at home cannot reach those.
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/^(docker|br-|veth|virbr|vmnet|tun|tap|wg|tailscale|zt)/i.test(name)) continue;
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}`);
  }
  return out;
}

// Whether an account has been made yet. Until one is, a device on the home network could make the first one, so the
// phone setting waits for it.
function accountMade() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/auth/status', timeout: 3000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => { try { resolve(JSON.parse(body).setup_required === false); } catch { resolve(false); } });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function buildMenu() {
  const settings = readSettings();
  const template = [
    {
      label: 'Life Is',
      submenu: [
        {
          label: t().menu,
          type: 'checkbox',
          checked: !!settings.network,
          click: (item) => toggleNetwork(item.checked),
        },
        { type: 'separator' },
        { role: 'quit', label: t().quit },
      ],
    },
    { label: t().view, submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

let switching = false;
async function toggleNetwork(on) {
  if (switching) return buildMenu();
  switching = true;
  try {
    lang = await appLanguage();
    if (on) {
      // Nothing changes until the person has read who can connect and what they see, and said yes.
      if (!(await accountMade())) {
        await dialog.showMessageBox(win, { type: 'info', title: t().noAccountTitle, message: t().noAccount });
        return;
      }
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: t().askTitle,
        message: t().ask,
        detail: t().askDetail,
        buttons: [t().cancel, t().turnOn],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (response !== 1) return;
    }
    saveSettings({ ...readSettings(), network: on });
    await stopServer();
    startServer(on);
    try { await waitUntilUp(); } catch { dialog.showErrorBox('Life Is', t().noRestart); return; }
    if (win) win.loadURL(origin());
    const urls = lanAddresses();
    await dialog.showMessageBox(win, on
      ? { type: 'info', title: t().onTitle, message: t().onTitle, detail: urls.length ? `${t().on}\n\n${urls.join('\n')}` : t().onNone }
      : { type: 'info', title: t().offTitle, message: t().off });
  } finally {
    switching = false;
    buildMenu(); // The check mark always shows what is really on.
  }
}

function openWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    title: 'Life Is',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(origin());
  // Links to other sites open in the person's own browser, never inside this window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin())) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
  // The menu follows the language picked in the app, once the page has loaded and after each change of page.
  win.webContents.on('did-finish-load', async () => {
    const now = await appLanguage();
    if (now !== lang) { lang = now; buildMenu(); }
  });
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(async () => {
    lang = systemLanguage();
    const settings = readSettings();
    port = await freePort(settings.port || PREFERRED_PORT);
    if (port !== settings.port) saveSettings({ ...settings, port });
    startServer(!!settings.network);
    buildMenu();
    try {
      await waitUntilUp();
    } catch (e) {
      dialog.showErrorBox('Life Is', t().noStart);
      await stopServer();
      return app.quit();
    }
    openWindow();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (quitting || !child) return;
    event.preventDefault();
    quitting = true;
    stopServer().then(() => app.quit());
  });
}

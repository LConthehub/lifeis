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

const PREFERRED_PORT = 48008; // Kept the same from visit to visit: sign-ins and passkeys belong to this address.

app.setName('Life Is');

// Where things live. In Flatpak, XDG_DATA_HOME is ~/.var/app/<id>/data. Elsewhere on Linux it is ~/.local/share.
function dataRoot() {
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
      dialog.showErrorBox('Life Is stopped', `The part of Life Is that keeps your records stopped (code ${code}). Close and open the app again.`);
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
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}`);
  }
  return out;
}

function buildMenu() {
  const settings = readSettings();
  const template = [
    {
      label: 'Life Is',
      submenu: [
        {
          label: 'Let phones on my home network connect',
          type: 'checkbox',
          checked: !!settings.network,
          click: (item) => toggleNetwork(item.checked),
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function toggleNetwork(on) {
  saveSettings({ ...readSettings(), network: on });
  await stopServer();
  startServer(on);
  try { await waitUntilUp(); } catch (e) { dialog.showErrorBox('Life Is', String(e.message)); return; }
  if (win) win.loadURL(origin());
  if (on) {
    const urls = lanAddresses();
    await dialog.showMessageBox(win, {
      type: 'info',
      message: 'Phones on your home network can now connect.',
      detail: (urls.length ? `On a phone, open one of these:\n\n${urls.join('\n')}\n\n` : '') +
        'This stays on only while Life Is is open here. Anyone on your network who can reach this address can see the sign-in page. ' +
        'Turn it off in the same menu when you do not need it.',
    });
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
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(async () => {
    const settings = readSettings();
    port = await freePort(settings.port || PREFERRED_PORT);
    if (port !== settings.port) saveSettings({ ...settings, port });
    startServer(!!settings.network);
    buildMenu();
    try {
      await waitUntilUp();
    } catch (e) {
      dialog.showErrorBox('Life Is', 'Life Is could not start. Close it and open it again.');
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

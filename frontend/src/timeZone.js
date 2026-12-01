import axios from 'axios';

// The server keeps time in UTC. Beside the day here (X-Local-Day, set in App.jsx), each request says which
// time zone this is, so a moment saved earlier can be turned into the day it was where the person is. The
// zone goes only to the Life Is the person uses (the server answering these requests), and is not kept.
let zone = '';
try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { zone = ''; }

axios.interceptors.request.use((config) => {
  // Only to this Life Is's own addresses (/api/...), never to an outside address, even by mistake.
  if (zone && typeof config.url === 'string' && config.url.startsWith('/api/') && !config.baseURL) config.headers['X-Time-Zone'] = zone;
  return config;
});

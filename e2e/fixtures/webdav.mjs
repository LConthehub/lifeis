// A stand-in WebDAV folder at /backups/ (user dav, app password dav-app-password-1): PUT, PROPFIND and DELETE.
// /__files tells back the names kept and the size of each.
import { createServer } from 'node:http';

const files = new Map();
const OK = `Basic ${Buffer.from('dav:dav-app-password-1').toString('base64')}`;
createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.url === '/__files') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify([...files].map(([name, bytes]) => ({ name, size: bytes.length })))); return; }
    if (req.headers.authorization !== OK) { res.writeHead(401).end(); return; }
    const name = decodeURIComponent((req.url ?? '').replace(/^\/backups\/?/, ''));
    if (!(req.url ?? '').startsWith('/backups')) { res.writeHead(404).end(); return; }
    if (req.method === 'PUT') { files.set(name, Buffer.concat(chunks)); res.writeHead(201).end(); return; }
    if (req.method === 'DELETE') { files.delete(name); res.writeHead(204).end(); return; }
    if (req.method === 'PROPFIND') {
      const body = ['/backups/', ...[...files.keys()].map((n) => `/backups/${encodeURIComponent(n)}`)].map((h) => `<d:response><d:href>${h}</d:href></d:response>`).join('');
      res.writeHead(207, { 'Content-Type': 'application/xml' }); res.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${body}</d:multistatus>`); return;
    }
    res.writeHead(405).end();
  });
}).listen(8104, '127.0.0.1', () => console.log('stand-in WebDAV on 8104'));

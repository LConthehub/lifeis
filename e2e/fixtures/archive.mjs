// A stand-in for the Internet Archive's search, for trying owner's manuals. It answers the way the published
// advancedsearch.php?output=json does ({ responseHeader, response: { numFound, start, docs } }), with details that come
// as one value or as a list, as the real ones do. A search for "nothing" finds none, "down" is a 503 and "page" is a web
// page in place of data. Every request it is asked is kept, with its headers, and read back at /log, so a
// walk-through can check what was, and was not, sent.
import { createServer } from 'node:http';

const asked = [];
const manuals = [
  { identifier: 'manual_WTW5000DW_use_and_care', title: 'Whirlpool WTW5000DW Washer Use and Care Guide', creator: 'Whirlpool', year: '2014', language: ['English', 'French'], imagecount: 40 },
  { identifier: 'whirlpool-wtw5000-install', title: ['Whirlpool WTW5000 Series Installation Instructions'], creator: ['Whirlpool Corporation'], date: '2013-05-01T00:00:00Z', language: 'eng', imagecount: 24 },
  { identifier: 'top_load_washer_parts', title: 'Top Load Washer Parts List With a Long Name That Has To Wrap On a Small Phone Screen' },
  { identifier: '../account/login', title: 'A name that is not safe to link to' },
];

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://archive');
  const json = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  if (url.pathname === '/log') return json(200, asked);
  if (url.pathname === '/') return json(200, { stand_in: 'archive' });
  asked.push({ method: req.method, url: req.url, headers: req.headers });
  if (url.pathname !== '/advancedsearch.php' || url.searchParams.get('output') !== 'json') return json(404, {});
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  if (q.includes('"down"')) return res.writeHead(503, { 'Content-Type': 'text/html' }).end('<html>Temporarily offline</html>');
  if (q.includes('"page"')) return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>A page</html>');
  const docs = q.includes('"nothing"') ? [] : manuals;
  return json(200, { responseHeader: { status: 0, QTime: 12 }, response: { numFound: docs.length ? 31 : 0, start: 0, docs } });
}).listen(8112, '127.0.0.1', () => console.log('stand-in Internet Archive on 8112'));

// A stand-in webhook receiver: POST /hook keeps each message with its headers; /__seen tells them back.
import { createServer } from 'node:http';

const seen = [];
createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.url === '/__seen') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(seen)); return; }
    if (req.method === 'POST' && req.url === '/hook') {
      seen.push({ body: Buffer.concat(chunks).toString('utf8'), event: req.headers['x-lifeis-event'], signature: req.headers['x-lifeis-signature'] });
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end();
  });
}).listen(8105, '127.0.0.1', () => console.log('stand-in webhook receiver on 8105'));

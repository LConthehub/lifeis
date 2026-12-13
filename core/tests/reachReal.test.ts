/** The double tap, tried with the same axios the pages use, so a body is the object a page really hands over (frontend/src/reach.js). */
import { expect, it } from 'vitest';
// @ts-expect-error the pages' own axios, which core has no types for
import axios from '../../frontend/node_modules/axios/index.js';
// @ts-expect-error a page-side file, plain JavaScript with no types
import { installReach } from '../../frontend/src/reach.js';

function page() {
  const sent: { url: string; body: string; answer: () => void; fail: () => void }[] = [];
  const http: any = axios.create({
    adapter: (cfg: any) => new Promise((ok, bad) => {
      sent.push({ url: cfg.url, body: cfg.data, answer: () => ok({ data: { id: sent.length }, status: 200, statusText: 'OK', headers: {}, config: cfg }), fail: () => bad(new axios.AxiosError('Network Error', 'ERR_NETWORK', cfg, {})) });
    }),
  });
  const document: any = { body: { appendChild() {} }, addEventListener() {}, createElement: () => ({ setAttribute() {}, addEventListener() {}, append() {}, remove() {} }) };
  installReach({ axios: Object.assign(http, { getAdapter: axios.getAdapter }), document, window: {} });
  return { http, sent };
}
const moment = () => new Promise((r) => setTimeout(r, 5));

it('a double tap sends one change, and both taps get its answer', async () => {
  const { http, sent } = page();
  const a = http.post('/api/kitchen/grocery', { label: 'milk' });
  const b = http.post('/api/kitchen/grocery', { label: 'milk' });
  await moment();
  expect(sent.map((s) => s.body)).toEqual(['{"label":"milk"}']);
  sent[0]!.answer();
  expect((await a).data).toEqual((await b).data);
  const again = http.post('/api/kitchen/grocery', { label: 'milk' });
  await moment();
  expect(sent).toHaveLength(2); // on purpose, afterward: it goes
  sent[1]!.answer(); await again;
});

it('two different lines both go at once, and a failure reaches both taps', async () => {
  const { http, sent } = page();
  const one = http.post('/api/kitchen/grocery', { label: 'milk' });
  const two = http.post('/api/kitchen/grocery', { label: 'eggs' });
  const twoAgain = http.post('/api/kitchen/grocery', { label: 'eggs' });
  await moment();
  expect(sent).toHaveLength(2);
  sent[0]!.answer(); sent[1]!.fail();
  await one;
  await expect(two).rejects.toThrow('Network Error');
  await expect(twoAgain).rejects.toThrow('Network Error');
});

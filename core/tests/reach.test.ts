/** One shared message when a tap can't reach Life Is, and buttons that wait while a change is on its way (frontend/src/reach.js). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error a page-side file, plain JavaScript with no types
import { installReach, markTold, UNREACHED } from '../../frontend/src/reach.js';

type Handlers = { ok?: (r: any) => any; bad?: (e: any) => any };
function stand() {
  const requests: ((c: any) => any)[] = [];
  const responses: Handlers[] = [];
  const axios = { interceptors: { request: { use: (f: any) => requests.push(f) }, response: { use: (ok: any, bad: any) => responses.push({ ok, bad }) } } };
  const added: any[] = [];
  const listeners: Record<string, any[]> = {};
  const document: any = {
    documentElement: { dataset: {} as Record<string, string> },
    body: { appendChild: (el: any) => { el.isConnected = true; added.push(el); } },
    createElement: () => { const el: any = { children: [], setAttribute() {}, addEventListener() {}, append() {}, remove() { el.isConnected = false; }, isConnected: false }; return el; },
    addEventListener: (name: string, f: any) => { (listeners[name] ??= []).push(f); },
  };
  const start = (config: any) => requests.reduce((c, f) => f(c), config);
  const fail = (error: any) => responses[0]!.bad!(error).catch(() => {});
  const succeed = (config: any) => responses[0]!.ok!({ config });
  return { axios, document, added, listeners, start, fail, succeed };
}
const down = (config: any) => ({ isAxiosError: true, config, request: {}, message: 'Network Error' });

describe('when Life Is cannot be reached', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('says so once, in the shared words, for a failure nobody else told the person about', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const config = s.start({ url: '/api/kitchen/grocery', method: 'post' });
    await s.fail(down(config));
    await s.fail(down(s.start({ url: '/api/kitchen/grocery', method: 'post' })));
    vi.advanceTimersByTime(500);
    expect(s.added).toHaveLength(1);
    expect(s.added[0].text.textContent).toBe(UNREACHED);
  });

  it('stays quiet when the page already showed the failure itself', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const err = down(s.start({ url: '/api/things/items', method: 'post' }));
    await s.fail(err);
    markTold(err); // errorMessage() does this when a page shows its own message
    vi.advanceTimersByTime(500);
    expect(s.added).toHaveLength(0);
  });

  it('says nothing more when the page told of one failure and a second request failed in the same moment', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const err = down(s.start({ url: '/api/kitchen/grocery', method: 'post' }));
    await s.fail(down(s.start({ url: '/api/kitchen/grocery', method: 'get' })));
    await s.fail(err);
    markTold(err);
    vi.advanceTimersByTime(500);
    expect(s.added).toHaveLength(0);
    // Later, a new failure nobody told of is said as usual.
    vi.advanceTimersByTime(5000);
    await s.fail(down(s.start({ url: '/api/kitchen/grocery/3', method: 'delete' })));
    vi.advanceTimersByTime(500);
    expect(s.added).toHaveLength(1);
  });

  it('treats a proxy that answers 502, 503 or 504 as not reached, and an ordinary refusal as not', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    await s.fail({ config: s.start({ url: '/api/x', method: 'get' }), response: { status: 502 }, isAxiosError: true });
    vi.advanceTimersByTime(500);
    expect(s.added).toHaveLength(1);
    const t2 = stand();
    installReach({ axios: t2.axios, document: t2.document, window: {} });
    await t2.fail({ config: t2.start({ url: '/api/x', method: 'get' }), response: { status: 404, data: { detail: 'Not here' } }, isAxiosError: true });
    vi.advanceTimersByTime(500);
    expect(t2.added).toHaveLength(0);
  });

  it('says a refusal for a change that nothing caught, and ignores background requests and outside addresses', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    await s.fail({ config: s.start({ url: '/api/x', method: 'post' }), response: { status: 400, data: { detail: 'Say what it is' } }, isAxiosError: true });
    vi.advanceTimersByTime(500);
    expect(s.added[0].text.textContent).toBe('Say what it is');
    const q = stand();
    installReach({ axios: q.axios, document: q.document, window: {} });
    await q.fail(down(q.start({ url: '/api/x', method: 'get', headers: { 'X-Background': '1' } })));
    await q.fail(down(q.start({ url: 'https://example.org/x', method: 'get' })));
    vi.advanceTimersByTime(500);
    expect(q.added).toHaveLength(0);
  });
});

/** A button or form stand-in: it has a dataset, and says what it sits inside. */
const piece = (name: string) => { const el: any = { name, dataset: {} as Record<string, string>, closest: () => el }; return el; };
const press = (s: any, el: any) => { s.listeners.click![0]({ target: el, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() }); };

describe('while a change is on its way', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('makes only the pressed button wait, after a moment, and lets go when it is done', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const milk = piece('milk');
    const eggs = piece('eggs');
    press(s, milk);
    const config = s.start({ url: '/api/kitchen/grocery/1', method: 'put' });
    vi.advanceTimersByTime(50);
    expect(milk.dataset.sending).toBeUndefined(); // a quick change never flickers
    vi.advanceTimersByTime(200);
    expect(milk.dataset.sending).toBe('1');
    expect(s.document.documentElement.dataset.sending).toBeUndefined(); // the rest of the page is not held
    expect(eggs.dataset.sending).toBeUndefined();
    // Another tap on the same button is held, a tap on another line is not.
    const again = { target: milk, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    s.listeners.click![0](again);
    expect(again.preventDefault).toHaveBeenCalled();
    const other = { target: eggs, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    s.listeners.click![0](other);
    expect(other.preventDefault).not.toHaveBeenCalled();
    s.succeed(config);
    expect(milk.dataset.sending).toBeUndefined();
  });

  it('holds a second send of the form being sent, Enter included, and no other form', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const form = piece('add');
    const elsewhere = piece('search');
    s.listeners.submit![0]({ target: form, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() });
    const config = s.start({ url: '/api/kitchen/grocery', method: 'post' });
    vi.advanceTimersByTime(200);
    expect(form.dataset.sending).toBe('1');
    const again = { target: form, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    s.listeners.submit![0](again);
    expect(again.preventDefault).toHaveBeenCalled();
    const other = { target: elsewhere, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    s.listeners.submit![0](other);
    expect(other.preventDefault).not.toHaveBeenCalled();
    s.succeed(config);
    expect(form.dataset.sending).toBeUndefined();
  });

  it('never waits for reads or the quiet activity note, and lets go by itself after 12 seconds', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const button = piece('b');
    press(s, button);
    s.start({ url: '/api/kitchen/grocery', method: 'get' });
    s.start({ url: '/api/auth/active', method: 'post' });
    vi.advanceTimersByTime(300);
    expect(button.dataset.sending).toBeUndefined();
    press(s, button);
    s.start({ url: '/api/photos', method: 'post' });
    vi.advanceTimersByTime(300);
    expect(button.dataset.sending).toBe('1');
    vi.advanceTimersByTime(12_000);
    expect(button.dataset.sending).toBeUndefined();
  });
});

describe('the same change sent twice at once', () => {
  it('goes out once, and the second tap gets the first answer', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    let sent = 0;
    let finish: (r: any) => void = () => {};
    const adapter = (config: any) => { sent += 1; return new Promise((resolve) => { finish = (r) => resolve({ ...r, config }); }); };
    const one = s.start({ url: '/api/kitchen/grocery', method: 'post', data: '{"name":"milk"}', adapter });
    const two = s.start({ url: '/api/kitchen/grocery', method: 'post', data: '{"name":"milk"}', adapter });
    const a = one.adapter(one);
    const b = two.adapter(two);
    finish({ status: 201, data: { id: 7 } });
    const [first, second] = await Promise.all([a, b]);
    expect(sent).toBe(1);
    expect(second.data).toEqual({ id: 7 });
    expect(first.data).toEqual({ id: 7 });
    expect(second.config).toBe(two); // each caller still settles its own request
  });

  it('two different lines checked off quickly both go out at once', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    let sent = 0;
    const adapter = (config: any) => { sent += 1; return Promise.resolve({ status: 200, data: {}, config }); };
    const a = s.start({ url: '/api/kitchen/grocery/1', method: 'put', data: '{"done":true}', adapter });
    const b = s.start({ url: '/api/kitchen/grocery/2', method: 'put', data: '{"done":true}', adapter });
    await Promise.all([a.adapter(a), b.adapter(b)]);
    expect(sent).toBe(2);
  });

  it('adding milk twice on purpose, one after the other, works both times', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    let sent = 0;
    const adapter = (config: any) => { sent += 1; return Promise.resolve({ status: 201, data: { n: sent }, config }); };
    const a = s.start({ url: '/api/kitchen/grocery', method: 'post', data: '{"name":"milk"}', adapter });
    await a.adapter(a);
    const b = s.start({ url: '/api/kitchen/grocery', method: 'post', data: '{"name":"milk"}', adapter });
    const second = await b.adapter(b);
    expect(sent).toBe(2);
    expect(second.data).toEqual({ n: 2 });
  });

  it('a failure reaches both callers, and a later try is sent again', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    let sent = 0;
    const adapter = (config: any) => { sent += 1; return Promise.reject(Object.assign(new Error('Network Error'), { isAxiosError: true, config })); };
    const a = s.start({ url: '/api/x', method: 'post', data: '{}', adapter });
    const b = s.start({ url: '/api/x', method: 'post', data: '{}', adapter });
    const results = await Promise.allSettled([a.adapter(a), b.adapter(b)]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(sent).toBe(1);
    const c = s.start({ url: '/api/x', method: 'post', data: '{}', adapter });
    await c.adapter(c).catch(() => {});
    expect(sent).toBe(2);
  });
});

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

describe('while a change is on its way', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('locks buttons after a moment, holds a second form send, and lets go when it is done', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    const config = s.start({ url: '/api/kitchen/grocery', method: 'post' });
    expect(s.document.documentElement.dataset.sending).toBeUndefined(); // a quick change never flickers
    vi.advanceTimersByTime(200);
    expect(s.document.documentElement.dataset.sending).toBe('1');
    const event = { preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    s.listeners.submit![0](event);
    expect(event.preventDefault).toHaveBeenCalled();
    s.succeed(config);
    expect(s.document.documentElement.dataset.sending).toBeUndefined();
    const again = { preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    s.listeners.submit![0](again);
    expect(again.preventDefault).not.toHaveBeenCalled();
  });

  it('never locks for reads or the quiet activity note, and lets go by itself after 12 seconds', async () => {
    const s = stand();
    installReach({ axios: s.axios, document: s.document, window: {} });
    s.start({ url: '/api/kitchen/grocery', method: 'get' });
    s.start({ url: '/api/auth/active', method: 'post' });
    vi.advanceTimersByTime(300);
    expect(s.document.documentElement.dataset.sending).toBeUndefined();
    s.start({ url: '/api/photos', method: 'post' });
    vi.advanceTimersByTime(300);
    expect(s.document.documentElement.dataset.sending).toBe('1');
    vi.advanceTimersByTime(12_000);
    expect(s.document.documentElement.dataset.sending).toBeUndefined();
  });
});

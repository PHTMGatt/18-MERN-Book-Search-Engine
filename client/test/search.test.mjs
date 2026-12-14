import test, { after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Vite loads the client's TypeScript here. Nothing listens on a port and no real book service is called.
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { searchBooks, searchBookSuggestions } = await vite.ssrLoadModule('/src/utils/API.ts');

// Real time limits are seconds long; here every limit runs out after a moment.
mock.method(AbortSignal, 'timeout', () => {
  const limit = new AbortController();
  setTimeout(() => limit.abort(new DOMException('Too slow', 'TimeoutError')), 5);
  return limit.signal;
});
const silent = signal => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
const soon = work => Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error('Still waiting')), 500))]);
const shelf = { ok: true, json: async () => ({ docs: [{ key: '/works/1', title: 'There and Back Again', author_name: ['Bilbo'] }] }) };

let asked;
let google;
let openLibrary;
beforeEach(() => {
  asked = [];
  globalThis.fetch = (url, { signal } = {}) => {
    const { hostname } = new URL(url);
    asked.push(hostname);
    return hostname === 'www.googleapis.com' ? google(signal) : openLibrary(signal);
  };
});

test('a silent Google hands the search to Open Library', async () => {
  google = silent;
  openLibrary = async () => shelf;
  const books = await soon(searchBooks('hobbit'));
  assert.equal(books[0].title, 'There and Back Again');
  assert.deepEqual(asked, ['www.googleapis.com', 'openlibrary.org']);
});

test('Google sending its headers and then stopping counts as silent too', async () => {
  google = async signal => ({ ok: true, json: () => silent(signal) });
  openLibrary = async () => shelf;
  assert.equal((await soon(searchBooks('hobbit'))).length, 1);
});

test('when both services are silent the search ends with an error', async () => {
  google = silent;
  openLibrary = silent;
  await assert.rejects(soon(searchBooks('hobbit')), /Too slow/);
});

test('silent suggestions end too', async () => {
  openLibrary = silent;
  await assert.rejects(soon(searchBookSuggestions('hobbit')), /Too slow/);
});

test('a browser without AbortSignal.timeout can still search', async t => {
  const { timeout } = AbortSignal;
  AbortSignal.timeout = undefined;
  t.after(() => { AbortSignal.timeout = timeout; });
  google = async () => ({ ok: false });
  openLibrary = async () => shelf;
  assert.equal((await soon(searchBooks('hobbit'))).length, 1);
  assert.equal((await soon(searchBookSuggestions('hobbit'))).length, 1);
});

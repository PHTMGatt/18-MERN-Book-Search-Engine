import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ApolloClient, ApolloLink, CombinedGraphQLErrors, InMemoryCache } from '@apollo/client';
import { of } from 'rxjs';
import { createServer } from 'vite';

// Vite loads the client's TypeScript here. Nothing listens on a port and no browser opens.
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const load = path => vite.ssrLoadModule(path);

const stored = new Map();
const events = [];
globalThis.localStorage = {
  getItem: key => stored.get(key) ?? null,
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: key => stored.delete(key),
};
globalThis.window = { location: { assign: path => events.push('go ' + path) }, dispatchEvent: event => events.push(event.type) };

const { default: Auth } = await load('/src/utils/auth.ts');
const { getSavedBookIds, saveBookIds } = await load('/src/utils/localStorage.ts');
const { LOGIN_USER, SAVE_BOOK } = await load('/src/utils/mutations.ts');
const { GET_ME } = await load('/src/utils/queries.ts');

beforeEach(() => {
  stored.clear();
  events.length = 0;
  stored.set('id_token', 'first reader');
  saveBookIds(['one', 'two']);
});

test('logging out forgets which books the reader saved', () => {
  const { logout } = Auth; // The navbar hands this method over as a bare click handler.
  logout();
  assert.equal(localStorage.getItem('id_token'), null);
  assert.deepEqual(getSavedBookIds(), []);
  assert.deepEqual(events, ['go /']);
});

test('logging in swaps the saved list for the new reader’s own shelf', () => {
  Auth.login('second reader', ['three']);
  assert.equal(localStorage.getItem('id_token'), 'second reader');
  assert.deepEqual(getSavedBookIds(), ['three']);
  Auth.login('new account');
  assert.deepEqual(getSavedBookIds(), []);
});

const refusal = code => ({ data: null, errors: [{ message: 'Refused', extensions: { code } }] });
const book = { bookId: 'one', title: 'A book', authors: ['An author'], description: 'A story.' };
const send = {
  getMe: client => client.query({ query: GET_ME }),
  saveBook: client => client.mutate({ mutation: SAVE_BOOK, variables: { bookData: book } }),
  login: client => client.mutate({ mutation: LOGIN_USER, variables: { email: 'reader@example.org', password: 'a' } }),
};

for (const [name, operation, result, ended] of [
  ['getMe finds no reader', 'getMe', { data: { getMe: null } }, true],
  ['a save is refused', 'saveBook', refusal('UNAUTHENTICATED'), true],
  ['the database fails', 'getMe', { data: { getMe: null }, errors: refusal('INTERNAL_SERVER_ERROR').errors }, false],
  ['the shelf is full', 'saveBook', refusal('SHELF_FULL'), false],
  ['a login has the wrong password', 'login', refusal('UNAUTHENTICATED'), false],
]) {
  test(`the session ${ended ? 'ends and asks for a login' : 'stays'} when ${name}`, async () => {
    const { sessionLink } = await load('/src/utils/session.ts');
    const client = new ApolloClient({ link: sessionLink.concat(new ApolloLink(() => of(result))), cache: new InMemoryCache() });
    await send[operation](client).catch(() => {});
    assert.equal(localStorage.getItem('id_token'), ended ? null : 'first reader');
    assert.deepEqual(getSavedBookIds(), ended ? [] : ['one', 'two']);
    assert.deepEqual(events, ended ? ['session-ended'] : []);
  });
}

test('a late refusal of an old session leaves a newer login alone', async () => {
  const { sessionLink } = await load('/src/utils/session.ts');
  const late = new ApolloLink(() => {
    Auth.login('second reader', ['three']); // Another tab logs in while the answer is on its way.
    return of({ data: { getMe: null } });
  });
  await send.getMe(new ApolloClient({ link: sessionLink.concat(late), cache: new InMemoryCache() })).catch(() => {});
  assert.equal(localStorage.getItem('id_token'), 'second reader');
  assert.deepEqual(getSavedBookIds(), ['three']);
  assert.ok(!events.includes('session-ended'));
});

test('a failed save says what the reader can do about it', async () => {
  const { saveErrorMessage } = await load('/src/utils/session.ts');
  const message = code => saveErrorMessage(new CombinedGraphQLErrors(refusal(code)));
  assert.match(message('SHELF_FULL'), /shelf is full/i);
  assert.doesNotMatch(message('SHELF_FULL'), /try again/i);
  assert.match(message('UNAUTHENTICATED'), /log in again/i);
  assert.match(message('INTERNAL_SERVER_ERROR'), /try again/i);
  assert.match(saveErrorMessage(new Error('offline')), /try again/i);
});

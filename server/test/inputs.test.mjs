import test from 'node:test';
import assert from 'node:assert/strict';
import { request, setup, User, user, password, signup, save, saveBook, book, refused } from './support.mjs';

function signupResult(app, overrides) {
  return request(app, signup, { u: user.username, e: user.email, p: password(), ...overrides });
}

test('the legacy save handler checks the link length before writing', async t => {
  await setup(t);
  const update = t.mock.method(User.collection, 'findOneAndUpdate', async () => ({ ...user, savedBooks: [book] }));
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json() {} };
  await saveBook({ user, body: { ...book, link: 'a'.repeat(2049) } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(update.mock.callCount(), 0);
  await saveBook({ user, body: { ...book, link: 'a'.repeat(2048) } }, { json() {} });
  assert.equal(update.mock.callCount(), 1);
});

test('the legacy save handler masks storage failures', async t => {
  await setup(t);
  t.mock.method(User.collection, 'findOneAndUpdate', async () => { throw new Error('private storage diagnostic'); });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; } };
  await saveBook({ user, body: book }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { message: 'Something went wrong.' });
});

test('signup rejects a long email before testing its pattern', async t => {
  const app = await setup(t);
  const insert = t.mock.method(User.collection, 'insertOne', async () => ({}));
  const email = 'a'.repeat(250) + '@example.org';
  const original = RegExp.prototype.exec;
  let patternRuns = 0;
  t.mock.method(RegExp.prototype, 'exec', function (text) {
    if (text === email) patternRuns++;
    return original.call(this, text);
  });
  const result = await signupResult(app, { e: email });
  assert.equal(patternRuns, 0);
  refused(result);
  assert.equal(insert.mock.callCount(), 0);
});

for (const [name, input] of [
  ['malformed email', { e: 'a@b@c.example' }],
  ['long username', { u: 'u'.repeat(65) }],
  ['short password', { p: 'a'.repeat(7) }],
  ['short Unicode password', { p: '📚'.repeat(4) }],
  ['password above 72 bytes', { p: 'é'.repeat(36) + 'a' }],
]) {
  test('signup rejects ' + name + ' before insertion', async t => {
    const app = await setup(t);
    const insert = t.mock.method(User.collection, 'insertOne', async () => ({}));
    refused(await signupResult(app, input));
    assert.equal(insert.mock.callCount(), 0);
  });
}

test('signup accepts eight characters and 72 bytes at the boundaries', async t => {
  const app = await setup(t);
  t.mock.method(User.collection, 'insertOne', async () => ({}));
  for (const p of ['x'.repeat(8), 'é'.repeat(36)]) assert.ok((await signupResult(app, { p })).body.data?.addUser.token);
});

for (const [key, value] of [
  ['bookId', 'a'.repeat(257)], ['title', 'a'.repeat(513)],
  ['description', 'a'.repeat(8193)], ['image', 'a'.repeat(2049)],
  ['author length', ['a'.repeat(129)]], ['author count', Array(33).fill('A')],
]) {
  test('saveBook checks ' + key + ' before the database update', async t => {
    const app = await setup(t);
    const update = t.mock.method(User.collection, 'findOneAndUpdate', async () => ({ ...user, savedBooks: [book] }));
    const b = { ...book, [key.startsWith('author') ? 'authors' : key]: value };
    refused(await request(app, save, { b }, { auth: true }));
    assert.equal(update.mock.callCount(), 0);
  });
}

test('a full shelf has its own error code, apart from an invalid book', async t => {
  const app = await setup(t);
  const savedBooks = Array.from({ length: 100 }, (_, i) => ({ ...book, bookId: String(i) }));
  t.mock.method(User.collection, 'findOneAndUpdate', async () => null);
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, savedBooks }));
  const result = await request(app, save, { b: { ...book, bookId: 'new' } }, { auth: true });
  assert.equal(result.body.errors?.[0].extensions.code, 'SHELF_FULL');
});

for (const scenario of ['duplicate', 'last space']) {
  test('saveBook guards the atomic update at ' + scenario, async t => {
    const app = await setup(t);
    const savedBooks = scenario === 'duplicate' ? [book] : Array.from({ length: 99 }, (_, i) => ({ ...book, bookId: String(i) }));
    t.mock.method(User.collection, 'findOne', async () => ({ ...user, savedBooks }));
    t.mock.method(User.collection, 'findOneAndUpdate', async (filter, update) => {
      assert.equal(String(filter._id), String(user._id));
      const excluded = filter['savedBooks.bookId']?.$ne;
      if (savedBooks.some(b => b.bookId === excluded)) return null;
      if (filter['savedBooks.99']?.$exists === false && savedBooks[99]) return null;
      savedBooks.push((update.$push || update.$addToSet).savedBooks);
      return { ...user, savedBooks };
    });
    const add = bookId => request(app, save, { b: { ...book, bookId, title: 'Updated title' } }, { auth: true });
    if (scenario === 'duplicate') {
      assert.equal((await add(book.bookId)).body.data?.saveBook.bookCount, 1);
      assert.equal(savedBooks[0].title, book.title);
    } else {
      const results = await Promise.all([add('first'), add('second')]);
      assert.equal(results.filter(r => r.body.errors).length, 1);
      assert.equal(savedBooks.length, 100);
    }
  });
}

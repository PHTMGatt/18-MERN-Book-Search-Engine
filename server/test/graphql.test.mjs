import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { setup, request, User, user, signin, password, save, book, signup } from './support.mjs';

const query = '{getMe{username}}';
const remove = 'deleteBook(bookId:"sample"){bookCount}';
for (const [name, operation] of [
  ['aliases', `mutation {first:${remove} second:${remove}}`],
  ['fragments', `mutation { ...A ... on Mutation { second:${remove} }} fragment A on Mutation { first:${remove} }`],
]) {
  test('mutation validation rejects two root fields through ' + name, async t => {
    const app = await setup(t);
    const update = t.mock.method(User.collection, 'findOneAndUpdate', async () => user);
    const result = await request(app, operation, {}, { auth: true });
    assert.equal(result.body.errors?.[0].extensions.code, 'GRAPHQL_VALIDATION_FAILED');
    assert.equal(update.mock.callCount(), 0);
  });
}

test('one mutation and queries with multiple fields still execute', async t => {
  const app = await setup(t);
  t.mock.method(User.collection, 'findOneAndUpdate', async () => user);
  assert.ok((await request(app, `mutation { ...A } fragment A on Mutation { ${remove} }`, {}, { auth: true })).body.data?.deleteBook);
  assert.deepEqual((await request(app, '{a:getMe{email} b:getMe{username}}')).body.data, { a: null, b: null });
});

test('production request limit uses the nearest forwarded address only', async t => {
  process.env.NODE_ENV = 'production';
  t.after(() => { process.env.NODE_ENV = 'test'; });
  const app = await setup(t);
  const send = (far, near) => request(app, query, {}, { headers: { 'x-forwarded-for': far + ', ' + near } });
  for (let i = 0; i < 120; i++) assert.equal((await send('192.0.2.3', '192.0.2.2')).status, 200);
  assert.equal((await send('192.0.2.4', '192.0.2.2')).status, 429);
  assert.equal((await send('192.0.2.4', '192.0.2.5')).status, 200);
});

test('a full request list forgets its oldest address instead of refusing a new one', async t => {
  const app = await setup(t, { maxKeys: 2 });
  const send = ip => request(app, query, {}, { ip });
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    for (let i = 0; i < 120; i++) assert.equal((await send(ip)).status, 200);
    assert.equal((await send(ip)).status, 429);
  }
  assert.equal((await send('192.0.2.3')).status, 200);
  assert.equal((await send('192.0.2.2')).status, 429, 'newer limits stay');
  assert.equal((await send('192.0.2.1')).status, 200, 'the list stays at two addresses');
});

test('a full login list cannot keep a reader with the right password out', async t => {
  const app = await setup(t, { maxKeys: 2 });
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, password: 'fixture' }));
  const compare = t.mock.method(bcrypt, 'compare', async () => false);
  for (let i = 1; i <= 5; i++) {
    const guess = await request(app, signin, { e: i + '@example.org', p: password() }, { ip: '192.0.2.' + i });
    assert.equal(guess.body.errors[0].extensions.code, 'UNAUTHENTICATED');
  }
  compare.mock.mockImplementation(async () => true);
  assert.ok((await request(app, signin, { e: user.email, p: password() }, { ip: '192.0.2.9' })).body.data?.login.token);
});

for (const dimension of ['account and address', 'address']) {
  test('failed login limit follows the ' + dimension + ' across concurrent requests', async t => {
    const app = await setup(t);
    const check = t.mock.method(User.collection, 'findOne', async () => null);
    t.mock.method(bcrypt, 'compare', async () => false);
    const count = dimension === 'address' ? 15 : 5;
    const attempt = i => request(app, signin, { e: dimension === 'address' ? i + '@example.org' : user.email, p: password() },
      { ip: '192.0.2.1' });
    const results = await Promise.all(Array.from({ length: count + 1 }, (_, i) => attempt(i)));
    assert.equal(results.filter(r => r.body.errors?.[0].extensions.code === 'RATE_LIMITED').length, 1);
    assert.equal(check.mock.callCount(), count);
    assert.equal((await request(app, signin, { e: 'fresh@example.org', p: password() }, { ip: '192.0.2.30' })).body.errors[0].extensions.code, 'UNAUTHENTICATED');
  });
}

test('successful logins and database errors release login slots', async t => {
  const app = await setup(t);
  let offline = true;
  t.mock.method(User.collection, 'findOne', async () => {
    if (offline) throw new Error('storage unavailable');
    return { ...user, password: 'fixture' };
  });
  t.mock.method(bcrypt, 'compare', async () => true);
  for (let i = 0; i < 6; i++) assert.ok((await request(app, signin, { e: user.email, p: password() })).body.errors);
  offline = false;
  for (let i = 0; i < 6; i++) assert.ok((await request(app, signin, { e: user.email, p: password() })).body.data?.login.token);
});

test('production headers protect pages and permit the client resources', async t => {
  process.env.NODE_ENV = 'production';
  t.after(() => { process.env.NODE_ENV = 'test'; });
  const app = await setup(t);
  const { headers } = await request(app, query);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'DENY');
  assert.equal(headers['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(headers['strict-transport-security'], /max-age=[1-9]/);
  const csp = Object.fromEntries(headers['content-security-policy'].split(';').map(s => s.trim().split(/\s+/)).map(([k,...v]) => [k,v]));
  assert.deepEqual(csp['script-src'], ["'self'"]);
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
  for (const [key, sources] of Object.entries({
    'img-src': ["'self'", 'https://books.google.com', 'https://covers.openlibrary.org', 'https://archive.org', 'https://*.archive.org'],
    'connect-src': ["'self'", 'https://www.googleapis.com', 'https://openlibrary.org'],
    'style-src': ["'self'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'https://fonts.gstatic.com'],
  })) for (const source of sources) assert.ok(csp[key]?.includes(source));
});

test('introspection follows environment and HSTS stays off in development', async t => {
  const op = '{__schema{queryType{name}}}';
  assert.ok((await request(await setup(t), op)).body.data?.__schema);
  process.env.NODE_ENV = 'production';
  t.after(() => { process.env.NODE_ENV = 'test'; });
  const prod = await setup(t);
  assert.equal((await request(prod, op)).body.errors?.[0].extensions.code, 'GRAPHQL_VALIDATION_FAILED');
  process.env.NODE_ENV = 'test';
  assert.equal((await request(await setup(t), query)).headers['strict-transport-security'], undefined);
});

test('unexpected database errors are masked in the HTTP response', async t => {
  const app = await setup(t);
  t.mock.method(User.collection, 'findOneAndUpdate', async () => { throw new Error('private storage diagnostic'); });
  const result = await request(app, save, { b: book }, { auth: true });
  assert.equal(result.body.errors?.[0].message, 'Something went wrong.');
  assert.equal(result.body.errors[0].extensions.stacktrace, undefined);
});

test('a duplicate signup has a safe, specific message', async t => {
  const app = await setup(t);
  t.mock.method(User.collection, 'insertOne', async () => { throw Object.assign(new Error('index diagnostic'), { code: 11000 }); });
  const result = await request(app, signup, { u: user.username, e: user.email, p: password() });
  assert.match(result.body.errors?.[0].message, /already in use/i);
});

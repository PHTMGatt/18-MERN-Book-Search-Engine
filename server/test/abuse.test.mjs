import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import { parse, print, visit } from 'graphql';
import { setup, request, User, user, book, password, signup, signin } from './support.mjs';

const code = result => result.body.errors?.[0].extensions.code;
const shelf = Array.from({ length: 100 }, (_, i) => ({ ...book, bookId: String(i), description: 'd'.repeat(50) }));

async function clientOperations() {
  const files = ['queries', 'mutations'].map(name => readFile(new URL(`../../client/src/utils/${name}.ts`, import.meta.url), 'utf8'));
  const found = (await Promise.all(files)).flatMap(text => [...text.matchAll(/gql`([^`]*)`/g)].map(match => parse(match[1])));
  // Apollo Client asks for __typename in every nested selection.
  return found.map(document => print(visit(document, {
    SelectionSet: (node, _key, parent) => parent.kind === 'OperationDefinition' ? undefined
      : { ...node, selections: [...node.selections, { kind: 'Field', name: { kind: 'Name', value: '__typename' } }] },
  })));
}

test('an oversized document is refused while parsing, before validation can stall', async t => {
  const app = await setup(t);
  const started = performance.now();
  const result = await request(app, '{getMe{' + 'email '.repeat(4000) + '}}');
  assert.equal(code(result), 'GRAPHQL_PARSE_FAILED');
  assert.ok(performance.now() - started < 1000);
});

test('every operation the client sends stays inside the query limits', async t => {
  const app = await setup(t);
  const operations = await clientOperations();
  assert.equal(operations.length, 5);
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, savedBooks: shelf }));
  t.mock.method(User.collection, 'findOneAndUpdate', async () => ({ ...user, savedBooks: shelf }));
  t.mock.method(User.collection, 'insertOne', async () => ({}));
  t.mock.method(bcrypt, 'compare', async () => true);
  const variables = { username: user.username, email: user.email, password: password(), bookData: book, bookId: book.bookId };
  for (const operation of operations) {
    const result = await request(app, operation, variables, { auth: true });
    assert.equal(result.body.errors, undefined);
    assert.ok(Object.values(result.body.data)[0]);
  }
});

for (const [name, query] of [
  ['root aliases', '{a:getMe{email} b:getMe{email} c:getMe{email}}'],
  ['nested shelf aliases', '{getMe{a:savedBooks{title} b:savedBooks{title} c:savedBooks{title}}}'],
  ['book field aliases', '{getMe{savedBooks{a:description b:description c:description}}}'],
  ['aliases spread over two reads', '{a:getMe{savedBooks{a:title b:title}} b:getMe{savedBooks{title}}}'],
  ['inline fragments', '{getMe{savedBooks{...on Book{a:title} ...on Book{b:title} ...on Book{c:title}}}}'],
  ['nested fragments', `{a:getMe{...U} b:getMe{...U}} fragment U on User{a:savedBooks{...B} b:savedBooks{...B}}
    fragment B on Book{a:description b:description}`],
]) {
  test('a signed-in reader cannot multiply a full shelf with ' + name, async t => {
    const app = await setup(t);
    const read = t.mock.method(User.collection, 'findOne', async () => ({ ...user, savedBooks: shelf }));
    const result = await request(app, query, {}, { auth: true });
    assert.equal(code(result), 'GRAPHQL_VALIDATION_FAILED');
    assert.match(result.body.errors[0].message, /no more than twice/);
    assert.equal(read.mock.callCount(), 0);
  });
}

test('counting selections stops on fragments that repeat or contain each other', async t => {
  const app = await setup(t);
  const started = performance.now();
  for (const query of [
    '{getMe{...A}} fragment A on User{...B} fragment B on User{...A}',
    '{getMe{...F0}} ' + Array.from({ length: 8 }, (_, i) => `fragment F${i} on User{...F${i + 1} ...F${i + 1}}`).join(' ') +
      ' fragment F8 on User{email}',
  ]) assert.ok((await request(app, query, {}, { auth: true })).body.errors.some(error => /no more than twice/.test(error.message)));
  assert.ok(performance.now() - started < 1000);
});

test('two reads of the same reader in one request share one database lookup', async t => {
  const app = await setup(t);
  const read = t.mock.method(User.collection, 'findOne', async () => ({ ...user, savedBooks: shelf }));
  const send = () => request(app, '{a:getMe{email} b:getMe{savedBooks{title}}}', {}, { auth: true });
  const { body } = await send();
  assert.equal(body.data.a.email, user.email);
  assert.equal(body.data.b.savedBooks.length, 100);
  assert.equal(read.mock.callCount(), 1);
  await send();
  assert.equal(read.mock.callCount(), 2);
});

test('signups have their own limit per address, checked before any hashing', async t => {
  const app = await setup(t);
  t.mock.method(User.collection, 'insertOne', async () => { throw Object.assign(new Error('duplicate'), { code: 11000 }); });
  const hash = t.mock.method(bcrypt, 'hash', async () => 'fixture');
  const join = ip => request(app, signup, { u: user.username, e: user.email, p: password() }, { ip });
  const results = await Promise.all(Array.from({ length: 12 }, () => join('192.0.2.1')));
  assert.equal(results.filter(result => code(result) === 'RATE_LIMITED').length, 2);
  assert.equal(hash.mock.callCount(), 10);
  assert.equal(code(await join('192.0.2.2')), 'BAD_USER_INPUT');

  t.mock.method(User.collection, 'findOne', async () => ({ ...user, password: 'fixture' }));
  t.mock.method(bcrypt, 'compare', async () => true);
  assert.ok((await request(app, signin, { e: user.email, p: password() }, { ip: '192.0.2.1' })).body.data?.login.token);
});

test('a signup refused before hashing does not use up the limit', async t => {
  const app = await setup(t);
  t.mock.method(User.collection, 'insertOne', async () => ({}));
  for (let i = 0; i < 12; i++) {
    assert.equal(code(await request(app, signup, { u: user.username, e: user.email, p: 'short' })), 'BAD_USER_INPUT');
  }
  assert.ok((await request(app, signup, { u: user.username, e: user.email, p: password() })).body.data?.addUser.token);
});

test('a stranger failing logins on an email cannot keep its reader out', async t => {
  const app = await setup(t);
  const right = password();
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, password: 'fixture' }));
  t.mock.method(bcrypt, 'compare', async given => given === right);
  const attempt = (p, ip) => request(app, signin, { e: user.email, p }, { ip });
  for (let i = 0; i < 40; i++) await attempt(password(), '198.51.100.' + (i % 20));
  assert.equal(code(await attempt(password(), '192.0.2.9')), 'UNAUTHENTICATED');
  assert.ok((await attempt(right, '192.0.2.9')).body.data?.login.token);
});

test('guessing one email from many addresses gets fewer tries at each new address', async t => {
  const app = await setup(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, password: 'fixture' }));
  const check = t.mock.method(bcrypt, 'compare', async () => false);
  const triesFrom = async (ip, e = user.email) => {
    check.mock.resetCalls();
    for (let i = 0; i < 6; i++) await request(app, signin, { e, p: password() }, { ip });
    return check.mock.callCount();
  };
  for (const last of [1, 2, 3, 4]) assert.equal(await triesFrom('198.51.100.' + last), 5);
  assert.equal(await triesFrom('198.51.100.5'), 2);
  assert.equal(await triesFrom('198.51.100.6', 'other@example.org'), 5);
  now += 15 * 60_000 + 1;
  assert.equal(await triesFrom('198.51.100.7'), 5);
});

test('one IPv6 network shares a limit while IPv4 addresses stay separate', async t => {
  const app = await setup(t);
  const status = async ip => (await request(app, '{getMe{email}}', {}, { ip })).status;
  for (let i = 0; i < 120; i++) assert.equal(await status('2001:db8:1:2::' + i.toString(16)), 200);
  assert.equal(await status('2001:DB8:1:2:ffff:ffff:ffff:ffff'), 429);
  assert.equal(await status('2001:db8:1:3::1'), 200);
  for (let i = 0; i < 120; i++) await status('::ffff:192.0.2.1');
  for (const same of ['::ffff:192.0.2.1', '::ffff:c000:201', '192.0.2.1']) assert.equal(await status(same), 429);
  for (const other of ['::ffff:192.0.2.2', '192.0.2.3']) assert.equal(await status(other), 200);
});

// On Render every visitor arrives from a shared Cloudflare or Render address.
function onRender(t) {
  process.env.RENDER = 'true';
  process.env.NODE_ENV = 'production';
  t.after(() => { delete process.env.RENDER; process.env.NODE_ENV = 'test'; });
}

const arrive = (app, visitor, forwarded = '198.51.100.1') => request(app, '{getMe{email}}', {}, {
  headers: { 'x-forwarded-for': forwarded, ...(visitor === undefined ? {} : { 'cf-connecting-ip': visitor }) },
});

test('on Render a visitor gets no new allowance by changing X-Forwarded-For', async t => {
  onRender(t);
  const app = await setup(t);
  for (let i = 0; i < 120; i++) await arrive(app, '192.0.2.1', '198.51.100.' + i);
  assert.equal((await arrive(app, '192.0.2.1', '198.51.100.200')).status, 429);
});

test('on Render visitors behind one shared address keep separate allowances', async t => {
  onRender(t);
  const app = await setup(t);
  for (let i = 0; i < 120; i++) await arrive(app, '192.0.2.1');
  assert.equal((await arrive(app, '192.0.2.1')).status, 429);
  assert.equal((await arrive(app, '192.0.2.2')).status, 200);

  t.mock.method(User.collection, 'insertOne', async () => { throw Object.assign(new Error('duplicate'), { code: 11000 }); });
  t.mock.method(User.collection, 'findOne', async () => null);
  t.mock.method(bcrypt, 'hash', async () => 'fixture');
  t.mock.method(bcrypt, 'compare', async () => false);
  const from = (visitor, operation, variables) => request(app, operation, variables, {
    headers: { 'x-forwarded-for': '198.51.100.1', 'cf-connecting-ip': visitor },
  });
  const join = visitor => from(visitor, signup, { u: user.username, e: user.email, p: password() });
  const guess = (visitor, i) => from(visitor, signin, { e: i + '@example.org', p: password() });
  for (let i = 0; i < 10; i++) await join('192.0.2.3');
  for (let i = 0; i < 15; i++) await guess('192.0.2.3', i);
  assert.equal(code(await join('192.0.2.3')), 'RATE_LIMITED');
  assert.equal(code(await guess('192.0.2.3', 'x')), 'RATE_LIMITED');
  assert.equal(code(await join('192.0.2.4')), 'BAD_USER_INPUT');
  assert.equal(code(await guess('192.0.2.4', 'x')), 'UNAUTHENTICATED');
});

test('on Render one IPv6 network still shares a limit', async t => {
  onRender(t);
  const app = await setup(t);
  for (let i = 0; i < 120; i++) await arrive(app, '2001:db8:1:2::' + i.toString(16), '198.51.100.' + i);
  assert.equal((await arrive(app, '2001:db8:1:2:ffff::1')).status, 429);
  assert.equal((await arrive(app, '2001:db8:1:3::1')).status, 200);
});

test('outside Render a visitor cannot pick their address with a header', async t => {
  for (const value of [undefined, 'false', '1']) {
    if (value) process.env.RENDER = value;
    t.after(() => { delete process.env.RENDER; });
    const app = await setup(t);
    const send = visitor => request(app, '{getMe{email}}', {}, { headers: { 'cf-connecting-ip': visitor } });
    for (let i = 0; i < 120; i++) await send('192.0.2.' + i);
    assert.equal((await send('203.0.113.9')).status, 429);
  }
});

test('on Render an unusable visitor header falls back to the request address', async t => {
  onRender(t);
  const app = await setup(t);
  const unusable = ['', 'nonsense', '192.0.2.300', '192.0.2.1, 192.0.2.2', '192.0.2.1:443', undefined];
  for (let i = 0; i < 120; i++) assert.equal((await arrive(app, unusable[i % unusable.length])).status, 200);
  for (const visitor of unusable) assert.equal((await arrive(app, visitor)).status, 429);
  assert.equal((await arrive(app, 'nonsense', '198.51.100.2')).status, 200);
});

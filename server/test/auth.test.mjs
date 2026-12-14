import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { setup, request, User, user, password, signup, signin, createUser, login, createApp,
  authenticateToken, signToken } from './support.mjs';

test('signup, getMe and token verification keep credentials and requests out of logs', async t => {
  const app = await setup(t);
  t.mock.method(User, 'create', async () => user);
  t.mock.method(User.collection, 'findOne', async () => user);
  const signed = await request(app, signup, { u: user.username, e: user.email, p: password() });
  assert.ok(signed.body.data?.addUser.token);
  const me = await request(app, '{getMe{email}}', {}, { auth: true });
  assert.equal(me.body.data?.getMe.email, user.email);
  authenticateToken({ req: { headers: { authorization: 'Bearer invalid' } } });
  for (const name of ['log', 'error', 'warn', 'debug', 'info']) assert.equal(console[name].mock.callCount(), 0);
});

test('login signs the email and leaves the stored password out of all claims', async t => {
  const app = await setup(t);
  const p = password();
  const stored = await bcrypt.hash(p, 10);
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, password: stored }));
  const result = await request(app, signin, { e: user.email, p });
  assert.ok(result.body.data?.login.token);
  const claims = jwt.decode(result.body.data.login.token);
  assert.ok(claims.email === user.email && !JSON.stringify(claims).includes(stored));
});

test('legacy create and login handlers sign the email and keep signup quiet', async t => {
  await setup(t);
  const p = password();
  const doc = { ...user, password: await bcrypt.hash(p, 10), isCorrectPassword: async () => true };
  t.mock.method(User, 'create', async () => doc);
  t.mock.method(User, 'findOne', async () => doc);
  for (const handler of [createUser, login]) {
    let rightEmail = false;
    await handler({ body: { email: user.email, password: p } }, { json({ token }) { rightEmail = jwt.decode(token).email === user.email; } });
    assert.ok(rightEmail);
  }
  assert.equal(console.log.mock.callCount(), 0);
});

test('unknown and wrong logins run one same-cost bcrypt comparison and return one error', async t => {
  const app = await setup(t);
  const stored = await bcrypt.hash(password(), 10);
  const compare = t.mock.method(bcrypt, 'compare');
  t.mock.method(User.collection, 'findOne', async ({ email }) => email === user.email ? { ...user, password: stored } : null);
  const failures = [];
  for (const e of [user.email, 'other@example.org']) {
    compare.mock.resetCalls();
    const { body } = await request(app, signin, { e, p: password() });
    assert.equal(compare.mock.callCount(), 1);
    const hash = compare.mock.calls[0].arguments[1];
    assert.equal(bcrypt.getRounds(hash), 10);
    failures.push(body.errors[0].message);
  }
  assert.equal(failures[0], failures[1]);
});

test('legacy signup keeps the stored password out of its JSON response', async t => {
  await setup(t);
  t.mock.method(User.collection, 'insertOne', async () => ({}));
  let hidden = false;
  await createUser({ body: { ...user, password: password() } }, {
    json(result) { hidden = !Object.hasOwn(JSON.parse(JSON.stringify(result)).user, 'password'); },
  });
  assert.ok(hidden);
});

test('login accepts an existing short password', async t => {
  const app = await setup(t);
  const p = password()[0];
  const stored = await bcrypt.hash(p, 10);
  t.mock.method(User.collection, 'findOne', async () => ({ ...user, password: stored }));
  assert.ok((await request(app, signin, { e: user.email, p })).body.data?.login.token);
});

test('verification permits only the signing algorithm', async t => {
  await setup(t);
  const verify = t.mock.method(jwt, 'verify');
  const token = signToken(user.username, user.email, user._id);
  assert.ok(authenticateToken({ req: { headers: { authorization: 'Bearer ' + token } } }).user);
  assert.deepEqual(verify.mock.calls[0].arguments[2]?.algorithms, ['HS256']);
  assert.equal(jwt.decode(token, { complete: true }).header.alg, 'HS256');
});

for (const [name, value, valid] of [
  ['missing', undefined, false], ['31 characters', password() + password().slice(0, 7), false],
  ['16 Unicode characters', '📚'.repeat(16), false], ['32 characters', password() + password().slice(0, 8), true],
]) {
  test(`production startup checks the signing secret with ${name}`, async t => {
    const previous = process.env.JWT_SECRET_KEY;
    process.env.NODE_ENV = 'production';
    if (value) process.env.JWT_SECRET_KEY = value;
    else delete process.env.JWT_SECRET_KEY;
    t.after(() => { process.env.NODE_ENV = 'test'; process.env.JWT_SECRET_KEY = previous; });
    const start = async () => { const { server } = await createApp(); await server.stop(); };
    if (!valid) await assert.rejects(start, /32/);
    else await start();
  });
}

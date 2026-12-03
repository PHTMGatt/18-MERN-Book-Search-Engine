// GraphQL resolver tests against an in-memory MongoDB (never a real database).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { ApolloServer } from '@apollo/server';

process.env.JWT_SECRET_KEY = 'fake-test-secret-not-real';

const { typeDefs, resolvers } = await import('../dist/schemas/index.js');
const { authenticateToken } = await import('../dist/services/auth.js');
const { default: User } = await import('../dist/models/User.js');

let mongod;
let apollo;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('books-test'));
  await User.init();
  apollo = new ApolloServer({ typeDefs, resolvers });
  await apollo.start();
});

after(async () => {
  await apollo?.stop();
  await mongoose.disconnect();
  await mongod?.stop();
});

beforeEach(async () => {
  await User.deleteMany({});
});

/** Runs an operation the same way the server does: context comes from authenticateToken. */
const run = async (query, variables = {}, token) => {
  const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const contextValue = authenticateToken({ req });
  const res = await apollo.executeOperation({ query, variables }, { contextValue });
  assert.equal(res.body.kind, 'single');
  return res.body.singleResult;
};

/** Captures everything written through console.* while fn runs. */
const captureConsole = async (fn) => {
  const methods = ['log', 'info', 'warn', 'error', 'debug'];
  const original = Object.fromEntries(methods.map((m) => [m, console[m]]));
  let output = '';
  for (const m of methods) {
    console[m] = (...args) => {
      output += args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a, null, 0) ?? String(a))).join(' ') + '\n';
    };
  }
  try {
    await fn();
  } finally {
    Object.assign(console, original);
  }
  return output;
};

const decode = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());

const ADD_USER = `mutation ($username: String!, $email: String!, $password: String!) {
  addUser(username: $username, email: $email, password: $password) { token user { _id username email } } }`;
const LOGIN = `mutation ($email: String!, $password: String!) {
  login(email: $email, password: $password) { token user { _id username email } } }`;
const GET_ME = `query { getMe { username email bookCount savedBooks { bookId title } } }`;
const SAVE_BOOK = `mutation ($bookData: BookInput!) { saveBook(bookData: $bookData) { bookCount savedBooks { bookId } } }`;
const DELETE_BOOK = `mutation ($bookId: ID!) { deleteBook(bookId: $bookId) { bookCount } }`;

const book = {
  bookId: 'abc123',
  authors: ['J. R. R. Tolkien'],
  description: 'Nine walkers.',
  title: 'The Fellowship of the Ring',
  image: '',
};

const signUp = async (username = 'frodo', password = 'ringbearer-pass') => {
  const res = await run(ADD_USER, { username, email: `${username}@example.com`, password });
  assert.equal(res.errors, undefined, JSON.stringify(res.errors));
  return res.data.addUser;
};

test('happy path: sign up, log in, save, read and delete books', async () => {
  await signUp();
  const login = await run(LOGIN, { email: 'frodo@example.com', password: 'ringbearer-pass' });
  assert.equal(login.errors, undefined, JSON.stringify(login.errors));
  const token = login.data.login.token;

  const saved = await run(SAVE_BOOK, { bookData: book }, token);
  assert.equal(saved.errors, undefined, JSON.stringify(saved.errors));
  assert.equal(saved.data.saveBook.bookCount, 1);

  const me = await run(GET_ME, {}, token);
  assert.equal(me.data.getMe.username, 'frodo');
  assert.equal(me.data.getMe.savedBooks[0].title, book.title);

  const deleted = await run(DELETE_BOOK, { bookId: book.bookId }, token);
  assert.equal(deleted.data.deleteBook.bookCount, 0);
});

test('saving requires a valid login', async () => {
  const anonymous = await run(SAVE_BOOK, { bookData: book });
  assert.match(anonymous.errors[0].message, /logged in/);
  const forged = await run(SAVE_BOOK, { bookData: book }, 'not.a.jwt');
  assert.match(forged.errors[0].message, /logged in/);
});

test('the login token carries the email, never the password hash', async () => {
  await signUp();
  const res = await run(LOGIN, { email: 'frodo@example.com', password: 'ringbearer-pass' });
  const claims = decode(res.data.login.token);
  assert.equal(claims.email, 'frodo@example.com');
  assert.doesNotMatch(JSON.stringify(claims), /\$2[aby]\$/);
});

test('login gives the same error for an unknown email and a wrong password', async () => {
  await signUp();
  const unknown = await run(LOGIN, { email: 'nobody@example.com', password: 'whatever' });
  const wrong = await run(LOGIN, { email: 'frodo@example.com', password: 'wrong-password' });
  assert.ok(unknown.errors && wrong.errors);
  assert.equal(unknown.errors[0].message, wrong.errors[0].message);
});

test('a duplicate signup gets a friendly error without database internals', async () => {
  await signUp();
  const res = await run(ADD_USER, { username: 'frodo', email: 'frodo@example.com', password: 'another-pass' });
  assert.ok(res.errors, 'expected an error');
  assert.doesNotMatch(res.errors[0].message, /E11000|collection|index|dup key/);
  assert.match(res.errors[0].message, /already/i);
});

test('saving the same book twice keeps one copy', async () => {
  const { token } = await signUp();
  await run(SAVE_BOOK, { bookData: book }, token);
  const second = await run(SAVE_BOOK, { bookData: book }, token);
  assert.equal(second.errors, undefined, JSON.stringify(second.errors));
  assert.equal(second.data.saveBook.bookCount, 1);
  assert.equal((await User.findOne({ username: 'frodo' })).savedBooks.length, 1);
});

test('passwords and tokens never reach the server logs', async () => {
  const output = await captureConsole(async () => {
    const { token } = await signUp('sam', 'potatoes-secret');
    await run(LOGIN, { email: 'sam@example.com', password: 'potatoes-secret' });
    await run(LOGIN, { email: 'sam@example.com', password: 'wrong-secret' });
    await run(GET_ME, {}, token);
    await run(SAVE_BOOK, { bookData: book }, token);
  });
  assert.doesNotMatch(output, /potatoes-secret|wrong-secret/, 'plaintext password logged');
  assert.doesNotMatch(output, /eyJ[A-Za-z0-9_-]{10,}/, 'JWT logged');
  assert.doesNotMatch(output, /\$2[aby]\$/, 'password hash logged');
});

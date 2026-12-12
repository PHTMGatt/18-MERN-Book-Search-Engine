import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

// Keep this suite offline, including module initialization.
dotenv.config = () => ({});
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET_KEY = randomBytes(32).toString('hex');
delete process.env.APOLLO_KEY;
delete process.env.RENDER;
mongoose.set('bufferCommands', false);

export const { createApp } = await import('../dist/app.js');
export const { default: User } = await import('../dist/models/User.js');
export const { signToken, authenticateToken } = await import('../dist/services/auth.js');
export const { createUser, login, saveBook } = await import('../dist/controllers/user-controller.js');
export const user = { _id: new mongoose.Types.ObjectId(), username: 'reader', email: 'reader@example.org' };
export const password = () => randomBytes(12).toString('hex');
export const signup = 'mutation($u:String!, $e:String!, $p:String!){addUser(username:$u,email:$e,password:$p){token}}';
export const signin = 'mutation($e:String!, $p:String!){login(email:$e,password:$p){token}}';
export const save = 'mutation($b:BookInput!){saveBook(bookData:$b){bookCount}}';
export const book = { bookId: 'one', title: 'A book', authors: ['An author'], description: 'A story.' };

export async function setup(t, options) {
  for (const name of ['log', 'warn', 'error', 'debug', 'info']) t.mock.method(console, name, () => {});
  const { app, server } = await createApp(options);
  t.after(() => server.stop());
  return app;
}

// Dispatch through Express with Node HTTP objects and an unconnected socket.
export function request(app, query, variables = {}, options = {}) {
  const socket = new Socket();
  Object.defineProperty(socket, 'remoteAddress', { value: options.ip || '192.0.2.1' });
  const req = new IncomingMessage(socket);
  req.httpVersionMajor = 1;
  req.method = 'POST';
  req.url = '/graphql';
  const body = JSON.stringify({ query, variables });
  req.headers = { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), ...options.headers };
  if (options.auth) req.headers.authorization = 'Bearer ' + signToken(user.username, user.email, user._id);
  req.push(Buffer.from(body));
  req.push(null);
  const res = new ServerResponse(req);
  return new Promise((resolve, reject) => {
    res.end = chunk => {
      try {
        resolve({ status: res.statusCode, headers: res.getHeaders(), body: JSON.parse(String(chunk)) });
      } catch {
        reject(new Error('Expected a JSON response'));
      } finally {
        socket.destroy();
      }
      return res;
    };
    app(req, res, reject);
  });
}

export function refused(result) {
  assert.equal(result.body.errors?.[0].extensions.code, 'BAD_USER_INPUT');
}

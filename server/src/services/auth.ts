import type { Request } from 'express';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import type { UserDocument } from '../models/User.js';

dotenv.config({ quiet: true });

export function checkSigningSecret() {
  const secret = process.env.JWT_SECRET_KEY ?? '';
  if (process.env.NODE_ENV === 'production' && [...secret.trim()].length < 32) {
    throw new Error('Set JWT_SECRET_KEY to at least 32 characters before starting the server.');
  }
}

// Use the same bcrypt cost as the User model for an unknown account.
const dummyHash = bcrypt.hashSync(randomBytes(32), 10);

export async function passwordMatches(user: UserDocument | null, password: string) {
  if (user) return user.isCorrectPassword(password);
  await bcrypt.compare(password, dummyHash);
  return false;
}

export const authenticateToken = ({ req }: { req: Request }) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (token) {
    try {
      req.user = jwt.verify(token, process.env.JWT_SECRET_KEY || '', { algorithms: ['HS256'] }) as Express.Request['user'];
    } catch {
      // An invalid token leaves the visitor signed out.
    }
  }
  return req;
};

export const signToken = (username: string, email: string, _id: unknown) =>
  jwt.sign({ username, email, _id }, process.env.JWT_SECRET_KEY || '', { algorithm: 'HS256', expiresIn: '1h' });

import type { Request } from 'express';
import jwt from 'jsonwebtoken';

import dotenv from 'dotenv';
dotenv.config({ quiet: true });

interface JwtPayload {
  _id: unknown;
  username: string;
  email: string,
}

// Todo: implement 'authenticateToken' middleware to log headers, extract 'authorization' header, verify JWT, and attach user payload to req
// Note logs incoming 'headers' and 'authHeader', splits out token, uses 'JWT_SECRET_KEY' to verify, handles errors, and sets req.user as JwtPayload

// Idea Research: export const authenticateToken = (req: Request) =>

export const authenticateToken = ({ req }:{req: Request}) => {
//  console.log('headers: ', req.headers);
  const authHeader = req.headers.authorization;
//  console.log('authHeader: ', authHeader);

  // Anonymous requests are normal (searching, logging in), so no log here.
  if(!authHeader) {
    return req;
  }

  const token = authHeader.split(' ')[1];
  const secretKey = process.env.JWT_SECRET_KEY || '';

  try {
    // Don't log the decoded payload or the raw error: they carry user details and token text.
    const user = jwt.verify(token, secretKey) as JwtPayload;
    req.user = user;
  } catch {
    // Missing, expired or forged token: treat the request as logged out.
    return req;
  }

  return req;
};

export const signToken = (username: string, email: string, _id: unknown) => {
  const payload = { username, email, _id };
  const secretKey = process.env.JWT_SECRET_KEY || '';

  return jwt.sign(payload, secretKey, { expiresIn: '1h' });
};

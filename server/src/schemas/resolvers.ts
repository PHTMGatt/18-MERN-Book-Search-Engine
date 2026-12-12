import { GraphQLError } from 'graphql';
import mongoose from 'mongoose';
import User, { type UserDocument } from '../models/User.js';
import { signToken, passwordMatches } from '../services/auth.js';
import type { createLimits } from '../services/limits.js';
import { BookInputError, saveUserBook, type BookInput } from '../services/savedBooks.js';

interface Context {
  user?: Express.Request['user'];
  ip: string;
  limits: ReturnType<typeof createLimits>;
  me?: Promise<UserDocument | null>;
}

export class VisitorError extends GraphQLError {
  constructor(message: string, code: string) {
    super(message, { extensions: { code } });
  }
}

function currentUserId(context: Context) {
  if (!context.user) throw new VisitorError('You need to be logged in!', 'UNAUTHENTICATED');
  return String(context.user._id);
}

const resolvers = {
  Query: {
    // The context lasts for one request, so every getMe in it shares one lookup.
    getMe: (_parent: unknown, _args: unknown, context: Context) =>
      context.user ? context.me ??= User.findById(context.user._id).select('-__v -password').exec() : null,
  },
  Mutation: {
    addUser: async (_parent: unknown, args: { username: string; email: string; password: string }, context: Context) => {
      const { username, email, password } = args;
      const release = context.limits.reserveSignup(context.ip);
      if (!release) throw new VisitorError('Too many signups. Try again later.', 'RATE_LIMITED');
      try {
        const user = await User.create({ username, email, password });
        return { token: signToken(user.username, user.email, user._id), user };
      } catch (error) {
        if (error instanceof mongoose.Error.ValidationError) {
          release(); // Validation runs before the password is hashed.
          const message = error.errors.password ? 'Use at least 8 characters and at most 72 bytes.'
            : error.errors.email ? 'Enter a valid email address.' : 'Use a username of 1 to 64 characters.';
          throw new VisitorError(message, 'BAD_USER_INPUT');
        }
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
          throw new VisitorError('That username or email is already in use.', 'BAD_USER_INPUT');
        }
        throw error;
      }
    },

    login: async (_parent: unknown, { email, password }: { email: string; password: string }, context: Context) => {
      const release = context.limits.reserveLogin(context.ip, email);
      if (!release) throw new VisitorError('Too many login attempts. Try again later.', 'RATE_LIMITED');
      let failed = false;
      try {
        const user = await User.findOne({ email });
        const matches = await passwordMatches(user, password);
        if (!matches || !user) {
          failed = true;
          throw new VisitorError('Incorrect email or password', 'UNAUTHENTICATED');
        }
        return { token: signToken(user.username, user.email, user._id), user };
      } finally {
        if (!failed) release();
      }
    },

    saveBook: async (_parent: unknown, { bookData }: { bookData: BookInput }, context: Context) => {
      const _id = currentUserId(context);
      try {
        return await saveUserBook(_id, bookData);
      } catch (error) {
        if (error instanceof BookInputError) throw new VisitorError(error.message, 'BAD_USER_INPUT');
        throw error;
      }
    },

    deleteBook: (_parent: unknown, { bookId }: { bookId: string }, context: Context) =>
      User.findOneAndUpdate({ _id: currentUserId(context) }, { $pull: { savedBooks: { bookId } } }, { returnDocument: 'after' }).exec(),
  },
};

export default resolvers;

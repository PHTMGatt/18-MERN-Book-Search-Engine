import express from 'express';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express5';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { typeDefs, resolvers } from './schemas/index.js';
import { unwrapResolverError } from '@apollo/server/errors';
import { authenticateToken, checkSigningSecret } from './services/auth.js';
import { createLimits, visitorAddress } from './services/limits.js';
import { securityHeaders } from './services/headers.js';
import { oneMutation } from './schemas/oneMutation.js';
import { repeatedFields } from './schemas/repeatedFields.js';
import { VisitorError } from './schemas/resolvers.js';

// The client's largest operation, addUser, is 47 tokens once Apollo adds __typename.
const maxQueryTokens = 100;

export async function createApp({ maxKeys }: { maxKeys?: number } = {}) {
  checkSigningSecret();
  const production = process.env.NODE_ENV === 'production';
  const limits = createLimits(maxKeys);
  const server = new ApolloServer({
    typeDefs, resolvers,
    parseOptions: { maxTokens: maxQueryTokens },
    validationRules: [oneMutation, repeatedFields],
    introspection: !production,
    allowBatchedHttpRequests: false,
    includeStacktraceInErrorResponses: false,
    formatError(formatted, error) {
      if (unwrapResolverError(error) instanceof VisitorError) return formatted;
      if (formatted.path || formatted.extensions?.code === 'INTERNAL_SERVER_ERROR') {
        return { message: 'Something went wrong.', extensions: { code: 'INTERNAL_SERVER_ERROR' } };
      }
      return formatted;
    },
  });
  await server.start();
  const app = express();
  if (production) app.set('trust proxy', 1);
  app.use(securityHeaders(production));
  app.use('/graphql', (req, res, next) => {
    if (limits.allowRequest(visitorAddress(req))) return next();
    res.status(429).json({ errors: [{ message: 'Too many requests. Try again later.' }] });
  });
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use('/graphql', expressMiddleware(server, {
    context: async ({ req }) => ({ user: authenticateToken({ req }).user, ip: visitorAddress(req), limits }),
  }));
  if (production) {
    const assets = fileURLToPath(new URL('../../client/dist/', import.meta.url));
    app.use(express.static(assets));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(assets, 'index.html')));
  }
  return { app, server };
}

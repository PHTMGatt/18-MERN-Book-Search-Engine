import { ApolloLink, CombinedGraphQLErrors } from '@apollo/client';
import { tap } from 'rxjs';
import Auth from './auth';

const refused = (errors: readonly { extensions?: Record<string, unknown> }[] = []) =>
  errors.some((error) => error.extensions?.code === 'UNAUTHENTICATED');

// A changed signing key makes the server treat an unexpired token as signed out:
// getMe comes back empty and saves are refused. A refused login is only a wrong password.
export const sessionLink = new ApolloLink((operation, forward) => {
  const token = Auth.getToken();
  return forward(operation).pipe(
    tap(({ data, errors }) => {
      const noReader = !errors && data?.getMe === null;
      // An answer about an older session says nothing about a login made since, in any tab.
      if (Auth.getToken() !== token) return;
      if (noReader || (operation.operationName !== 'login' && refused(errors))) Auth.endSession();
    })
  );
});

export const saveErrorMessage = (error: unknown) => {
  const errors = CombinedGraphQLErrors.is(error) ? error.errors : [];
  if (refused(errors)) return 'Your session has ended. Log in again to save that book.';
  if (errors.some((item) => item.extensions?.code === 'SHELF_FULL')) {
    return 'Your shelf is full. Remove a book from My Books to make room for this one.';
  }
  return 'That book could not be saved. Please try again.';
};

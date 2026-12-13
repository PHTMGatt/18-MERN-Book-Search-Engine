import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { GraphQLError } from 'graphql';
import LoginForm from '../src/components/LoginForm';
import SignupForm from '../src/components/SignupForm';
import { ADD_USER, LOGIN_USER } from '../src/utils/mutations';
import Auth from '../src/utils/auth';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const credentials = { email: 'frodo@example.com', password: 'ringbearer' };

const loginSuccess = {
  request: { query: LOGIN_USER, variables: credentials },
  result: {
    data: {
      login: {
        __typename: 'Auth',
        token: 'header.payload.signature',
        user: { __typename: 'User', _id: 'u1', username: 'frodo', email: credentials.email },
      },
    },
  },
};

const loginFailure = {
  request: { query: LOGIN_USER, variables: credentials },
  result: { errors: [new GraphQLError('Incorrect email or password')] },
};

const fillAndSubmitLogin = (container: HTMLElement) => {
  const email = container.querySelector<HTMLInputElement>('input[name=email]')!;
  const password = container.querySelector<HTMLInputElement>('input[name=password]')!;
  fireEvent.change(email, { target: { name: 'email', value: credentials.email } });
  fireEvent.change(password, { target: { name: 'password', value: credentials.password } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
};

describe('LoginForm', () => {
  it('stores the token string the server returns', async () => {
    const login = vi.spyOn(Auth, 'login').mockImplementation(() => {});
    const { container } = render(
      <MockedProvider mocks={[loginSuccess]}>
        <LoginForm handleModalClose={() => {}} />
      </MockedProvider>
    );
    fillAndSubmitLogin(container);
    await waitFor(() => expect(login).toHaveBeenCalledWith('header.payload.signature'));
  });

  it('keeps the form on screen after a failed login so the user can retry', async () => {
    const login = vi.spyOn(Auth, 'login').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(
      <MockedProvider mocks={[loginFailure]}>
        <LoginForm handleModalClose={() => {}} />
      </MockedProvider>
    );
    fillAndSubmitLogin(container);
    await screen.findByText(/Something went wrong with your login credentials/);
    expect(container.querySelector('input[name=email]')).not.toBeNull();
    expect(container.querySelector('input[name=password]')).not.toBeNull();
    expect(login).not.toHaveBeenCalled();
  });
});

describe('form labels', () => {
  it('every login and signup field is reachable by its label, with unique ids', () => {
    // Both forms are mounted at once inside the auth modal's tabs.
    render(
      <MockedProvider mocks={[]}>
        <div>
          <LoginForm handleModalClose={() => {}} />
          <SignupForm handleModalClose={() => {}} />
        </div>
      </MockedProvider>
    );
    const emails = screen.getAllByLabelText('Email');
    const passwords = screen.getAllByLabelText('Password');
    expect(emails).toHaveLength(2);
    expect(passwords).toHaveLength(2);
    expect(emails[0]).not.toBe(emails[1]);
    expect(passwords[0]).not.toBe(passwords[1]);
    expect(screen.getByLabelText('Username').getAttribute('name')).toBe('username');
    expect(passwords.map((input) => input.getAttribute('autocomplete'))).toEqual([
      'current-password',
      'new-password',
    ]);
  });
});

describe('SignupForm', () => {
  it('locks Submit while the signup is in flight, so a double click sends one request', async () => {
    const login = vi.spyOn(Auth, 'login').mockImplementation(() => {});
    const newUser = { username: 'samwise', email: 'sam@example.com', password: 'potatoes' };
    const signupSuccess = {
      request: { query: ADD_USER, variables: newUser },
      delay: 50,
      result: {
        data: {
          addUser: {
            __typename: 'Auth',
            token: 'new.user.token',
            user: { __typename: 'User', _id: 'u2', username: newUser.username, email: newUser.email },
          },
        },
      },
    };
    const { container } = render(
      <MockedProvider mocks={[signupSuccess]}>
        <SignupForm handleModalClose={() => {}} />
      </MockedProvider>
    );
    for (const [name, value] of Object.entries(newUser)) {
      fireEvent.change(container.querySelector<HTMLInputElement>(`input[name=${name}]`)!, {
        target: { name, value },
      });
    }
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Submit' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    fireEvent.click(submit);
    // Locked before the server answers, not just after the form clears.
    expect(submit.disabled).toBe(true);
    expect(login).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(login).toHaveBeenCalledWith('new.user.token'));
    expect(login).toHaveBeenCalledTimes(1);
    // A second request would fail and show the error banner after a good signup.
    expect(screen.queryByText(/Something went wrong with your signup/)).toBeNull();
  });
});

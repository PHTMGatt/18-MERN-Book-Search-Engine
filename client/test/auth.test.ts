import { afterEach, describe, expect, it, vi } from 'vitest';
import Auth from '../src/utils/auth';
import { fakeToken } from './helpers';

// jsdom can't navigate; keep the reload from running so only storage is checked.
const stubNavigation = () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { ...window.location, assign });
  return assign;
};

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('AuthService', () => {
  it('treats a token it cannot decode as expired', () => {
    expect(Auth.isTokenExpired('undefined')).toBe(true);
    expect(Auth.isTokenExpired('not-a-jwt')).toBe(true);
  });

  it('is not logged in when storage holds the string "undefined"', () => {
    localStorage.setItem('id_token', 'undefined');
    expect(Auth.loggedIn()).toBe(false);
  });

  it('is logged in with a valid, unexpired token', () => {
    localStorage.setItem('id_token', fakeToken());
    expect(Auth.loggedIn()).toBe(true);
  });

  it('is logged out once the token has expired', () => {
    localStorage.setItem('id_token', fakeToken({ exp: Math.floor(Date.now() / 1000) - 60 }));
    expect(Auth.loggedIn()).toBe(false);
  });

  it('logout clears the token and the saved-book cache', () => {
    stubNavigation();
    localStorage.setItem('id_token', fakeToken());
    localStorage.setItem('saved_books', JSON.stringify(['book-one']));
    Auth.logout();
    expect(localStorage.getItem('id_token')).toBeNull();
    expect(localStorage.getItem('saved_books')).toBeNull();
  });

  it("login drops the previous user's saved-book cache", () => {
    stubNavigation();
    localStorage.setItem('saved_books', JSON.stringify(['someone-elses-book']));
    const token = fakeToken();
    Auth.login(token);
    expect(localStorage.getItem('id_token')).toBe(token);
    expect(localStorage.getItem('saved_books')).toBeNull();
  });
});

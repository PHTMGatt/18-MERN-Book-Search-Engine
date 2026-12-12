// use this to decode a token and get the user's information out of it
import { jwtDecode } from 'jwt-decode';
import { saveBookIds } from './localStorage';

interface UserToken {
  name: string;
  exp: number;
}

// not a method: the navbar passes logout as a plain function, without its `this`
const forgetReader = () => {
  localStorage.removeItem('id_token');
  saveBookIds([]);
};

// create a new class to instantiate for a user
class AuthService {
  // get user data
  getProfile() {
    return jwtDecode(this.getToken() || '');
  }

  // check if user's logged in
  loggedIn() {
    // Checks if there is a saved token and it's still valid
    const token = this.getToken();
    return !!token && !this.isTokenExpired(token); // handwaiving here
  }

  // check if token is expired
  isTokenExpired(token: string) {
    try {
      const decoded = jwtDecode<UserToken>(token);
      if (decoded.exp < Date.now() / 1000) {
        return true;
      } 
      
      return false;
    } catch (err) {
      return false;
    }
  }

  getToken() {
    // Retrieves the user token from localStorage
    return localStorage.getItem('id_token');
  }

  login(idToken: string, savedBookIds: string[] = []) {
    // Saves user token to localStorage
    localStorage.setItem('id_token', idToken);
    // the saved list belongs to whoever is logged in, so it never carries over from the last reader
    saveBookIds(savedBookIds);
    window.location.assign('/');
  }

  logout() {
    // Clear user token and profile data from localStorage
    forgetReader();
    // this will reload the page and reset the state of the application
    window.location.assign('/');
  }

  // the server refused this session: forget it and let the navbar ask for a new login
  endSession() {
    forgetReader();
    window.dispatchEvent(new Event('session-ended'));
  }
}

export default new AuthService();

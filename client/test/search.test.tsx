import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { MemoryRouter } from 'react-router-dom';
import { GET_ME } from '../src/utils/queries';
import { fakeToken } from './helpers';

vi.mock('../src/utils/API', () => ({
  searchBookSuggestions: vi.fn(async () => [
    { title: 'The Hobbit', author: 'J. R. R. Tolkien', query: 'The Hobbit J. R. R. Tolkien' },
    { title: 'The Silmarillion', author: 'J. R. R. Tolkien', query: 'The Silmarillion J. R. R. Tolkien' },
  ]),
  searchBooks: vi.fn(async () => [
    { bookId: 'book-one', title: 'The Fellowship', authors: ['J. R. R. Tolkien'], description: 'Nine walkers.', image: '' },
    { bookId: 'book-two', title: 'The Two Towers', authors: ['J. R. R. Tolkien'], description: 'Rohan.', image: '' },
  ]),
}));

const { default: SearchBooks } = await import('../src/pages/SearchBooks');
const { default: AppNavbar } = await import('../src/components/Navbar');

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const renderSearch = (mocks: object[] = []) =>
  render(
    <MockedProvider mocks={mocks as never}>
      <SearchBooks />
    </MockedProvider>
  );

describe('search suggestions', () => {
  it('are exposed as a combobox with options and an active descendant', async () => {
    renderSearch();
    const input = screen.getByRole('combobox', { name: 'Search books' });
    expect(input.getAttribute('aria-expanded')).toBe('false');

    fireEvent.change(input, { target: { value: 'hob' } });
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await waitFor(() => expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id));
    expect(screen.getAllByRole('option')[0].getAttribute('aria-selected')).toBe('true');
  });

  it('typing resets the highlight, and a short query or a search clears the list', async () => {
    renderSearch();
    const input = screen.getByRole('combobox', { name: 'Search books' });
    fireEvent.change(input, { target: { value: 'hob' } });
    await screen.findAllByRole('option');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await waitFor(() => expect(input.getAttribute('aria-activedescendant')).toBeTruthy());

    fireEvent.change(input, { target: { value: 'hobb' } });
    expect(input.getAttribute('aria-activedescendant')).toBeFalsy();

    fireEvent.change(input, { target: { value: 'h' } });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input.getAttribute('aria-expanded')).toBe('false');

    fireEvent.change(input, { target: { value: 'hob' } });
    await screen.findAllByRole('option');
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await screen.findByText('The Fellowship');
    // The list stays closed after the search finishes.
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('announces status messages to screen readers', async () => {
    const { container } = renderSearch();
    fireEvent.submit(container.querySelector('form')!);
    expect((await screen.findByRole('status')).textContent).toMatch(/Enter a title/);
  });
});

describe('saved state', () => {
  it("marks books the logged-in user saved on the server, even with an empty local cache", async () => {
    localStorage.setItem('id_token', fakeToken());
    const getMe = {
      request: { query: GET_ME },
      result: {
        data: {
          getMe: {
            __typename: 'User',
            _id: 'u1',
            username: 'frodo',
            email: 'frodo@example.com',
            bookCount: 1,
            savedBooks: [
              {
                __typename: 'Book',
                bookId: 'book-two',
                authors: ['J. R. R. Tolkien'],
                description: 'Rohan.',
                image: '',
                link: null,
                title: 'The Two Towers',
              },
            ],
          },
        },
      },
    };
    const { container } = renderSearch([getMe]);
    fireEvent.change(screen.getByLabelText('Search books'), { target: { value: 'tolkien' } });
    fireEvent.submit(container.querySelector('form')!);
    await screen.findByText('The Fellowship');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy());
    expect(screen.getAllByRole('button', { name: 'Save to My Books' })).toHaveLength(1);
  });
});

describe('mobile navbar', () => {
  it('closes the collapsed menu after a link is picked', async () => {
    render(
      <MemoryRouter>
        <AppNavbar />
      </MemoryRouter>
    );
    const toggle = screen.getByRole('button', { name: /toggle navigation/i });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('link', { name: 'Search Books' }));
    await waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('false'));
  });
});

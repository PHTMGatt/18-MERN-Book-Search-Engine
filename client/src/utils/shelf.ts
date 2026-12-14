import type { Book } from '../models/Book.js';

/** Bryen's own copies, in order. They greet a visitor before the first search. */
export const shelfBooks: Book[] = [
  {
    bookId: 'openlibrary:/books/OL25652067M',
    title: 'The Hobbit: Illustrated by Jemima Catlin',
    authors: ['J.R.R. Tolkien'],
    description:
      'Bilbo Baggins leaves his comfortable hobbit-hole to help thirteen dwarves win back their mountain home from a dragon.',
    image: 'https://covers.openlibrary.org/b/id/7322677-L.jpg',
  },
  {
    bookId: 'openlibrary:/books/OL50964314M',
    title: 'The Silmarillion: Collector’s Edition',
    authors: ['J.R.R. Tolkien', 'Christopher Tolkien'],
    description:
      'The oldest tales of Middle-earth: how it was made, the light of the Two Trees, and the wars over the three great jewels.',
    // The book services have no cover for this edition.
    image: '/shelf/silmarillion.webp',
  },
];

const wordsOf = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) ?? [];
// These fit almost any book, so they never bring a shelf book up by themselves.
const common = new Set(['the', 'a', 'an', 'of', 'by', 'and', 'book', 'books', 'edition', 'illustrated', 'j', 'r']);

/** Puts a shelf book first when the search is about it. Everything else keeps its order. */
export const shelfFirst = (query: string, found: Book[]): Book[] => {
  const asked = wordsOf(query).filter((word) => !common.has(word));
  if (asked.length === 0) return found;

  const matches = shelfBooks.filter((book) => {
    const own = new Set(wordsOf(`${book.title} ${book.authors.join(' ')}`));
    return asked.every((word) => own.has(word));
  });
  const ids = new Set(matches.map((book) => book.bookId));
  return [...matches, ...found.filter((book) => !ids.has(book.bookId))];
};

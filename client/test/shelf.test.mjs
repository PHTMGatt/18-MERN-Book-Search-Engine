import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
// Plain TypeScript with no packages, so Node reads it directly.
const { shelfBooks, shelfFirst } = await import('../src/utils/shelf.ts');

const other = (title) => ({ bookId: title, title, authors: ['Someone'], description: 'x', image: '' });
const schema = readFileSync(new URL('../../server/src/schemas/typeDefs.ts', import.meta.url), 'utf8');
const accepted = [...schema.match(/input BookInput \{([^}]*)\}/)[1].matchAll(/(\w+):/g)].map((field) => field[1]).sort();
const titles = (books) => books.map((book) => book.title.split(':')[0]);

test('The Hobbit is first on the shelf, then The Silmarillion', () => {
  assert.deepEqual(titles(shelfBooks), ['The Hobbit', 'The Silmarillion']);
});

test('searching for a shelf book puts that copy first', () => {
  for (const query of ['hobbit', 'The Hobbit', 'the hobbit jemima catlin', 'The Hobbit J.R.R. Tolkien']) {
    assert.deepEqual(titles(shelfFirst(query, [other('A'), other('B')])), ['The Hobbit', 'A', 'B'], query);
  }
  assert.deepEqual(titles(shelfFirst('silmarillion', [other('A')])), ['The Silmarillion', 'A']);
  assert.deepEqual(titles(shelfFirst('Tolkien', [other('A')])), ['The Hobbit', 'The Silmarillion', 'A']);
});

test('every other search is left alone', () => {
  for (const query of ['dune', 'the', 'J.R. Ward', 'illustrated books', 'hobbit cookbook', 'Christopher Nolan', '!!!']) {
    assert.deepEqual(titles(shelfFirst(query, [other('A')])), ['A'], query);
  }
});

test('a shelf book already in the results is not shown twice', () => {
  const found = [other('A'), { ...shelfBooks[0] }];
  assert.deepEqual(titles(shelfFirst('hobbit', found)), ['The Hobbit', 'A']);
});

test('each shelf book can be saved and has a cover the site may show', () => {
  for (const book of shelfBooks) {
    // The server refuses a save with any field it doesn't list.
    assert.deepEqual(Object.keys(book).sort(), accepted, book.title);
    for (const field of accepted) assert.ok(book[field].length, `${book.title}: ${field}`);
    if (book.image.startsWith('/')) assert.ok(existsSync(`${root}/public${book.image}`), book.image);
    else assert.equal(new URL(book.image).hostname, 'covers.openlibrary.org');
  }
});

import mongoose from 'mongoose';
import User from '../models/User.js';
import type { BookDocument } from '../models/Book.js';

export type BookInput = Pick<BookDocument, 'bookId' | 'description' | 'title' | 'authors'> &
  Partial<Pick<BookDocument, 'image' | 'link'>>;
export class BookInputError extends Error {
  constructor(message: string, readonly code = 'BAD_USER_INPUT') {
    super(message);
  }
}
const maxSavedBooks = 100;

export async function saveUserBook(_id: string, book: BookInput) {
  try {
    const updated = await User.findOneAndUpdate(
      { _id, 'savedBooks.bookId': { $ne: book.bookId }, [`savedBooks.${maxSavedBooks - 1}`]: { $exists: false } },
      { $push: { savedBooks: book } },
      { returnDocument: 'after', runValidators: true }
    );
    if (updated) return updated;
    const current = await User.findById(_id);
    if (!current || current.savedBooks.some(saved => saved.bookId === book.bookId)) return current;
    throw new BookInputError(`You can save up to ${maxSavedBooks} books.`, 'SHELF_FULL');
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      throw new BookInputError('This book has missing or oversized fields.');
    }
    throw error;
  }
}

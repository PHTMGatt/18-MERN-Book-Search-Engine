import { Schema, type Document } from 'mongoose';

export interface BookDocument extends Document {
  bookId: string;
  title: string;
  authors: string[];
  description: string;
  image: string;
  link: string;
}

// This is a subdocument schema, it won't become its own model but we'll use it as the schema for the User's `savedBooks` array in User.js
const bookSchema = new Schema<BookDocument>({
  authors: {
    type: [{ type: String, maxlength: 128 }],
    validate: (authors: string[]) => authors.length <= 32,
  },
  description: {
    type: String,
    maxlength: 8192,
    required: true,
  },
  // saved book id from GoogleBooks
  bookId: {
    type: String,
    maxlength: 256,
    required: true,
  },
  image: {
    type: String,
    maxlength: 2048,
  },
  link: {
    type: String,
    maxlength: 2048,
  },
  title: {
    type: String,
    maxlength: 512,
    required: true,
  },
});

export default bookSchema;

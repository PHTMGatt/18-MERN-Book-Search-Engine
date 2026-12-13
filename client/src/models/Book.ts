export interface Book {
  authors: string[],
  description: string;
  bookId: string;
  image: string;
  // Saved books may carry a link; search results don't.
  link?: string;
  title: string;
}

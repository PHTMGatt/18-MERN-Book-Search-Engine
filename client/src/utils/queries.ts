import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import type { Book } from '../models/Book';

export type Me = {
  _id: string;
  username: string | null;
  email: string | null;
  bookCount: number;
  savedBooks: Book[];
};


// Note removed user{} within the getMe query. This fixed the savedBooks page

export const GET_ME: TypedDocumentNode<{ getMe: Me | null }> = gql`
    query getMe{
        getMe {  
            _id
            username
            email
            bookCount
            savedBooks {
                bookId
                authors
                description
                image
                link
                title
            }

        }
    }
`;
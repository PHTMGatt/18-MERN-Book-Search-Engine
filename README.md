# BookFinder: MERN Book Search Engine

> A GraphQL‑powered Google Books search & personal library app built on the MERN stack.  
> Search for books, sign up/log in, save favorites, and manage your reading list—all deployed on Render with MongoDB Atlas.

**Who did what:** this started from edX Boot Camps starter code, a working REST version of the book search. Bryen Gatt converted it to a GraphQL API with Apollo Server and Apollo Client, and deployed it to Render.

[![Live demo](https://img.shields.io/badge/live%20demo-online-2ea44f)](https://one8-mern-book-search-engine.onrender.com)

![BookFinder home page with book search](docs/screenshot.png)

---

## 🔗 Live Demo & Repo +

- **Live Demo:** https://one8-mern-book-search-engine.onrender.com
- **GitHub Repo:** https://github.com/PHTMGatt/18-MERN-Book-Search-Engine 





---

## 🛠 Tech Stack

| Layer      | Technology                        |
| ---------- | --------------------------------- |
| Front‑end  | React, Apollo Client, TypeScript, Vite |
| Back‑end   | Node.js, Express.js, Apollo Server|
| Database   | MongoDB Atlas, Mongoose           |
| Auth       | JWT, Context Middleware           |
| Deployment | Render                            |

---

## ✨ Features

- **Book Search** — query the Google Books API for titles, authors, descriptions, covers & links  
- **User Auth** — signup/login with JWT stored in HTTP headers via Apollo Context  
- **Save & Remove** — persist your favorites in a MongoDB collection  
- **GraphQL API** — built with Apollo Server over Express  
- **Apollo Client** — attaches token via `authLink` middleware  
- **Responsive UI** — modern React interface with modal forms  
- **Deployed** — live on Render backed by MongoDB Atlas  

---

## 🚀 Getting Started

Requires **Node.js 22+** and a MongoDB database (local `mongod` or an Atlas URI). The Google Books search needs no API key.

```bash
git clone https://github.com/PHTMGatt/18-MERN-Book-Search-Engine.git
cd 18-MERN-Book-Search-Engine
npm install        # its install script also installs server/ and client/
```

### Environment variables

| Variable | Used for | Default |
| --- | --- | --- |
| `JWT_SECRET_KEY` | Signing login tokens (required for signup/login) | none |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/googlebooks` |
| `PORT` | Server port | `3001` |
| `NODE_ENV` | Set to `production` to serve `client/dist` from Express | unset |

Put `JWT_SECRET_KEY` in `server/.env`. A `MONGODB_URI` in that file is used too, so keep a live database address out of it: a local run would change real data. Without one, the server uses the local default. On Render, both are set in the service's environment.

### Run

**Development** (server on 3001, Vite on http://localhost:3000 with `/graphql` proxied):

```bash
npm run dev        # builds once, then runs the server (nodemon) and Vite together
```

**Production-style** (one server):

```bash
npm run build
NODE_ENV=production npm start   # app + GraphQL at http://localhost:3001
```

On Windows PowerShell, use `$env:NODE_ENV="production"; npm start`. Render runs `npm run render-build`, then `npm start`.

**Tests** (no database or browser needed):

```bash
npm --prefix server test
npm --prefix client test
```

CI (`security-low`) runs a secrets scan, `npm audit`, the build and these tests on every pull request.

---

## 🔙 Back‑End Overview

- **server.ts**  
  - Initializes `ApolloServer({ typeDefs, resolvers })`  
  - Applies `express.urlencoded()` & `express.json()`  
  - Serves React build in production  
  - Mounts `/graphql` endpoint with `authenticateToken` context  

- **auth.ts**  
  - Extracts the `Authorization` header  
  - Verifies JWT; attaches decoded `user` payload to GraphQL context  

- **Schemas/**  
  - **typeDefs.ts**: defines `Book`, `User`, `Auth`, `BookInput`, `getMe` query & `addUser`/`login`/`saveBook`/`deleteBook` mutations  
  - **resolvers.ts**: implements user creation/auth, `$addToSet` for saving books, `$pull` for deleting books, and returns updated `User`  

---

## 🖥 Front‑End Overview

- **App.tsx**  
  - Wraps the app in `<ApolloProvider>` with `InMemoryCache` & `authLink`  
  - Sets up React Router for navigation  

- **queries.ts / mutations.ts**  
  - `GET_ME`, `LOGIN_USER`, `ADD_USER`, `SAVE_BOOK`, `REMOVE_BOOK`  

- **SearchBooks.tsx**  
  - Fetches from Google Books on form submit  
  - Uses `useMutation(SAVE_BOOK)` to add books  

- **SavedBooks.tsx**  
  - Uses `useQuery(GET_ME)` to load saved books  
  - Uses `useMutation(REMOVE_BOOK)` to remove books  

- **SignupForm.tsx / LoginForm.tsx**  
  - Modal forms wired to `ADD_USER` & `LOGIN_USER` mutations  

---

## 📄 License

© 2024 edX Boot Camps LLC. Confidential & Proprietary. All Rights Reserved.  

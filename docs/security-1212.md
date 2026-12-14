# Google Books security fixes

**Local worktree only.** All 62 server tests and 14 client tests pass. Both builds pass. Before deploying, check that the production JWT signing secret has at least 32 characters after trimming. A missing or shorter secret will stop the live site from starting.

| Hole | Change | Passing regression tests |
| --- | --- | --- |
| 1. Email validation could freeze the server | [User.ts, line 31](../server/src/models/User.ts#L31) rejects emails over 254 UTF-16 code units before the pattern runs. The anchored pattern gives each domain label an unambiguous separator. | [Signup tests](../server/test/inputs.test.mjs#L29) count pattern calls on an oversized email and reject a second @ sign. |
| 2. Logs exposed credentials and login tokens carried a hash | Removed signup, request and decoded-token logging. Both login handlers sign the email. Serializing a user document also omits the password. [Resolvers, line 27](../server/src/schemas/resolvers.ts#L27) · [Authentication, line 26](../server/src/services/auth.ts#L26) · [Legacy controller, line 22](../server/src/controllers/user-controller.ts#L22) | [Auth tests](../server/test/auth.test.mjs#L8) capture console calls, decode issued tokens and inspect the legacy JSON response. |
| 3. Requests, login attempts and saves were unlimited | [Validation rule, line 3](../server/src/schemas/oneMutation.ts#L3) allows one root field per executed mutation. [Express, line 34](../server/src/app.ts#L34) trusts one proxy hop in production. On Render that hop can be an address many visitors share, so the second review below changed how the limits find the visitor. [Limits, line 30](../server/src/services/limits.ts#L30) allow 120 requests per minute per address. The second review below replaced the first login limit. Concurrent attempts reserve slots. Each per-process map holds at most 10,000 keys. | [Route tests](../server/test/graphql.test.mjs#L8) cover aliases, fragments, forwarded addresses, expiry, capacity and concurrent login attempts. |
| 3. Saved-book storage | [Username, line 24](../server/src/models/User.ts#L24) allows 64 code units. [Book fields, line 14](../server/src/models/Book.ts#L14) allow 256 for ID, 512 for title, 8,192 for description, 2,048 each for image and link, and 32 authors of 128 each. [Save update, line 10](../server/src/services/savedBooks.ts#L10) checks capacity and book ID in the same database write. Repeated saves return the existing book. A new title at 100 books gets an error. | [Field limits and competing saves](../server/test/inputs.test.mjs#L66) and [legacy link boundary](../server/test/inputs.test.mjs#L9). |
| 4. Login disclosed account existence | Unknown email and incorrect password now return the same error. Both perform one cost-10 bcrypt comparison. [Password check, line 20](../server/src/services/auth.ts#L20) | [Login comparison test](../server/test/auth.test.mjs#L45) verifies the work and the response on both paths. |
| 5. Signup accepted weak or truncated passwords | New passwords require 8 Unicode code points and at most 72 UTF-8 bytes. The signup form checks and explains that rule. [Model, line 41](../server/src/models/User.ts#L41) · [Form, line 105](../client/src/components/SignupForm.tsx#L105) | [Signup boundaries](../server/test/inputs.test.mjs#L45) and [existing short-password login](../server/test/auth.test.mjs#L72). |
| 6. Token verification and startup lacked explicit checks | Signing and verification use HS256. Production checks the configured secret before opening the database or listening. [Auth service, line 10](../server/src/services/auth.ts#L10) · [Entry point, line 3](../server/src/server.ts#L3) | [Algorithm and startup tests](../server/test/auth.test.mjs#L80) cover a missing secret, 31 and 32 characters, and a short Unicode secret. |
| 7. Responses lacked security headers | Added nosniff, frame denial, referrer policy, production HSTS and a content policy for local scripts, styles and fonts, Google Books, Open Library and Google Fonts. [Headers, line 3](../server/src/services/headers.ts#L3) | [HTTP response tests](../server/test/graphql.test.mjs#L78) check headers and permitted sources. |
| 8. Database diagnostics reached visitors | Production introspection was already disabled by Apollo's default. The app sets it explicitly. Unexpected resolver errors return a generic message without a stack trace. Duplicate signup retains a specific, safe message. [Apollo configuration, line 20](../server/src/app.ts#L20) | [Introspection, database failure and duplicate signup](../server/test/graphql.test.mjs#L98). |

### Second review

A second reviewer read the branch. These are the changes that followed.

| Gap | Change |
| --- | --- |
| One signed-out query could hold the server for 40 seconds while GraphQL compared repeated fields | [Apollo](../server/src/app.ts) stops parsing at 100 tokens. The client's largest operation is 47. Standard introspection tools need 163, so they no longer work in development either. |
| One request could return the same 100-book shelf many times | [A validation rule](../server/src/schemas/repeatedFields.ts) allows each field twice per operation, through aliases and fragments. Every `getMe` in a request shares one database read. |
| Signups could use up password hashing | [10 signups per address](../server/src/services/limits.ts) per 15 minutes, checked before hashing. Input refused before hashing does not count. |
| A stranger could lock a reader out by failing logins on their email | Failed logins count per email and address (5 per 15 minutes) and per address (15). After 20 failures on one email, each new address gets 2 tries instead of 5. A fixed delay was the other option, but a guesser with many addresses waits them all out at once. |
| Each IPv6 address had its own quota | A /64 network counts as one address. IPv4 stays exact. |
| A shared browser kept the last reader's saved marks | Logging out clears the list. Logging in replaces it with the new reader's own shelf. |
| A refused session looked signed in | The client clears it and opens the login window. |
| A full shelf said "try again" | It now says the shelf is full. |

Still open: signup says when an email is taken and does not check that the mailbox belongs to the person. That needs a product decision.

**Visitor addresses.** Render puts Cloudflare and its own proxy in front of the app. Cloudflare names the visitor in `CF-Connecting-IP` and refuses a public request that brings its own ([Render's guide](https://render.com/articles/host-pocketbase-on-render)). When Render sets `RENDER=true`, every limit uses that header if it holds one valid address. Anywhere else the header is ignored, and the limits use one trusted proxy hop in production or the direct connection otherwise. Another service in the same Render private network skips Cloudflare and can send any address. The live headers were not checked.

### Commands and results

Run from the worktree root. No packages were installed.

| Command | Result |
| --- | --- |
| `npm.cmd --prefix server test` | Builds with `tsc`, then runs `node --test test/*.test.mjs`. Baseline was 30 failures and 6 passing controls. The first review passed all 40. The second passes all 61. |
| `npm.cmd --prefix client test` | Loads the client's session code through Vite and passes all 8. |
| `npm.cmd --prefix client run build` | Vite production build passed. It warned about a 579 kB JavaScript bundle. |
| `node --test --test-name-pattern="keep credentials\|queries with multiple" server/test/*.test.mjs` | Exposed two resolver regressions during implementation. Both passed after the Mongoose queries returned promises via `.exec()`. |
| `node --test --test-name-pattern="legacy save" server/test/inputs.test.mjs` | Link limits passed. Error masking failed before the legacy handler fix and passed in the final suite. |
| `node --test --test-name-pattern="legacy signup" server/test/auth.test.mjs` | Failed before the password was omitted from JSON. Passed in the final suite. |
| `node --test --test-name-pattern="16 Unicode characters" server/test/auth.test.mjs` | Failed before startup counted Unicode code points. Passed in the final suite. |

### Verification limits

Tests dispatched local HTTP objects through Express, Apollo, the resolvers and Mongoose. Collection stubs checked the guarded update. Real MongoDB concurrency, browser rendering, external cover loads, live proxy routing and the live secret were unverified. Rate limits reset on restart and apply separately to each server process. The script policy also blocks Apollo’s external interactive landing-page scripts.

The API test verifies login with an existing short password. The client login form now reads the token from the right place. The work reuses the server fixes from `d26d54b`; the client redesign was left alone.

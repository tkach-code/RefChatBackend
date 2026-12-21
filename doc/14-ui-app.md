# 14. Web app (`ui/`)

[← API gateway](13-api-gateway.md) · [Index](README.md)

RefChat's web app is a React and TypeScript single-page app in [`ui/`](../ui), its own npm project. It runs on its own origin, `http://localhost:3010` (the backend's `CLIENT_URL`), and sends **every** API and Socket.IO request to the Kong gateway (`http://localhost:8000`, [13-api-gateway.md](13-api-gateway.md)), never to the API on port 5000. Its look, screens and rules are in [`ui/design.md`](../ui/design.md); how it is built, and the decisions behind it, are on this page.

## 14.1 Running it

The developer experience matches the backend's: run the app on the host while you work on it, or everything in Docker.

| Command (repository root) | What it does |
|---|---|
| `make setup` | Installs `api/` and `ui/`, Playwright's Chromium, creates `api/.env` and `ui/.env`, starts the services |
| `make dev` + `make ui-dev` | The backend on the host (:5000, behind Kong on :8000), then Vite's dev server on :3010 with hot reload |
| `make up` | Everything in Docker: the services, Kong, the backend as `api` + `worker` containers, and the web app (`ui` container: nginx serving the build on :3010) |
| `make ui-up` / `ui-down` / `ui-logs` | The web app container alone (rebuilds the image) |
| `make ui-build` / `ui-preview` | Type-check and build to `ui/dist`; serve that build on :3010 |
| `make seed` | Development users, to have people to follow and write to |

The `ui` container and `make ui-dev` both take :3010, so run one at a time. Port 3010 is fixed (`strictPort`): the API answers CORS for its `CLIENT_URL` only.

**Settings.** `ui/.env` (copied from `ui/.env.development.example` by `make env`) holds one setting, `VITE_GATEWAY_URL`, default `http://localhost:8000`. Vite reads it when the dev server starts or the app is built, so restart `make ui-dev`, or rebuild the image with `make ui-up`, after changing it. Compose reads it with `--env-file ui/.env`, as the make targets pass it.

## 14.2 Talking to the backend

```mermaid
flowchart LR
  browser["Browser<br/>localhost:3010"] -- "fetch /api/v1/*<br/>(session cookie)" --> kong["Kong<br/>:8000"]
  browser -- "Socket.IO, WebSocket only" --> kong
  browser -- "&lt;img&gt; / &lt;video&gt; /media/t/*" --> kong
  kong --> api["API<br/>:5000"]
  kong --> openinary["Openinary<br/>(media)"]
  nginx["nginx (ui container)<br/>or Vite dev server"] -- "HTML, JS, CSS" --> browser
```

- **One entry point.** [`src/config.ts`](../ui/src/config.ts) builds every address from `VITE_GATEWAY_URL`: the API under `/api/v1`, Socket.IO, and media at `/media/t/<publicId>?v=<version>` (`mediaUrl`).
- **Requests.** [`src/api/client.ts`](../ui/src/api/client.ts) sends JSON with `credentials: 'include'` (the `session` cookie) and throws `ApiError` with the API's `{message, statusCode}`; status 0 means nothing answered, shown as "The server didn’t respond. It may be busy. Try again in a minute." (or as offline when the browser says it is). A rate-limited request shows that way too: when Kong answers a CORS preflight with 429, the browser reports only a network error. Uploads go through `upload()`, an XHR that reports progress. [`src/api/errors.ts`](../ui/src/api/errors.ts) turns errors into the text the user sees. One module per area (`auth`, `posts`, `discussion`, `people`, `chat`, `notifications`, `settings`) wraps the endpoints of [07-api-reference.md](07-api-reference.md).
- **Server state** is TanStack Query: query keys per area (`feed`, `post`, `user`, `chat`, ...), and caches updated in place by local actions and live events rather than refetched where the event carries enough.
- **Session.** [`src/session/`](../ui/src/session) reads `GET /currentuser` once; `RequireAuth` and `GuestOnly` guard the routes ([`src/routes.tsx`](../ui/src/routes.tsx)). Sign out drops every other cached query.
- **Live updates.** [`src/realtime/RealtimeProvider.tsx`](../ui/src/realtime/RealtimeProvider.tsx) opens one Socket.IO connection through Kong with the cookie, WebSocket only (a long-polling session outlives a closed page, leaving its user "online" until the ping timeout, and polling would need sticky sessions with several API processes), and emits `setup`. Each feature listens with a small component (`PostActivity`, `PeopleActivity`, `ChatActivity`, `ActivityLive`) that updates its caches from [the socket events](06-realtime-sockets.md). After a reconnect, or a first connection that came more than a second after data was read, open queries are reloaded, since events may have been missed.
- **The client emits** what the API expects of it: `setup`, the `comment`/`reaction` relays after their requests, `unfollow user`, and `block user`/`unblock user`.

The API's rules stay on the server ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)): a hidden post or person answers 404 and shows the ordinary not-found state, so a block is never revealed.

## 14.3 Screens

| Route | Screen | Source |
|---|---|---|
| `/login`, `/signup`, `/forgot-password`, `/reset-password?token=` | Sign in, sign up (avatar: drawn initial or a photo), password recovery (the API's email links to the reset page) | [`src/auth`](../ui/src/auth) |
| `/`, `/photos`, `/videos` | Feeds, Load more, the "new notes" line for live posts | [`src/feed`](../ui/src/feed) |
| `/notes/new`, `/notes/:postId`, `/notes/:postId/edit` | Composer, a note with its reactions and comments, edit | [`src/notes`](../ui/src/notes) |
| `/people`, `/people/:username` (+ `/photos`, `/followers`, `/following`), `/search?q=` | People and suggestions, profiles, follow, block, presence; removing one's own photos | [`src/people`](../ui/src/people) |
| `/chat`, `/chat/:username` | Conversations and a conversation: images, read state, reactions, delete | [`src/chat`](../ui/src/chat) |
| `/activity` | Notifications: mark read, delete, live | [`src/activity`](../ui/src/activity) |
| `/settings` | Profile, links, avatar and cover, password, notifications, blocked people | [`src/settings`](../ui/src/settings) |

A profile URL holds the username, but the API finds users by id only: the app searches the name, takes the match's id and reads the profile, and lists remember ids to skip the search. Shared parts are in [`src/components`](../ui/src/components) (Button, TextField, Dialog, Avatar, states) and [`src/layout`](../ui/src/layout) (the shell: header, notebook index, bottom navigation on phones, unread counts, connection status); tokens and base styles in [`src/styles`](../ui/src/styles).

Two backend endpoints were added for the app: `GET /post/:postId` (open a note directly) and `GET /user/blocked` (Settings lists the people one blocked; their profiles answer 404 across the block). Features the API lacks are left out of the UI: see design.md §13.

### Behaviour worth knowing

- **Feeds** end only on an empty page: a page can come back short while posts are being deleted, so a short page is not the end.
- **Your own reactions** are read once from `GET /post/reactions/username/:username` (MongoDB, so about a second behind), kept current by your own changes, and corrected for each note on its page from `GET /post/single/reaction/username/:username/:postId` (the cache).
- **Live comments and reactions** reach others only because the client emits `comment`/`reaction` after its request. A receiver reloads the post instead of trusting the counts in the relayed event.
- **Chat** shows two panes when its column has room (a container query at 620px), otherwise the list or the conversation. Unread conversations are counted on the Chat links, unread notifications on the Activity links.
- **Unused routes**, on purpose: `GET /user/profile` (`/currentuser` returns the same user), `GET /post/single/comment/:postId/:commentId` (a note loads all its comments) and the operator routes (`/queues`, `/metrics`, `/env`, `/health`). Every other route and every socket event is used.

## 14.4 Tests

| Command | What runs |
|---|---|
| `make ui-check` | ESLint, Prettier, TypeScript 7 typecheck and the unit tests (also part of `make check`) |
| `make ui-test [FILE=src/x T="name"]` | Vitest with React Testing Library (jsdom) |
| `make ui-e2e` | `make up`, then the Playwright suite |
| `make ui-e2e-run [FILE=e2e/tests/x.spec.ts T="name"]` | The Playwright suite against what runs (`E2E_UI_URL`, default :3010) |
| `make ui-e2e-report` | The HTML report of the last run, with traces and screenshots of failures |

**Unit and component tests** sit next to the code (`*.test.ts(x)`). Helpers in [`src/test`](../ui/src/test): `fakeApi` answers requests keyed `"METHOD /path"` (an unexpected request fails the test) and `sentBody` reads what was sent; `renderRoutes` renders the real routes with a signed-in user, a fresh query client and a `FakeSocket` whose `receive` plays a server event and `sent` lists what the client emitted; data builders for posts, people, chat and notifications.

**End-to-end tests** ([`ui/e2e`](../ui/e2e)) drive Chromium against the running stack. Projects: `desktop`, `mobile` (390px, touch) and `narrow` (320px, the accessibility sweep only).

- Fixtures ([`e2e/lib/fixtures.ts`](../ui/e2e/lib/fixtures.ts)) give each test new users (`user`, `newUser()`) with signed-in pages (`userPage`, `pageAs(user)`). Users are created on the API at :5000 directly, since Kong allows 10 sign-ups and sign-ins a minute per IP; their session cookie belongs to `localhost` and works through the gateway too. Everything the tests check in the page goes through Kong.
- The global setup checks that the UI, Kong, the API and Mailpit answer, and says what to start if not.
- The sign-up, sign-in and password-reset form flows run in the `desktop` project only (the `mobile` copies are skipped): Kong allows 10 auth requests a minute per IP, and one run of them uses 5.
- The password-reset test reads its email from Mailpit; the two-user tests (comments, chat, follows, activity) check live updates between two browsers.
- [`e2e/tests/accessibility.spec.ts`](../ui/e2e/tests/accessibility.spec.ts) opens every screen with content in it and runs axe (WCAG 2.2 A and AA rules), checks there is no sideways scrolling, that a reduced-motion preference stops transitions, and that the reaction picker works with the keyboard alone. Add each new screen to it.

**Limits to know.** A full run sends about 400 requests a minute through Kong: `GATEWAY_API_RATE_LIMIT` is 1200 in `api/.env` for that (its default is 300). Every test user uploads an avatar at sign-up, past Openinary's default of 100 requests a minute per API key: `OPENINARY_API_KEY_RATE_LIMIT` is 1000 in `api/.env`, applied by `make openinary-key` (run by `make up`). Sign-ups that fail with 503 mean the key still has the default: run `make openinary-key`. Videos have no e2e test (there is no test video file).

## 14.5 Docker image

[`ui/Dockerfile`](../ui/Dockerfile) type-checks and builds with Node 26, then serves `dist/` with nginx ([`ui/nginx.conf`](../ui/nginx.conf)): hashed assets cached for a year, `index.html` never cached, and every client route falls back to `index.html`. `VITE_GATEWAY_URL` is a build argument, fixed in the image. The compose service `ui` maps it to :3010 with a health check. It is in its own profile, `ui`, not the backend's `app`, so that `make app-up` (the backend alone in Docker) leaves :3010 free for `make ui-dev`.

## 14.6 Extending

- **A new screen**: a route in `src/routes.tsx`, a folder per area with its page, CSS Module and test; navigation entries in `src/layout/navigation.ts`. Follow design.md for its layout and states (loading, empty, error).
- **A new endpoint**: add the backend side first (doc 11, and its docs, `.http` request and API e2e test), then a function in `src/api/<area>.ts` with its response type in `src/api/types.ts`, derived from the backend's interfaces.
- **A new socket event**: listen in the area's live component and update its query cache; document the event in [06-realtime-sockets.md](06-realtime-sockets.md).
- **A new e2e test**: one spec per area in `ui/e2e/tests`; create users and data through the API helpers in `e2e/lib` and check the page through roles and names, as a user would find them.

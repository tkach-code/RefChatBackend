# RefChatBackend: Developer Documentation

This folder documents the architecture and code of the RefChatBackend server and its web app. It is written for developers who need to extend the project. Every page links to the source files it describes, and pages link to each other.

The backend is the npm project in [`api/`](../api) and the web app the npm project in [`ui/`](../ui): their `npm` commands run there, while Docker Compose, the `Makefile`, `gateway/` and `monitoring/` stay at the repository root. See the [repository map](#repository-map).

> All diagrams are [Mermaid](https://mermaid.js.org/). They render on GitHub, in VS Code (with a Mermaid extension) and in JetBrains IDEs.

## Reading order

If you are new to the codebase, read these four first:

1. [Architecture overview](01-architecture.md): the components, the layers, how the process starts and how path aliases work.
2. [Request lifecycle](02-request-lifecycle.md): middleware, authentication, validation, errors, and the **cache-first write / async persist** pattern that every feature follows.
3. [Data model (MongoDB)](03-data-model.md): collections, relations and what is copied (denormalized) where.
4. [Redis cache](04-redis-cache.md): the full key schema and how each cache class uses it.

Then read whatever you need:

| Topic | Page |
|---|---|
| Background jobs: BullMQ queues, job names, workers, retries | [05-queues-and-workers.md](05-queues-and-workers.md) |
| Real-time: Socket.IO handlers and every event emitted | [06-realtime-sockets.md](06-realtime-sockets.md) |
| Every HTTP endpoint with its controller and side effects | [07-api-reference.md](07-api-reference.md) |
| Email (Mailpit, EJS templates) and media (Openinary) | [08-email-and-media.md](08-email-and-media.md) |
| Unit-test conventions, mocks, running tests, the end-to-end suite | [09-testing.md](09-testing.md) |
| Environment variables, local setup, scripts and deployment needs | [10-configuration-and-deployment.md](10-configuration-and-deployment.md) |
| **How-to recipes for extending the project** | [11-extending.md](11-extending.md) |
| **Post privacy and blocking: the rules and where they are enforced** | [12-privacy-and-blocking.md](12-privacy-and-blocking.md) |
| API gateway (Kong): public routes, rate and body limits, request ids, media | [13-api-gateway.md](13-api-gateway.md) |
| **Web app (`ui/`)**: running it, how it talks to the gateway, screens, unit and Playwright tests | [14-ui-app.md](14-ui-app.md) |

## Feature modules

Each feature page describes its flows (with sequence diagrams), endpoints, cache keys, queue jobs and socket events, and links to the source files.

| Feature | Page | Source |
|---|---|---|
| Auth: signup, signin, signout, forgot/reset password, current user | [features/auth.md](features/auth.md) | [src/features/auth](../api/src/features/auth) |
| User: profiles, user lists, suggestions, search, settings, change password, health routes | [features/user.md](features/user.md) | [src/features/user](../api/src/features/user) |
| Posts: text, image and video posts; the feed | [features/post.md](features/post.md) | [src/features/post](../api/src/features/post) |
| Reactions on posts | [features/reactions.md](features/reactions.md) | [src/features/reactions](../api/src/features/reactions) |
| Comments on posts | [features/comments.md](features/comments.md) | [src/features/comments](../api/src/features/comments) |
| Followers, following, block/unblock | [features/followers.md](features/followers.md) | [src/features/followers](../api/src/features/followers) |
| Images: profile picture, background, gallery | [features/images.md](features/images.md) | [src/features/images](../api/src/features/images) |
| Notifications | [features/notifications.md](features/notifications.md) | [src/features/notifications](../api/src/features/notifications) |
| Private chat | [features/chat.md](features/chat.md) | [src/features/chat](../api/src/features/chat) |

## Repository map

```
RefChatBackend/
├── api/                            # the backend: npm project (package.json, tsconfig, jest), Dockerfile, .env
│   ├── src/
│   │   ├── app.ts                  # entry point: config, DB connect, start ChatServer, process signal handlers
│   │   ├── setupServer.ts          # Express middleware, routes, error handler, HTTP + Socket.IO server
│   │   ├── setupDatabase.ts        # Mongoose and shared Redis client connect (+ Mongo reconnect)
│   │   ├── routes.ts               # mounts every feature router under /api/v1
│   │   ├── config.ts               # env → Config singleton, logger factory, Openinary settings
│   │   ├── seeds.ts                # seeds fake users through the public /signup endpoint
│   │   ├── features/<feature>/     # controllers/, routes/, schemes/, models/, interfaces/
│   │   ├── shared/
│   │   │   ├── globals/            # auth middleware, error classes, Joi decorator, helpers, Openinary upload
│   │   │   ├── services/db/        # Mongoose data-access services (one per domain)
│   │   │   ├── services/redis/     # cache classes (BaseCache + one per domain)
│   │   │   ├── services/queues/    # BullMQ queues (BaseQueue + one per domain)
│   │   │   ├── services/emails/    # mail transport + EJS templates
│   │   │   ├── workers/            # BullMQ job processors → DB services
│   │   │   └── sockets/            # Socket.IO handlers and exported emitter objects
│   │   └── mocks/                  # Jest request/response/data mocks shared by controller tests
│   ├── tools/copy-assets.js        # build step: copies the .ejs templates to build/
│   └── endpoints/*.http            # REST Client request samples for every API area
├── ui/                             # the web app: React + TypeScript npm project (Vite), Dockerfile, .env (doc 14)
│   ├── src/                        # one folder per area (feed, notes, people, chat, ...); api/ wraps the endpoints
│   ├── e2e/                        # Playwright tests against the running stack
│   ├── design.md                   # the design guide: look, screens, rules, backend gaps
├── docker-compose.yml, Makefile    # local services and developer commands, run from the root
├── gateway/, monitoring/           # Kong config; Prometheus and Grafana config
├── tools/                          # scripts for make (help listing, Openinary API key)
└── doc/                            # ← you are here
```

## Glossary

| Term | Meaning in this codebase |
|---|---|
| `userId` | `_id` of the `User` document (profile). This is what goes in the JWT and in most cache keys. |
| `authId` | `_id` of the `Auth` document (credentials). `User.authId` points to it. |
| `uId` | A random 12-digit number made at signup. Used as the **score** in the Redis sorted sets `user` and `post`. |
| `currentUser` | The decoded JWT payload `{ userId, uId, email, username, avatarColor }`, added to `req` by the auth middleware. |
| followee / follower | In `Follower` documents, `followerId` follows `followeeId`. |
| `keyOne` / `keyTwo` / `key` / `value` | Generic field names in queue job payloads. Their meaning differs per job; see [05-queues-and-workers.md](05-queues-and-workers.md). |

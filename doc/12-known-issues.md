# 12. Known issues, gotchas and tech debt

[← Extending](11-extending.md) · [Index](README.md)

These were found by reading the code while writing this documentation. None of them has been fixed. Severity is a rough guide to priority:

- 🔴 likely bug, or a security or privacy problem
- 🟠 incorrect behaviour in edge cases, or data drift
- 🟡 code smell or developer-experience trap

Links point to the line on GitHub (`#Lnn`).

## Security and privacy

| Sev | Issue | Where |
|---|---|---|
| 🔴 | **Password-reset tokens never expire.** The expiry is computed as `Date.now() * 60 * 60 * 1000` (a timestamp multiplied, not offset). It should be `Date.now() + 60 * 60 * 1000`. | [`password.ts#L28`](../src/features/auth/controllers/password.ts#L28) |
| 🔴 | **All socket events are broadcast to every client**, including chat messages and notifications (`io.emit`). Any connected client can read other users' private messages. Use per-user rooms. | [06-realtime-sockets.md](06-realtime-sockets.md#63-events-server--client) |
| 🔴 | **No ownership checks.** Users can delete or update any post (`DELETE /post/:postId`), notification, image or chat message by id. | post / notification / image / chat controllers |
| 🔴 | `JWT_TOKEN` falls back to `'1234'`, and `validateConfig()` never fails because every value has a default. A missing env file means forgeable tokens. | [`config.ts#L28`](../src/config.ts#L28) |
| 🟠 | JWTs have no `exp`. A token taken from a cookie stays valid until the secret is rotated. | [`signin.ts`](../src/features/auth/controllers/signin.ts), [`signup.ts`](../src/features/auth/controllers/signup.ts) |
| 🟠 | Sockets have no authentication. `setup {userId}` trusts the client. | [`sockets/user.ts`](../src/shared/sockets/user.ts) |
| 🟠 | Unauthenticated ops endpoints: `/queues` (Bull Board, which can retry or delete jobs), `/api-monitoring`, `/env`, and `/fibo/:num` (CPU-bound, exponential, so easy to use for DoS). | [`routes.ts`](../src/routes.ts), [`healthRoutes.ts`](../src/features/user/routes/healthRoutes.ts) |
| 🟠 | Post `privacy` and user `blocked`/`blockedBy` are stored but never enforced on the server. | feeds, chat |

## Correctness

| Sev | Issue | Where |
|---|---|---|
| 🟠 | **`canvas@2` does not install on Linux with Node 24+**: there is no prebuilt binary and it fails to compile even with the Cairo dev packages. Only `src/seeds.ts` imports it. | [`seeds.ts`](../src/seeds.ts) |
| 🔴 | `process.on('unhandleRejection')` is misspelled (should be `unhandledRejection`), so the handler never runs. On Node ≥ 15 an unhandled rejection is raised as an uncaught exception, and the `uncaughtException` handler then **exits the process**. | [`app.ts#L30`](../src/app.ts#L30) |
| 🔴 | **Email templates are missing from the build.** `tsc` does not copy `*.ejs` to `build/`, but templates are read from `__dirname` at runtime. Production email rendering throws unless the files are copied some other way. | [08-email-and-media.md](08-email-and-media.md#templates) |
| 🟠 | **The cache-or-DB fallback never triggers for users.** `getUserFromCache` returns a (broken) object for a missing hash, never `null`. After a Redis flush, `GET /currentuser` and the profile endpoints return garbage instead of falling back to Mongo. | [`current-user.ts#L15`](../src/features/auth/controllers/current-user.ts#L15), [`user.cache.ts`](../src/shared/services/redis/user.cache.ts) |
| 🟠 | **The feed is ordered by author, not time.** The `post` ZSET score is the author's `uId`. The Mongo fallback sorts by `createdAt`. | [04-redis-cache.md §4.4](04-redis-cache.md#44-pagination-and-ordering) |
| 🟠 | **Pagination is inconsistent.** In the cache path the `ZRANGE` end is inclusive, so page 1 returns 11 items. In the DB path `$limit = PAGE_SIZE * page`, so page N returns N×10 items. | [`get-posts.ts#L14`](../src/features/post/controllers/get-posts.ts#L14), [`get-profile.ts`](../src/features/user/controllers/get-profile.ts) |
| 🟠 | `getAllUsers` applies `$skip`/`$limit` **before** `$sort`, and sorts by `createdAt`, which does not exist on `User`. | [`user.service.ts#L69`](../src/shared/services/db/user.service.ts#L69) |
| 🟠 | **Reaction counters drift or fail.** When `previousReaction` is empty or missing, `$inc` targets `reactions.` or `reactions.undefined`. Redis stores client-sent counters, while Mongo increments its own. | [`reaction.service.ts#L32`](../src/shared/services/db/reaction.service.ts#L32) |
| 🟠 | `DELETE /post/reaction/.../:postReactions` runs `JSON.parse` on a URL param without validation. Malformed input gives a non-`CustomError` exception. | [`remove-reaction.ts#L12`](../src/features/reactions/controllers/remove-reaction.ts#L12) |
| 🟠 | **Non-`CustomError` exceptions are not answered properly.** The error handler calls `next()` without the error, so Express's default handling responds (typically a 404 page instead of a 500 JSON). | [`setupServer.ts#L95`](../src/setupServer.ts#L95) |
| 🟠 | **Promises are not awaited (fire-and-forget).** `multi.exec()` in `savePostToCache`, `updateBlockedUser` in block/unblock, `userService.updatePassword` in change-password, and `updatePost` in post-with-image/video updates. Errors are lost, and the response can be sent before the write. | [`post.cache.ts#L76`](../src/shared/services/redis/post.cache.ts#L76), [`block-user.ts#L11`](../src/features/followers/controllers/block-user.ts#L11), [`change-password.ts#L28`](../src/features/user/controllers/change-password.ts#L28), [`update-post.ts#L44`](../src/features/post/controllers/update-post.ts#L44) |
| 🟠 | Deleting a post does not delete its comments or reactions in Mongo (`// delete reactions here`), and deleting images never removes them from Openinary. | [`post.service.ts#L34`](../src/shared/services/db/post.service.ts#L34) |
| 🟠 | Deleting a background image clears the cache but not `User.bgImageId`/`bgImageVersion` in Mongo. | [`delete-image.ts`](../src/features/images/controllers/delete-image.ts) |
| 🟠 | Comment avatar colour is lost. The controller writes `avatarColor`, but the schema field is `avataColor`. | [`add-comment.ts#L21`](../src/features/comments/controllers/add-comment.ts#L21), [`comment.schema.ts`](../src/features/comments/models/comment.schema.ts) |
| 🟠 | Reaction and Follower documents get `createdAt` from `default: Date.now()`, evaluated once at module load. | [03-data-model.md](03-data-model.md#schema-quirks-to-watch) |
| 🟠 | **Signin fails right after signup.** Auth/User are persisted asynchronously, and signin reads Mongo. Two signups racing for the same username can both pass the duplicate check. | [features/auth.md](features/auth.md#signup) |
| 🟠 | Following twice is not prevented: duplicate list entries and counts. | [`follower-user.ts`](../src/features/followers/controllers/follower-user.ts) |
| 🟡 | Socket `join room` looks up `connectedUsersMap` by **username**, but `setup` stores entries by **userId**. The rooms are never used for emits anyway. | [`sockets/chat.ts#L19`](../src/shared/sockets/chat.ts#L19), [`sockets/user.ts#L19`](../src/shared/sockets/user.ts#L19) |
| 🟡 | `connectedUsersMap` and the online list are process-local, so presence is wrong under pm2 cluster mode or multiple instances. | [`sockets/user.ts`](../src/shared/sockets/user.ts) |
| 🟡 | Chat delete emits `message read` (not a delete event), and remove-chat-users emits `add chat users`. Clients must know about this. | [`delete-chat-message.ts#L15`](../src/features/chat/controllers/delete-chat-message.ts#L15), [`add-chat-message.ts#L99`](../src/features/chat/controllers/add-chat-message.ts#L99) |
| 🟡 | The swagger-stats middleware is registered **after** the routes, so it sees only unmatched requests. | [`setupServer.ts#L39`](../src/setupServer.ts#L39) |

## Operations and developer experience

| Sev | Issue | Where |
|---|---|---|
| 🟠 | `before_install.sh` sets `DIT=` but tests `$DIR`, so the old deployment directory is never removed. | [`before_install.sh#L3`](../scripts/before_install.sh#L3) |
| 🟠 | **Openinary is not part of the AWS deployment.** Terraform provisions no Openinary instance, so production needs one run separately, with `OPENINARY_URL`, `OPENINARY_PUBLIC_URL` and `OPENINARY_API_KEY` added to the deployed `.env.develop`. Media uploaded to Cloudinary before the switch was not migrated. | [08-email-and-media.md](08-email-and-media.md#82-media-openinary) |
| 🟠 | Redis is effectively a primary store, but there is no re-hydration from Mongo, and Terraform configures no ElastiCache persistence. | [04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model) |
| 🟡 | Every `new XCache()` opens its own Redis connection (dozens per process). Consider one shared client. | [`base.cache.ts`](../src/shared/services/redis/base.cache.ts) |
| 🟡 | Every API process is also a worker. Heavy jobs compete with request handling. There is no way to run workers separately. | [01-architecture.md §1.5](01-architecture.md#15-process-model) |
| 🟡 | `sameSite: 'none'` must be toggled by hand for local HTTP. Derive it from `NODE_ENV` instead. | [`setupServer.ts`](../src/setupServer.ts) |
| 🟡 | Several validation tests assert in `.catch` without awaiting, so they pass even if no error is thrown. | [09-testing.md](09-testing.md#rules-of-thumb) |
| 🟡 | `bullmq` dependency unused; `removeReactionSchema` unused; `healthRoutes` and `authRoutes` mount one shared router several times. | — |
| 🟡 | Follower lists expand each id through `getUserFromCache`. An id whose `users:*` hash is missing produces a partly-filled object instead of being skipped. | [`follower.cache.ts`](../src/shared/services/redis/follower.cache.ts) |

## Planned work (not started)

Tasks for the future, added 2026-12-19. Nothing below is implemented yet.

### Upgrade the Docker Compose services

| Task | Notes |
|---|---|
| Move `mongodb` from `mongo:7.0` to the latest stable MongoDB major | Depends on the mongoose upgrade below: mongoose 7 supports MongoDB server only up to 7.0 (see the comment in `docker-compose.yml`). Check the mongoose/MongoDB compatibility table first. Existing `mongo-data` volumes may need `featureCompatibilityVersion` raised step by step, or a wipe (`make docker-clean`) for local data. |
| Move `redis` from `redis:7-alpine` to the latest stable Redis major | Check that the `redis` npm client, `bull` and `@socket.io/redis-adapter` support it. `deploy/18-elasticache.tf` sets no `engine_version`, so production gets the AWS default; pin it to the same major. |
| Pin `mailpit`, `mongo-express` and `redis-commander` to explicit versions instead of `latest` | Makes local setups reproducible. |

### Update npm dependencies

Versions from `npm outdated` on 2026-12-19 (Node v26.7.0, npm 12.0.2).

**Step 1. Minor/patch updates within the current major** (low risk, do first): `npm update`, then `make check`. This covers axios 1.3→1.22, bull 4.10→4.16, socket.io 4.6→4.8, `@socket.io/redis-adapter` 8.1→8.3, lodash, moment, compression, cookie-session, cors, http-status-codes, swagger-stats, ts-jest, ts-node, tsc-alias and the `@types/*` packages.

**Step 2. Major upgrades**, one group per change, each with its migration guide read and `make check` passing:

| Group | Current → latest | Notes |
|---|---|---|
| Database | mongoose 7.0 → 9.x | Required before the MongoDB image upgrade. Two majors: go 7 → 8 → 9. |
| Redis | redis 4.6 → 6.x | Used by every cache class and the socket adapter. |
| Web | express 4.18 → 5.x (+ `@types/express` 5), helmet 6 → 9 | Express 5 changes routing and error handling; recheck `express-async-errors` and the global error handler in `setupServer.ts`. |
| Queues | `@bull-board/express` 4 → 9; remove unused `bullmq` | Optionally plan a migration from `bull` to `bullmq` as its own task. |
| Email / media | nodemailer 6 → 10 (+ `@types/nodemailer`), ejs 3 → 7, canvas 2 → 3 | canvas is a native module; check build requirements on the EC2 AMI. |
| Validation / auth | joi 17 → 18, bcryptjs 2 → 3, ip 1 → 2 | Check that existing password hashes still verify after the bcryptjs upgrade. |
| Config / misc | dotenv 16 → 18, `@faker-js/faker` 7 → 10 | faker is used only by `src/seeds.ts`; move it to devDependencies. |
| TypeScript toolchain | typescript 4.9 → latest, typescript-transform-paths 3 → 4, tsconfig-paths 3 → 4 | Check that `tsc-alias` and the path aliases in `tsconfig.json` and `jest.config.ts` still work. Move typescript and `@jest/types` to devDependencies. After TypeScript 5, `jose` 5 → 6 can follow: v6 types use `.d.ts` import paths that TS 4.9 rejects, and v6 is ESM-only, so Jest needs `transformIgnorePatterns` to compile it. |
| Tests | jest 29 → 30, `@jest/types` 30, `@types/jest` 30, ts-jest compatible version | |
| Lint / format | eslint 8 → 10, `@typescript-eslint/*` 5 → 8, eslint-config-prettier 8 → 10, prettier 2 → 3 | eslint 9+ uses flat config: replace `.eslintrc.json` with `eslint.config.*`. Prettier 3 may reformat files; commit that separately. |

**Step 3.** Set `engines.node` in `package.json` and pin the Node version in `deploy/userdata/user-data.sh` (it currently installs whatever NodeSource `setup_lts.x` gives) to the version the upgraded stack is tested on. Run `npm audit` after each step.

**Step 4.** Update Terraform to latest version.

**Step 5.** Implement Kong gateway a front of project api.

**Step 6.** ~~Replace Cloudinary with Openinary https://github.com/openinary/openinary.~~ Done 2026-12-20, see [08-email-and-media.md](08-email-and-media.md#82-media-openinary). Still open: running Openinary in AWS (see the table above).

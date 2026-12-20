# 12. Known issues, gotchas and tech debt

[← Extending](11-extending.md) · [Index](README.md)

These were found by reading the code while writing this documentation. Fixed issues stay in the tables, struck through and marked ✅ with the date of the fix. Severity is a rough guide to priority:

- 🔴 likely bug, or a security or privacy problem
- 🟠 incorrect behaviour in edge cases, or data drift
- 🟡 code smell or developer-experience trap
- ✅ fixed

Links point to the line on GitHub (`#Lnn`).

## Security and privacy

| Sev | Issue | Where |
|---|---|---|
| ✅ | ~~**Password-reset tokens never expire.** The expiry is computed as `Date.now() * 60 * 60 * 1000` (a timestamp multiplied, not offset).~~ Fixed 2026-12-20: tokens expire one hour after the request. | [`password.ts`](../src/features/auth/controllers/password.ts) |
| ✅ | ~~**All socket events are broadcast to every client**, including chat messages and notifications (`io.emit`).~~ Fixed 2026-12-20: chat, notification and block events go only to the `user:<id>` rooms of the users involved. Public social events (posts, likes, comments, followers, presence, profile images) and `add chat users` are still broadcast. | [06-realtime-sockets.md](06-realtime-sockets.md#63-events-server--client) |
| ✅ | ~~**No ownership checks.** Users can delete or update any post, notification, image or chat message by id.~~ Fixed 2026-12-20: only the author can update or delete a post, only the recipient can mark a notification as read or delete it, only the uploader can delete an image, chat delete and mark-as-read need the user to be one of the two people named, delete-for-everyone needs the author, and a message reaction needs a conversation the user is part of. Others get 403, a missing record gives 404. | [`ownership.ts`](../src/shared/globals/helpers/ownership.ts), [`post-owner.ts`](../src/features/post/controllers/post-owner.ts), [`chat-access.ts`](../src/features/chat/controllers/chat-access.ts) |
| ✅ | ~~`JWT_TOKEN` falls back to `'1234'`, and `validateConfig()` never fails because every value has a default.~~ Fixed 2026-12-20: `JWT_TOKEN`, both cookie keys, `REDIS_HOST` and `CLIENT_URL` are required, and startup fails when one is empty. | [`config.ts`](../src/config.ts) |
| ✅ | ~~JWTs have no `exp`. A token taken from a cookie stays valid until the secret is rotated.~~ Fixed 2026-12-20: tokens expire after 7 days, and tokens without `exp` are rejected (users signed in before the fix must sign in again). | [`signin.ts`](../src/features/auth/controllers/signin.ts), [`signup.ts`](../src/features/auth/controllers/signup.ts) |
| ✅ | ~~Sockets have no authentication. `setup {userId}` trusts the client.~~ Fixed 2026-12-20: the handshake needs a valid JWT (session cookie or `auth.token`), and `setup` uses the authenticated user. | [`sockets/user.ts`](../src/shared/sockets/user.ts) |
| ✅ | ~~Unauthenticated ops endpoints: `/queues` (Bull Board, which can retry or delete jobs), `/api-monitoring` and `/env`.~~ Fixed 2026-12-20: they need HTTP Basic auth (`OPS_USERNAME`/`OPS_PASSWORD`); with no password they are open only in development. Add `OPS_PASSWORD` to the deployed `.env.develop` to keep using them. | [`ops-auth.ts`](../src/shared/globals/helpers/ops-auth.ts) |
| 🟠 | Post `privacy` and user `blocked`/`blockedBy` are stored but never enforced on the server. | feeds, chat |

## Correctness

| Sev | Issue | Where |
|---|---|---|
| ✅ | ~~`process.on('unhandleRejection')` is misspelled (should be `unhandledRejection`), so the handler never runs.~~ Fixed 2026-12-20: the handler now runs. It logs the rejection and still shuts down gracefully (exit code 2), and pm2 restarts the process. | [`app.ts`](../src/app.ts) |
| ✅ | ~~**Email templates are missing from the build.** `tsc` does not copy `*.ejs` to `build/`, but templates are read from `__dirname` at runtime.~~ Fixed 2026-12-20: `npm run build` copies them with `tools/copy-assets.js`. | [08-email-and-media.md](08-email-and-media.md#templates) |
| ✅ | ~~**The cache-or-DB fallback never triggers for users.** `getUserFromCache` returns a (broken) object for a missing hash, never `null`.~~ Fixed 2026-12-20: it returns `null` on a miss, and every caller (current user, profiles, chat, follow, comment and reaction notifications) falls back to Mongo. | [`current-user.ts#L15`](../src/features/auth/controllers/current-user.ts#L15), [`user.cache.ts`](../src/shared/services/redis/user.cache.ts) |
| ✅ | ~~**The feed is ordered by author, not time.** The `post` ZSET score is the author's `uId`.~~ Fixed 2026-12-20: the feed and the new per-author `userPosts:{uId}` sets are scored by `createdAt`, and existing caches are re-indexed once at startup. | [04-redis-cache.md §4.4](04-redis-cache.md#44-pagination-and-ordering) |
| ✅ | ~~**Pagination is inconsistent.** In the cache path the `ZRANGE` end is inclusive, so page 1 returns 11 items. In the DB path `$limit = PAGE_SIZE * page`, so page N returns N×10 items.~~ Fixed 2026-12-20: both paths use `Helpers.page` and return one page of `PAGE_SIZE`. | [`get-posts.ts#L14`](../src/features/post/controllers/get-posts.ts#L14), [`get-profile.ts`](../src/features/user/controllers/get-profile.ts) |
| ✅ | ~~`getAllUsers` applies `$skip`/`$limit` **before** `$sort`, and sorts by `createdAt`, which does not exist on `User`.~~ Fixed 2026-12-20: it sorts by `_id` (newest first) before paging. | [`user.service.ts#L69`](../src/shared/services/db/user.service.ts#L69) |
| ✅ | ~~**Reaction counters drift or fail.** When `previousReaction` is empty or missing, `$inc` targets `reactions.` or `reactions.undefined`. Redis stores client-sent counters, while Mongo increments its own.~~ Fixed 2026-12-20: both stores compute counters on the server from the user's current reaction, `$inc` uses only valid types, and `type` is validated. | [`reaction.service.ts#L32`](../src/shared/services/db/reaction.service.ts#L32) |
| ✅ | ~~`DELETE /post/reaction/.../:postReactions` runs `JSON.parse` on a URL param without validation.~~ Fixed 2026-12-20: the segment is ignored. | [`remove-reaction.ts#L12`](../src/features/reactions/controllers/remove-reaction.ts#L12) |
| ✅ | ~~**Promises are not awaited (fire-and-forget).** `multi.exec()` in `savePostToCache`, `updateBlockedUser` in block/unblock, `userService.updatePassword` in change-password, and `updatePost` in post-with-image/video updates.~~ Fixed 2026-12-20: these, and the chat message notification, are awaited. Queue `addJob` stays fire-and-forget on purpose and logs its errors. | [`post.cache.ts#L76`](../src/shared/services/redis/post.cache.ts#L76), [`block-user.ts#L11`](../src/features/followers/controllers/block-user.ts#L11), [`change-password.ts#L28`](../src/features/user/controllers/change-password.ts#L28), [`update-post.ts#L44`](../src/features/post/controllers/update-post.ts#L44) |
| ✅ | ~~Deleting a post does not delete its comments or reactions in Mongo (`// delete reactions here`), and deleting images never removes them from Openinary.~~ Fixed 2026-12-20: post delete removes its comments and reactions, and post and image deletes remove the Openinary file once nothing else uses it. | [`post.service.ts#L34`](../src/shared/services/db/post.service.ts#L34) |
| ✅ | ~~Deleting a background image clears the cache but not `User.bgImageId`/`bgImageVersion` in Mongo.~~ Fixed 2026-12-20: the new `removeBackgroundImageFromDB` job clears them. | [`delete-image.ts`](../src/features/images/controllers/delete-image.ts) |
| ✅ | ~~Comment avatar colour is lost. The controller writes `avatarColor`, but the schema field is `avataColor`.~~ Fixed 2026-12-20: the schema field is `avatarColor` (older comments have no colour). | [`add-comment.ts#L21`](../src/features/comments/controllers/add-comment.ts#L21), [`comment.schema.ts`](../src/features/comments/models/comment.schema.ts) |
| ✅ | ~~Reaction and Follower documents get `createdAt` from `default: Date.now()`, evaluated once at module load.~~ Fixed 2026-12-20: all four schemas use `default: Date.now`. | [03-data-model.md](03-data-model.md#schema-quirks-to-watch) |
| 🟠 | **Signin fails right after signup.** Auth/User are persisted asynchronously, and signin reads Mongo. Two signups racing for the same username can both pass the duplicate check. | [features/auth.md](features/auth.md#signup) |
| ✅ | ~~Following twice is not prevented: duplicate list entries and counts.~~ Fixed 2026-12-20: follow returns 400 for yourself or someone you already follow (cached list, else Mongo), and the worker skips an existing Follower document. | [`follower-user.ts`](../src/features/followers/controllers/follower-user.ts) |
| ✅ | ~~Socket `join room` looks up `connectedUsersMap` by **username**, but `setup` stores entries by **userId**.~~ Fixed 2026-12-20: `join room` was removed; sockets join their `user:<id>` room on connect. | [`sockets/chat.ts`](../src/shared/sockets/chat.ts) |
| 🟡 | `connectedUsersMap` and the online list are process-local, so presence is wrong under pm2 cluster mode or multiple instances. | [`sockets/user.ts`](../src/shared/sockets/user.ts) |
| ✅ | ~~Chat delete emits `message read` (not a delete event), and remove-chat-users emits `add chat users`.~~ Fixed 2026-12-20: they emit `message deleted` and `remove chat users`. | [`delete-chat-message.ts#L15`](../src/features/chat/controllers/delete-chat-message.ts#L15), [`add-chat-message.ts#L99`](../src/features/chat/controllers/add-chat-message.ts#L99) |
| ✅ | ~~The swagger-stats middleware is registered **after** the routes, so it sees only unmatched requests.~~ Fixed 2026-12-20: it runs before the routes (after `opsAuth`). | [`setupServer.ts#L39`](../src/setupServer.ts#L39) |

## Operations and developer experience

| Sev | Issue | Where |
|---|---|---|
| ✅ | ~~`before_install.sh` sets `DIT=` but tests `$DIR`, so the old deployment directory is never removed.~~ Fixed 2026-12-20. | [`before_install.sh#L3`](../scripts/before_install.sh#L3) |
| 🟠 | **Openinary is not part of the AWS deployment.** Terraform provisions no Openinary instance, so production needs one run separately, with `OPENINARY_URL`, `OPENINARY_PUBLIC_URL` and `OPENINARY_API_KEY` added to the deployed `.env.develop`. Media uploaded to Cloudinary before the switch was not migrated. | [08-email-and-media.md](08-email-and-media.md#82-media-openinary) |
| 🟠 | Redis is effectively a primary store, but there is no re-hydration from Mongo, and Terraform configures no ElastiCache persistence. | [04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model) |
| 🟡 | Every `new XCache()` opens its own Redis connection (dozens per process). Consider one shared client. | [`base.cache.ts`](../src/shared/services/redis/base.cache.ts) |
| 🟡 | Every API process is also a worker. Heavy jobs compete with request handling. There is no way to run workers separately. | [01-architecture.md §1.5](01-architecture.md#15-process-model) |
| 🟡 | **`hpp` no longer protects the query string.** Express 5 recomputes `req.query` on every read, so hpp's rewrite of duplicated query parameters is lost (bodies are still protected). No handler reads `req.query` today; if one does, validate arrays there or set a custom `query parser`. | [`setupServer.ts`](../src/setupServer.ts) |
| ✅ | ~~`sameSite: 'none'` must be toggled by hand for local HTTP.~~ Fixed 2026-12-20: `lax` in development, `none` (with `secure`) elsewhere. | [`setupServer.ts`](../src/setupServer.ts) |
| ✅ | ~~Several validation tests assert in `.catch` without awaiting, so they pass even if no error is thrown.~~ Fixed 2026-12-20: they await the call and declare `expect.assertions(n)`. | [09-testing.md](09-testing.md#rules-of-thumb) |
| ✅ | ~~`removeReactionSchema` unused; `healthRoutes` and `authRoutes` mount one shared router several times.~~ Fixed 2026-12-20: the schema (and the unused `ILogin`) are gone, and each router is mounted once. | — |
| ✅ | ~~Follower lists expand each id through `getUserFromCache`. An id whose `users:*` hash is missing produces a partly-filled object instead of being skipped.~~ Fixed 2026-12-20: such ids are skipped. | [`follower.cache.ts`](../src/shared/services/redis/follower.cache.ts) |

## Open: needs a design decision

These rows are still open after the 2026-12-20 fixes. Each needs a decision before it can be implemented, so here are the options and their trade-offs.

### Signup race and signin right after signup (🟠)

Auth and User documents are written by a queue job, so signin (which reads Mongo) fails until the job runs, and two signups for one username can both pass the check.

- **Write Auth synchronously in the request** and keep the User write and the welcome email on the queue. Add unique indexes on `Auth.username` and `Auth.email` (lowercased), and map the duplicate-key error to 400. This fixes both problems at the cost of one Mongo write per signup.
- Or make signin read the `users:*` cache as well. That hides the delay but not the race.

### Post privacy and block enforcement (🟠)

`privacy` and `blocked`/`blockedBy` are stored but no read path filters on them.

- Decide the rules first: the allowed `privacy` values (today any string; the Joi schemas and the model accept anything), who sees each, and whether blocking hides posts, comments, reactions, profiles, follows and chat in both directions.
- Then filter in the feed and profile reads (the cached feed is one shared ZSET, so filtering is per request against the viewer's following and blocked sets), and reject follow, chat and reaction writes between blocked users.

### Presence across processes (🟡)

`connectedUsersMap` and the online list live in one process, so pm2 cluster mode (5 instances) and multiple EC2 hosts each see a different list.

- Keep presence in Redis: a hash `online:<userId>` → connection count (`HINCRBY` on connect and disconnect), or a set per user of socket ids with a TTL refreshed by a heartbeat, so a crashed process does not leave users online forever.
- Broadcast changes through the Socket.IO Redis adapter, which is already in place.

### One shared Redis client (🟡)

Each `new XCache()` opens its own connection.

- Create the client once (for example in `base.cache.ts` as a module singleton, connected in `setupDatabase.ts`) and let every cache class use it. BullMQ needs its own connections and the Socket.IO adapter needs a pub/sub pair, so those stay separate.
- Check the `isOpen`/`connect()` guards in each method: with a shared client they can go.

### Separate worker process (🟡)

Every API process also runs every BullMQ worker.

- Add an entry point (for example `src/worker.ts`) that connects Mongo and Redis and constructs the queues with workers, and a flag so the API process only enqueues (`BaseQueue` would skip `createWorker`). Run it as its own pm2 app or ASG.
- Queue jobs that emit socket events (notifications) would then need the Socket.IO Redis emitter, because the worker has no server.

## Planned work

Tasks for the future, added 2026-12-19.

### ~~Upgrade the Docker Compose services~~

Done 2026-12-20: MongoDB 9.0, Redis 8.12, Mailpit v1.35.1, Openinary v0.12.3 and Mongo Express 1.0.2 are pinned in `docker-compose.yml` (Redis Commander publishes no version tags, so it stays on `latest`). Every service uses the local test login `admin` / `YH2xFchzgufv`. MongoDB and Redis moved to new volumes (`mongodb-data`, `redis-cache`), because MongoDB 9 can't open 7.0 data files and the root user is only created on an empty volume. The old `refchat_mongo-data` and `refchat_redis-data` volumes are left in place; delete them with `docker volume rm refchat_mongo-data refchat_redis-data` when no longer needed.

Later on 2026-12-20, every service's data moved from named Docker volumes to bind mounts under `./.data/<service>` in the project folder (git-ignored). `make docker-clean` deletes that folder. The named volumes (`refchat_mongodb-data`, `refchat_redis-cache`, `refchat_mailpit-data`, `refchat_openinary-data`, `refchat_openinary-public`, `refchat_openinary-cache`) are no longer used and can be removed with `docker volume rm`.

### ~~Update npm dependencies~~

Done 2026-12-20 on Node 26.15 / npm 12: every dependency is on its latest major (mongoose 9, redis 6, express 5, helmet 9, joi 18, jose 6, nodemailer 10, ejs 7, bcryptjs 3, @bull-board 9, faker 10, canvas 3, jest 30, eslint 10 + flat config, typescript-eslint 8, prettier 3). `bullmq`, `ip`, `express-async-errors`, `typescript-transform-paths`, `@types/bull`, `@types/ip` and `@types/bcryptjs` were removed. `engines.node` is `>=26` and `.nvmrc` pins 26. Existing `$2a$` password hashes still verify with bcryptjs 3. Left open:

| Task | Notes |
|---|---|
| Drop the TypeScript 6 compatibility package | Since 2026-12-20 `tsc` (build and `typecheck`) is TypeScript 7.1 via the `@typescript/native` alias, and its output is byte-identical to TS 6. The `typescript` dependency is still `@typescript/typescript6` because typescript-eslint (throws on TS ≥ 7; its tsgo backend is experimental), ts-jest (`<7`) and ts-node use the classic compiler API. Once they support the TS 7.1 API, make `typescript` plain `typescript@7` and drop the alias. ts-node → tsx and ts-jest → @swc/jest would remove two of the three earlier. |
| `npm audit` (29 findings, 2 high) | All transitive: swagger-stats (pulls old fastify/find-my-way, send, uuid; unmaintained since 2023; both high findings) and Jest/nodemon dev tooling (glob, minimatch). npm's suggested fixes are downgrades. Real fix: replace swagger-stats. (`bull` → `bullmq` was done 2026-12-20, see below.) |
| npm install scripts | npm 12 blocks install scripts by default. `allowScripts` in `package.json` allows `canvas` (prebuilt binary for the seeder) and denies the optional native add-ons `@parcel/watcher`, `msgpackr-extract` and `dtrace-provider`, which all have JS fallbacks. |

### ~~Migrate `bull` to `bullmq`~~

Done 2026-12-20: queues run on BullMQ 6 over ioredis. BullMQ can't read Bull's Redis data, so its keys use the `bullmq` prefix; jobs still waiting or failed under the old `bull:*` keys when you deploy are not picked up. Drain them first or retry them by hand, then delete the `bull:*` keys. Each queue now has one worker that dispatches on the job name, and workers close gracefully on shutdown. See [05-queues-and-workers.md](05-queues-and-workers.md).

**Step 4.** ~~Update Terraform to latest version.~~ Done 2026-12-20: Terraform ≥ 1.17, AWS provider 6.x, Amazon Linux 2023 AMI with Node 26, ElastiCache on Valkey 9.2 (`cache.t4g.micro`, `default.valkey9`). Checked with `terraform validate` only, never planned or applied. Still open: `20-ec2_launch_config.tf` uses `aws_launch_configuration`, which AWS no longer offers to accounts created after 2024-10-01; move it to `aws_launch_template`.

**Step 5.** Implement Kong gateway a front of project api.

**Step 6.** ~~Replace Cloudinary with Openinary https://github.com/openinary/openinary.~~ Done 2026-12-20, see [08-email-and-media.md](08-email-and-media.md#82-media-openinary). Still open: running Openinary in AWS (see the table above).

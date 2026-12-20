# 12. Known issues, gotchas and tech debt

[← Extending](11-extending.md) · [Index](README.md)

These were found by reading the code while writing this documentation. Only open issues are listed: fixed ones are removed (see the git history of this file for what was fixed on 2026-12-20). Severity is a rough guide to priority:

- 🔴 likely bug, or a security or privacy problem
- 🟠 incorrect behaviour in edge cases, or data drift
- 🟡 code smell or developer-experience trap

Links point to the line on GitHub (`#Lnn`).

## Security and privacy

| Sev | Issue | Where |
|---|---|---|
| 🔴 | **Other users' profiles include private fields.** `GET /user/profile/:userId`, `/user/all`, suggestions, both follow lists (`userProfile`), and the `update user` and `add follower` socket events carry the whole cached user, including `email`, `blocked` and `blockedBy`. Anyone can read anyone's email and see whom they blocked; a blocked user can see the block in their own `blockedBy`. Fix idea: a public projection of the user for everyone but the user themself. | [`user.cache.ts`](../src/shared/services/redis/user.cache.ts), [`get-profile.ts`](../src/features/user/controllers/get-profile.ts) |

## Correctness

| Sev | Issue | Where |
|---|---|---|
| 🟡 | **A reaction removed right after it was added can stay in Mongo.** `addReactionToDB` and `removeReactionFromDB` for the same user and post are separate jobs in one queue with concurrency 10, so the remove can run first, find nothing, and the add then saves the reaction (and counts it). The Redis cache, which clients read first, is right; Mongo keeps a reaction the user removed. Fix idea: have the remove leave a marker (for example a `removedAt` on the reaction, or a short-lived tombstone) that a later add for the same reaction honours. BullMQ job ids only de-duplicate jobs, they don't order them. | [`reaction.service.ts`](../src/shared/services/db/reaction.service.ts) |

## Privacy and blocking gaps

The rules in [13-privacy-and-blocking.md](13-privacy-and-blocking.md) cover the content endpoints and the post events. Not yet:

| Sev | Issue | Where |
|---|---|---|
| 🟠 | **Post counters include hidden users.** A post's `commentsCount` and `reactions` counts still count comments and reactions by users in a block with the viewer, though the lists leave them out. | [`post.cache.ts`](../src/shared/services/redis/post.cache.ts) |
| 🟠 | **Some broadcasts still reach everyone.** `user online` lists users in a block with the receiver; `add follower` (with the followee's whole user), the client relay `remove follower`, `delete image` and `add/remove chat users` go to every socket. | [`sockets/user.ts`](../src/shared/sockets/user.ts), [`follower-user.ts`](../src/features/followers/controllers/follower-user.ts) |
| 🟡 | **A block of a user who is not in the Redis cache waits for its job.** The Lua update skips a missing user hash, so the block takes effect once the queued Mongo job has run (seconds). Users are cached at signup, so this needs an evicted hash. | [`follower.cache.ts`](../src/shared/services/redis/follower.cache.ts) |
| 🟡 | **Notifications from before a block stay**, with the other user's name and picture. New ones can't be created. | [`notification.service.ts`](../src/shared/services/db/notification.service.ts) |
| 🟡 | **`/user/all` pages can be short**, by the number of users in a block with the viewer on that page, and `totalUsers` counts them. Feeds don't have this problem (they walk the feed), but a deep feed page reads every post id before it: fine at this scale, a per-viewer index if feeds grow large. | [`get-profile.ts`](../src/features/user/controllers/get-profile.ts), [`post.cache.ts`](../src/shared/services/redis/post.cache.ts) |
| 🟡 | **A private post's image can show in the gallery for a moment.** The gallery filter looks the image's post up in Mongo; if the image job runs before the post job, the image has no post yet and shows. | [`get-images.ts`](../src/features/images/controllers/get-images.ts) |

## Operations and developer experience

| Sev | Issue | Where |
|---|---|---|
| 🟠 | **No production deployment.** The AWS/Terraform setup was removed on 2026-12-20, and how to deploy is still to be decided. It will need MongoDB, Redis, an SMTP server and Openinary (`OPENINARY_URL`, `OPENINARY_PUBLIC_URL`, `OPENINARY_API_KEY`). Media uploaded to Cloudinary before the switch to Openinary was not migrated. Jobs left under the old Bull `bull:*` keys must be drained before the first BullMQ deploy (see [05-queues-and-workers.md](05-queues-and-workers.md)). | [10-configuration-and-deployment.md](10-configuration-and-deployment.md#103-deployment) |
| 🟠 | Redis is effectively a primary store, but there is no re-hydration from Mongo, so a production Redis needs persistence (AOF or RDB snapshots). | [04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model) |

## Planned work

| Task | Notes |
|---|---|
| Drop the TypeScript 6 compatibility package | `tsc` (build and `typecheck`) is TypeScript 7.1 via the `@typescript/native` alias. The `typescript` dependency is still `@typescript/typescript6` only for typescript-eslint, which uses the classic compiler API and supports TypeScript `<6.1` (8.76, checked 2026-12-20; its tsgo backend is experimental). Once it supports TypeScript 7, make `typescript` plain `typescript@7` and drop the alias. Dev (tsx) and tests (@swc/jest) don't use it. |
| `npm audit` (20 moderate) | All transitive, and npm's suggested fixes are downgrades. Jest pulls old glob/minimatch (dev only). In production, bunyan's optional `mv` dependency pulls the same; bunyan uses it only for rotating log files, which this app doesn't use. Wait for upstream releases, or drop `mv` with an npm `overrides` entry. |
| Kong gateway in front of the API | Not started. |
| Remove unused Docker volumes | `refchat_mongo-data`, `refchat_redis-data`, `refchat_mongodb-data`, `refchat_redis-cache`, `refchat_mailpit-data`, `refchat_openinary-data`, `refchat_openinary-public` and `refchat_openinary-cache` are no longer used (data now lives in `./.data/<service>`); remove them with `docker volume rm`. |

Note: npm 12 blocks install scripts by default. `allowScripts` in `package.json` allows `canvas` (prebuilt binary for the seeder) and denies the optional native add-ons `@parcel/watcher`, `msgpackr-extract` and `dtrace-provider`, which all have JS fallbacks.

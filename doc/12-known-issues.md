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
| 🟠 | Post `privacy` and user `blocked`/`blockedBy` are stored but never enforced on the server. | feeds, chat |

## Correctness

| Sev | Issue | Where |
|---|---|---|
| 🟡 | **A reaction removed right after it was added can stay in Mongo.** `addReactionToDB` and `removeReactionFromDB` for the same user and post are separate jobs in one queue with concurrency 10, so the remove can run first, find nothing, and the add then saves the reaction (and counts it). The Redis cache, which clients read first, is right; Mongo keeps a reaction the user removed. Fix idea: have the remove leave a marker (for example a `removedAt` on the reaction, or a short-lived tombstone) that a later add for the same reaction honours. BullMQ job ids only de-duplicate jobs, they don't order them. | [`reaction.service.ts`](../src/shared/services/db/reaction.service.ts) |

## Operations and developer experience

| Sev | Issue | Where |
|---|---|---|
| 🟠 | **No production deployment.** The AWS/Terraform setup was removed on 2026-12-20, and how to deploy is still to be decided. It will need MongoDB, Redis, an SMTP server and Openinary (`OPENINARY_URL`, `OPENINARY_PUBLIC_URL`, `OPENINARY_API_KEY`). Media uploaded to Cloudinary before the switch to Openinary was not migrated. Jobs left under the old Bull `bull:*` keys must be drained before the first BullMQ deploy (see [05-queues-and-workers.md](05-queues-and-workers.md)). | [10-configuration-and-deployment.md](10-configuration-and-deployment.md#103-deployment) |
| 🟠 | Redis is effectively a primary store, but there is no re-hydration from Mongo, so a production Redis needs persistence (AOF or RDB snapshots). | [04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model) |
| 🟡 | **`hpp` no longer protects the query string.** Express 5 recomputes `req.query` on every read, so hpp's rewrite of duplicated query parameters is lost (bodies are still protected). No handler reads `req.query` today; if one does, validate arrays there or set a custom `query parser`. | [`setupServer.ts`](../src/setupServer.ts) |

## Open: needs a design decision

Each of these needs a decision before it can be implemented, so here are the options and their trade-offs.

### Post privacy and block enforcement (🟠)

`privacy` and `blocked`/`blockedBy` are stored but no read path filters on them.

- Decide the rules first: the allowed `privacy` values (today any string; the Joi schemas and the model accept anything), who sees each, and whether blocking hides posts, comments, reactions, profiles, follows and chat in both directions.
- Then filter in the feed and profile reads (the cached feed is one shared ZSET, so filtering is per request against the viewer's following and blocked sets), and reject follow, chat and reaction writes between blocked users.

## Planned work

| Task | Notes |
|---|---|
| Drop the TypeScript 6 compatibility package | `tsc` (build and `typecheck`) is TypeScript 7.1 via the `@typescript/native` alias. The `typescript` dependency is still `@typescript/typescript6` because typescript-eslint (throws on TS ≥ 7; its tsgo backend is experimental), ts-jest (`<7`) and ts-node use the classic compiler API. Once they support the TS 7.1 API, make `typescript` plain `typescript@7` and drop the alias. ts-node → tsx and ts-jest → @swc/jest would remove two of the three earlier. |
| `npm audit` (29 findings, 2 high) | All transitive: swagger-stats (pulls old fastify/find-my-way, send, uuid; unmaintained since 2023; both high findings) and Jest/nodemon dev tooling (glob, minimatch). npm's suggested fixes are downgrades. Real fix: replace swagger-stats. |
| Kong gateway in front of the API | Not started. |
| Remove unused Docker volumes | `refchat_mongo-data`, `refchat_redis-data`, `refchat_mongodb-data`, `refchat_redis-cache`, `refchat_mailpit-data`, `refchat_openinary-data`, `refchat_openinary-public` and `refchat_openinary-cache` are no longer used (data now lives in `./.data/<service>`); remove them with `docker volume rm`. |

Note: npm 12 blocks install scripts by default. `allowScripts` in `package.json` allows `canvas` (prebuilt binary for the seeder) and denies the optional native add-ons `@parcel/watcher`, `msgpackr-extract` and `dtrace-provider`, which all have JS fallbacks.

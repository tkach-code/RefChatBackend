# 4. Redis cache

[← Data model](03-data-model.md) · [Index](README.md) · Next: [Queues & workers →](05-queues-and-workers.md)

Redis has three roles in this project:

1. **Application cache and primary hot store.** This page covers it. The code is in [`api/src/shared/services/redis/`](../api/src/shared/services/redis).
2. **BullMQ queue backend** (`bullmq:*` keys). See [05-queues-and-workers.md](05-queues-and-workers.md).
3. **Socket.IO adapter pub/sub.** See [06-realtime-sockets.md](06-realtime-sockets.md).

All three use the Redis server in `REDIS_HOST`, each in its own place:

| Database | Holds | Set by |
|---|---|---|
| 0 | Only the `README` hash, which says what each database holds (`HGETALL README`). Every API and worker process rewrites it at startup from its config ([`redis-readme.ts`](../api/src/shared/services/redis/redis-readme.ts)); a failed write is logged as a warning and startup goes on | fixed |
| 1 | The application cache: every key on this page, presence (`{presence}:*`) and the markers (`cache:complete`, `cache:rebuild:lock`) | `REDIS_CACHE_DB` |
| 2 | BullMQ queues (`bullmq:<queue>:*`) | `REDIS_QUEUE_DB` |
| none | Socket.IO adapter and emitter: pub/sub channels (`socket.io#*`) are server-wide, not part of a database | — |

[`config.redisUrl(db)`](../api/src/config.ts) adds the database to the `REDIS_HOST` URL (`redis://…:6379/1`), which therefore must not name one itself. On a host with only database 0 (Redis Cluster, some managed services) set both variables to 0: the `bullmq:` prefix keeps the queues apart from the cache, and the cache rebuild deletes only cache keys ([10-configuration-and-deployment.md §10.3](10-configuration-and-deployment.md#103-deployment)).

## 4.1 Cache classes

```mermaid
classDiagram
    class BaseCache {
        <<abstract>>
        +client: RedisClient
        +log: Logger
        #constructor(cacheName)
    }
    class RedisConnection { +connect() +close() }
    class PresenceCache {
        +addConnection(instanceId, socketId, userId)
        +removeConnection(instanceId, socketId)
        +getOnlineUsers()
        +heartbeat(instanceId, ttlSeconds)
        +sweepDeadInstances(instanceId)
        +removeInstance(instanceId, force)
    }
    class UserCache {
        +saveUserToCache(key, uId, user)
        +getUserFromCache(userId)
        +getUsersFromCache(start, end, excludedKey)
        +getRandomUsersFromCache(userId, excludedUsername)
        +updateSingleUserItemInCache(userId, prop, value)
        +getTotalUsersInCache()
    }
    class PostCache {
        +savePostToCache(data)
        +getFeedFromCache(keep, skip, limit, after)
        +getFeedStart(viewerId, kind, page, limit)
        +saveFeedEnds(viewerId, kind, firstPage, ends, reset)
        +getUserPostsFromCache(uId)
        +getTotalUserPostsInCache(uId)
        +updatePostInCache(postId, post)
        +deletePostFromCache(postId, userId)
    }
    class CommentCache {
        +savePostCommentToCache(postId, json)
        +getCommentsFromCache(postId)
        +getCommentsNamesFromCache(postId)
        +getSingleCommentFromCache(postId, commentId)
    }
    class ReactionCache {
        +savePostReactionToCache(postId, reaction, type)
        +removePostReactionFromCache(postId, username)
        +getReactionsFromCache(postId)
        +getSingleReactionByUsernameFromCache(postId, username)
    }
    class FollowerCache {
        +saveFollowerToCache(key, value)
        +removeFollowerFromCache(key, value)
        +updateFollowersCountInCache(userId, prop, delta)
        +getFollowersFromCache(key)
        +updateBlockedUserPropInCache(key, prop, value, type)
    }
    class MessageCache {
        +addChatListToCache(senderId, receiverId, conversationId)
        +addChatMessageToCache(conversationId, msg)
        +addChatUsersToCache(users)
        +removeChatUsersFromCache(users)
        +getUserConversationList(userId)
        +getChatMessagesFromCache(senderId, receiverId)
        +markMessageAsDeleted(senderId, receiverId, messageId, type)
        +updateChatMessages(senderId, receiverId)
        +updateMessageReaction(conversationId, messageId, reaction, senderName, type)
    }
    RedisConnection ..> BaseCache : connects the shared redisClient
    BaseCache <|-- PresenceCache
    BaseCache <|-- UserCache
    BaseCache <|-- PostCache
    BaseCache <|-- CommentCache
    BaseCache <|-- ReactionCache
    BaseCache <|-- FollowerCache
    BaseCache <|-- MessageCache
```

**Connection model.** Every cache class uses **one shared client** per process, `redisClient` in [`base.cache.ts`](../api/src/shared/services/redis/base.cache.ts) (database `REDIS_CACHE_DB`), however many instances are created (for example 13× `new UserCache()`). It is connected once at startup by [`redisConnection.connect()`](../api/src/shared/services/redis/redis.connection.ts) before the server listens, and closed on shutdown after the queues. While it reconnects, node-redis queues commands in memory. Cache methods never connect the client themselves. Other Redis connections: BullMQ's ioredis connections (about 30 per process) and the Socket.IO adapter's pub/sub pair. Every method wraps errors as `ServerError` (HTTP 503).

## 4.2 Key schema

```mermaid
flowchart LR
    subgraph users["Users"]
        UZ["ZSET user<br/>member=userId score=uId"]
        UH["HASH users:{userId}"]
    end
    subgraph posts["Posts"]
        PZ["ZSET post<br/>member=postId score=createdAt ms"]
        UPZ["ZSET userPosts:{uId}<br/>member=postId score=createdAt ms"]
        PH["HASH posts:{postId}"]
        CL["LIST comments:{postId}<br/>JSON comment, LPUSH"]
        RL["LIST reactions:{postId}<br/>JSON reaction, LPUSH"]
    end
    subgraph social["Social graph"]
        FL["LIST followers:{userId}<br/>userIds who follow userId"]
        FG["LIST following:{userId}<br/>userIds that userId follows"]
    end
    subgraph chat["Chat"]
        CHL["LIST chatList:{userId}<br/>JSON {receiverId, conversationId}"]
        ML["LIST messages:{conversationId}<br/>JSON message, RPUSH"]
        CU["LIST chatUsers<br/>JSON {userOne, userTwo}"]
    end
    UZ --> UH
    PZ --> PH
    PH -. commentsCount .- CL
    PH -. reactions .- RL
    UH -. postsCount .- PZ
    CHL --> ML
```

| Key | Type | Written by | Read by | Contents |
|---|---|---|---|---|
| `user` | ZSET | `saveUserToCache` (signup) | user lists, random suggestions, counts | member `userId`, score `uId` |
| `users:{userId}` | HASH | signup; profile, settings and image updates; follow counts; block lists; `postsCount` | nearly everything | All user + auth fields. `blocked`, `blockedBy`, `notifications` and `social` are JSON strings. Other values are stringified. `blocked`/`blockedBy` are changed only by a Lua script (atomic, no duplicates, skips a missing hash). |
| `post` | ZSET | `savePostToCache` | feed, counts | member `postId`, score = post `createdAt` in ms (feeds re-scored by `reindexPostFeed` have whole seconds) |
| `userPosts:{uId}` | ZSET | `savePostToCache` | one author's posts and count | member `postId`, score = post `createdAt` in ms |
| `post:feed:createdAt` | STRING | `reindexPostFeed`, the cache rebuild | `reindexPostFeed` | Marker: set once the feed was re-scored from `uId` to `createdAt` |
| `feedPages:{viewerId}:{kind}` | HASH, TTL 1 h | each feed page served (`saveFeedEnds`) | the next feed page (`getFeedStart`) | field page number, value JSON `{score, id}`: where that page, as served to the viewer, ended. `kind` is `all`, `images` or `videos`. Page 1 clears the hash ([§4.4](#44-pagination-and-ordering)) |
| `posts:{postId}` | HASH | create/update post; `commentsCount`; `reactions` | feed | Post fields, plus the author's `uId`. `reactions` is a JSON string. |
| `comments:{postId}` | LIST | `savePostCommentToCache` (LPUSH, newest first) | comments endpoints | JSON `ICommentDocument` |
| `reactions:{postId}` | LIST | `savePostReactionToCache` (LPUSH) | reaction endpoints | JSON `IReactionDocument`. Changed with `posts:{postId}.reactions` and `reactionVersions:{postId}` by one Lua script, so concurrent reactions don't lose counter changes. |
| `reactionVersions:{postId}` | HASH | each reaction change (same Lua script) | the reaction jobs, through the job data | field username, value the version of the user's last change (ms, never going back). The Mongo jobs apply a change only over an older one ([§5.4](05-queues-and-workers.md#54-worker-pattern)). Deleted with the post. |
| `followers:{userId}` | LIST | follow (LPUSH) / unfollow (LREM) | followers list, suggestions | follower userIds |
| `following:{userId}` | LIST | follow / unfollow | following list | followee userIds |
| `chatList:{userId}` | LIST | `addChatListToCache` (RPUSH, one per counterpart) | conversation list, message lookup | JSON `{receiverId, conversationId}` |
| `messages:{conversationId}` | LIST | `addChatMessageToCache` (RPUSH, chronological) | messages; updates use LSET by index | JSON `IMessageData` |
| `chatUsers` | LIST | add/remove chat users | — | JSON `IChatUsers` ("who has whose chat window open"); each change is sent only to the pair's two users |
| `users:inBlocks` | SET | block (`updateBlockedUserPropInCache`, in its Lua script) | `user online` broadcasts and `update post` events (`usersInBlocks`, `SMISMEMBER`) | ids of users who are or were in a block; never pruned |
| `cache:complete` | STRING | the cache rebuild ([`cache-rebuild.ts`](../api/src/shared/services/redis/cache-rebuild.ts)) | API startup, and every 15 s | Marker: the cache holds everything in Mongo (time of the last rebuild). Missing → rebuild ([§4.5](#45-consistency-model)) |
| `cache:rebuild:lock` | STRING, TTL 30 min | the cache rebuild | other API processes at startup | The process rebuilding the cache (`SET NX`); the others wait |
| `{presence}:online` | ZSET | `PresenceCache` (socket `setup` / `disconnect`, sweeps) | `user online` broadcasts | member `userId`, score = connected sockets across all processes; removed at 0 |
| `{presence}:instances` | SET | `PresenceCache.heartbeat` | sweeps | ids (`host:pid:uuid`) of the API processes tracking sockets |
| `{presence}:sockets:{instanceId}` | HASH | `PresenceCache` | sweeps | socketId → userId for the sockets one process counted |
| `{presence}:alive:{instanceId}` | STRING, TTL 30 s | `PresenceCache.heartbeat` (every 10 s) | sweeps | Heartbeat; when it expires the process is presumed dead |

## 4.3 Serialization rules

- Hash values are strings. Writers do `` `${value}` `` for scalars and `JSON.stringify` for objects and arrays.
- Readers run each field through [`Helpers.parseJson`](../api/src/shared/globals/helpers/helpers.ts). It returns the parsed value if the string is valid JSON and the raw string otherwise, so `"12"` becomes `12` and `"true"` becomes `true`. A user whose `work` is `"123"` gets back the number `123`.
- `updateSingleUserItemInCache` **always** `JSON.stringify`s the value. A string `"Acme"` is stored as `"\"Acme\""`, which `parseJson` turns back into `Acme`. Keep this in mind if you write to hashes directly.
- `createdAt` is stored as `Date#toString()` and turned back into a `Date` on read.

## 4.4 Pagination and ordering

Paged endpoints use `Helpers.page(page, PAGE_SIZE)`:

```ts
skip  = (page - 1) * PAGE_SIZE;  limit = PAGE_SIZE;   // Mongo: $skip / $limit
start = skip;  end = skip + PAGE_SIZE - 1;            // Redis: ZRANGE start end REV (end is inclusive)
```

Both paths return at most `PAGE_SIZE` items per page (10 posts, 12 users), and pages do not overlap. A feed page holds only the posts the viewer may see ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)), so it is not a fixed range of the shared `post` ZSET:

- **Where a page starts.** Each page served is remembered in `feedPages:{viewerId}:{kind}` as the position of its last post: its score and id. The next page starts right after that position. `getFeedStart` takes the deepest remembered page before the one asked for and counts the pages in between from there. With nothing remembered, it counts from the top. Page 1 clears what was remembered.
  - So a page costs about the same at any depth when the viewer scrolls.
  - New posts don't repeat the last posts of the previous page on the next one: page N continues the page N-1 the viewer saw. Refreshing page 1 brings the new posts in.
- **The walk.** `getFeedFromCache(keep, skip, limit, after)` finds the rank after the position (`ZCOUNT` above its score, plus the posts with the same score and a larger id). The position's own post may have been deleted since. From there it reads the feed newest first, in chunks: twice the posts still needed, doubling up to 100 per round trip.
  - Walking past a post reads only the fields `keep` needs (`HMGET` of `userId`, `privacy` and the image/video fields). Whole post hashes are read only for the page.
  - `keep` checks visibility, plus image or video for those feeds.
  - The walk also returns where every page it passed ended, so a jump to page N remembers pages 1 to N.
- **Mongo.** When the feed is not cached (`null`), the controller asks Mongo (`postService.getFeed`) with the same rule and the same position: `createdAt` below the position's, or equal with a smaller `_id`. Mongo sorts by `{createdAt: -1, _id: -1}`, with an index on those fields.
- **Same order in both.** The cache's order for posts with the same score is by member, descending, and post ids are 24 lowercase hex characters. That is the same order as `_id` in Mongo, so a position remembered from one store works in the other.

- The `post` ZSET is scored by the post's `createdAt` (ms), so `ZRANGE post … REV` is a newest-first feed, the same order as the Mongo fallback (`createdAt: -1`).
- Each author also has a `userPosts:{uId}` ZSET with the same scores. `getUserPostsFromCache(uId)` and `getTotalUserPostsInCache(uId)` read it.
- Until 2026-12-20 the feed was scored by the author's `uId`. At startup `reindexPostFeed` re-scores the cached posts once, builds the `userPosts:*` sets and sets `post:feed:createdAt`; it is idempotent, so several pm2 processes can run it at once.

## 4.5 Consistency model

- Redis is written **synchronously** during the request; Mongo is written **asynchronously** by workers.
- Reads trust a non-empty cache list, so a cache that lost data would serve only what was written after the loss. The marker key `cache:complete` says the cache is whole. [`cache-rebuild.ts`](../api/src/shared/services/redis/cache-rebuild.ts) handles a lost cache:
  - **At startup** an API process runs `ensureCacheComplete` after starting its workers and before it serves. With no marker (a new or flushed Redis), one process takes `cache:rebuild:lock` and the others wait for it. It waits up to 2 minutes for queued jobs to reach Mongo, deletes the cache keys (never `bullmq:*`, `{presence}:*` or the markers), and rebuilds them from Mongo in the formats of the cache classes (`userCacheFields`, `postCacheFields`). The rebuild covers users, the feed and posts, comments, reactions (not removal markers), follows, chat lists and messages, and `users:inBlocks`. It then sets the marker. Not rebuilt: `chatUsers` (open chat windows, only in Redis) and `reactionVersions:*` (a new change gets a newer version anyway). Counters come from the Mongo documents.
  - **While running**, each API process checks the marker every 15 s. If it is gone, the process shuts down outside development, and its restart rebuilds the cache; in development it logs an error. Writes made in those seconds can be missing from the rebuilt lists or appear twice there until the next rebuild.
  - To rebuild on purpose, delete `cache:complete` and restart the API.
- The rebuild cannot bring back queued jobs that Redis lost, and an evicting Redis drops keys without notice. So Redis must persist its data (AOF or RDB snapshots) and use `maxmemory-policy noeviction`. At startup `checkRedisPersistence` ([`redis-persistence.ts`](../api/src/shared/services/redis/redis-persistence.ts)) reads `INFO` and `CONFIG GET save`, and refuses to start when neither is on or keys are evicted. When `CONFIG` is not allowed (many managed services), AOF must show in `INFO`, or `REDIS_PERSISTENCE_CHECK=warn` turns the refusal into a warning ([10-configuration-and-deployment.md §10.1](10-configuration-and-deployment.md#101-environment-variables)). In development it only warns.
- Counters (`postsCount`, `followersCount`, `commentsCount`, `reactions`) are maintained separately in Redis and Mongo and can drift.
- Reaction counters are computed on the server in both stores: Redis adjusts the stored counts by the user's old and new reaction, Mongo uses `$inc` with the type found in the `Reaction` collection.

## 4.6 Inspecting the cache locally

Use Redis Commander (`make up-tools`, http://localhost:8082), which lists the databases as three connections, `info` (0), `cache` (1) and `queues` (2), or `redis-cli` with `-n` for the database:

```bash
redis-cli -n 0 HGETALL README
redis-cli -n 1 ZRANGE post 0 -1 WITHSCORES
redis-cli -n 1 HGETALL users:<userId>
redis-cli -n 1 LRANGE messages:<conversationId> 0 -1
```

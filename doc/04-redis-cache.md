# 4. Redis cache

[← Data model](03-data-model.md) · [Index](README.md) · Next: [Queues & workers →](05-queues-and-workers.md)

Redis has three roles in this project:

1. **Application cache and primary hot store.** This page covers it. The code is in [`src/shared/services/redis/`](../src/shared/services/redis).
2. **BullMQ queue backend** (`bullmq:*` keys). See [05-queues-and-workers.md](05-queues-and-workers.md).
3. **Socket.IO adapter pub/sub.** See [06-realtime-sockets.md](06-realtime-sockets.md).

All three use the same `REDIS_HOST` URL.

## 4.1 Cache classes

```mermaid
classDiagram
    class BaseCache {
        <<abstract>>
        +client: RedisClient
        +log: Logger
        #constructor(cacheName)
    }
    class RedisConnection { +connect() }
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
        +getPostsFromCache(key, start, end)
        +getPostsWithImagesFromCache(...)
        +getPostsWithVideosFromCache(...)
        +getUserPostsFromCache(key, uId)
        +getTotalPostsInCache()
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
        +savePostReactionToCache(postId, reaction, postReactions, type, previous)
        +removePostReactionFromCache(postId, username, postReactions)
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
    BaseCache <|-- RedisConnection
    BaseCache <|-- UserCache
    BaseCache <|-- PostCache
    BaseCache <|-- CommentCache
    BaseCache <|-- ReactionCache
    BaseCache <|-- FollowerCache
    BaseCache <|-- MessageCache
```

**Connection model.** [`BaseCache`](../src/shared/services/redis/base.cache.ts) creates its **own** `createClient({ url: REDIS_HOST })` per instance. Every method starts with `if (!this.client.isOpen) await this.client.connect()`, so connections open lazily. Many modules create their own instances, for example 13× `new UserCache()` across the source tree. Each process therefore opens a few dozen Redis connections. Every method wraps errors as `ServerError` (HTTP 503).

## 4.2 Key schema

```mermaid
flowchart LR
    subgraph users["Users"]
        UZ["ZSET user<br/>member=userId score=uId"]
        UH["HASH users:{userId}"]
    end
    subgraph posts["Posts"]
        PZ["ZSET post<br/>member=postId score=author uId"]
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
| `users:{userId}` | HASH | signup; profile, settings and image updates; follow counts; block lists; `postsCount` | nearly everything | All user + auth fields. `blocked`, `blockedBy`, `notifications` and `social` are JSON strings. Other values are stringified. |
| `post` | ZSET | `savePostToCache` | feed, user posts, counts | member `postId`, **score = author's `uId`** |
| `posts:{postId}` | HASH | create/update post; `commentsCount`; `reactions` | feed | Post fields. `reactions` is a JSON string. |
| `comments:{postId}` | LIST | `savePostCommentToCache` (LPUSH, newest first) | comments endpoints | JSON `ICommentDocument` |
| `reactions:{postId}` | LIST | `savePostReactionToCache` (LPUSH) | reaction endpoints | JSON `IReactionDocument` |
| `followers:{userId}` | LIST | follow (LPUSH) / unfollow (LREM) | followers list, suggestions | follower userIds |
| `following:{userId}` | LIST | follow / unfollow | following list | followee userIds |
| `chatList:{userId}` | LIST | `addChatListToCache` (RPUSH, one per counterpart) | conversation list, message lookup | JSON `{receiverId, conversationId}` |
| `messages:{conversationId}` | LIST | `addChatMessageToCache` (RPUSH, chronological) | messages; updates use LSET by index | JSON `IMessageData` |
| `chatUsers` | LIST | add/remove chat users | — | JSON `IChatUsers` ("who has whose chat window open") |

## 4.3 Serialization rules

- Hash values are strings. Writers do `` `${value}` `` for scalars and `JSON.stringify` for objects and arrays.
- Readers run each field through [`Helpers.parseJson`](../src/shared/globals/helpers/helpers.ts). It returns the parsed value if the string is valid JSON and the raw string otherwise, so `"12"` becomes `12` and `"true"` becomes `true`. A user whose `work` is `"123"` gets back the number `123`.
- `updateSingleUserItemInCache` **always** `JSON.stringify`s the value. A string `"Acme"` is stored as `"\"Acme\""`, which `parseJson` turns back into `Acme`. Keep this in mind if you write to hashes directly.
- `createdAt` is stored as `Date#toString()` and turned back into a `Date` on read.

## 4.4 Pagination and ordering

Paged endpoints use `Helpers.page(page, PAGE_SIZE)`:

```ts
skip  = (page - 1) * PAGE_SIZE;  limit = PAGE_SIZE;   // Mongo: $skip / $limit
start = skip;  end = skip + PAGE_SIZE - 1;            // Redis: ZRANGE start end REV (end is inclusive)
```

Both paths return at most `PAGE_SIZE` items per page (10 posts, 12 users), and pages do not overlap. The image and video feeds filter the cached page after reading it, so they can return fewer.

- **Ordering of the `post` ZSET is by score = author `uId`**, then by member (`postId`, an ObjectId, roughly time-ordered) for equal scores. `REV` therefore gives "posts grouped by author (highest uId first), newest first within an author". It does **not** give a global chronological feed. The Mongo fallback sorts by `createdAt: -1`, so the two paths order posts differently.
- `getUserPostsFromCache('post', uId)` uses `ZRANGE … BY SCORE` with `uId` as both bounds to get one author's posts.

## 4.5 Consistency model

- Redis is written **synchronously** during the request; Mongo is written **asynchronously** by workers.
- Redis is **never re-filled** from Mongo. After a Redis flush, reads fall back to Mongo, but writes such as new comments go only into fresh Redis lists. Endpoints that return a cache hit when the list is non-empty will then show only the new items. Treat Redis data as durable. ElastiCache in production has no persistence configured in Terraform.
- Counters (`postsCount`, `followersCount`, `commentsCount`, `reactions`) are maintained separately in Redis and Mongo and can drift.
- **Reaction counters come from the client.** `postReactions` (the full `IReactions` object) is sent by the client and stored as-is in `posts:{postId}.reactions`. Mongo instead uses `$inc`.

## 4.6 Inspecting the cache locally

Use [redis-commander](https://www.npmjs.com/package/redis-commander) (suggested in the project README) or `redis-cli`:

```bash
redis-cli ZRANGE post 0 -1 WITHSCORES
redis-cli HGETALL users:<userId>
redis-cli LRANGE messages:<conversationId> 0 -1
```

# Feature: Followers and blocking

[Index](../README.md) · [API reference](../07-api-reference.md#followers-and-blocking) · Source: [`src/features/followers`](../../src/features/followers)

| Part | Files |
|---|---|
| Routes | [`followerRoutes.ts`](../../src/features/followers/routes/followerRoutes.ts) |
| Controllers | [`follower-user.ts`](../../src/features/followers/controllers/follower-user.ts), [`unfollow-user.ts`](../../src/features/followers/controllers/unfollow-user.ts), [`get-followers.ts`](../../src/features/followers/controllers/get-followers.ts), [`block-user.ts`](../../src/features/followers/controllers/block-user.ts) |
| Model | [`follower.schema.ts`](../../src/features/followers/models/follower.schema.ts) |
| Interfaces | [`follower.interface.ts`](../../src/features/followers/interfaces/follower.interface.ts) (`IFollowerData`, `IFollowerJobData`, `IBlockedUserJobData`, `IFollowers`) |
| Services | [`follower.service.ts`](../../src/shared/services/db/follower.service.ts), [`block-user.service.ts`](../../src/shared/services/db/block-user.service.ts), [`follower.cache.ts`](../../src/shared/services/redis/follower.cache.ts) |
| Queues/workers | [`follower.queue.ts`](../../src/shared/services/queues/follower.queue.ts), [`blocked.queue.ts`](../../src/shared/services/queues/blocked.queue.ts), [`follower.worker.ts`](../../src/shared/workers/follower.worker.ts), [`blocked.worker.ts`](../../src/shared/workers/blocked.worker.ts) |
| Socket | [`sockets/follower.ts`](../../src/shared/sockets/follower.ts) |

## Terminology (read carefully)

A `Follower` document `{ followerId, followeeId }` means **followerId follows followeeId**. The route parameter names are inconsistent with this:

| Route | Param meaning |
|---|---|
| `PUT /user/follow/:followerId` | `followerId` is the user **being followed** (the followee). The current user is the follower. |
| `PUT /user/unfollow/:followeeId/:followerId` | `followeeId` = user being unfollowed, `followerId` = current user |
| `PUT /user/block/:followerId`, `/unblock/:followerId` | the user being blocked or unblocked |

Redis lists: `following:{A}` holds the users A follows, and `followers:{B}` holds the users who follow B.

## Follow

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (me)
    participant A as Add.follower
    participant FC as FollowerCache
    participant UC as UserCache
    participant IO as socketIOFollowerObject
    participant FQ as followerQueue
    participant FS as followerService
    C->>A: PUT /user/follow/:followeeId
    A->>FC: HINCRBY users:{followee}.followersCount +1, users:{me}.followingCount +1
    A->>UC: get followee + me from cache
    A->>IO: emit('add follower', followeeData)
    A->>FC: LPUSH following:{me} followee, LPUSH followers:{followee} me
    A->>FQ: addFollowerToDB {keyOne: me, keyTwo: followee, username, followerDocumentId}
    A-->>C: 200
    FQ->>FS: Follower.create + User bulkWrite $inc counts
    opt followee.notifications.follows
        FS-->>C: 'insert notification' (type 'follows') + 'followersEmail'
    end
```

There is no check for an existing follow, so following twice duplicates list entries and counts.

## Unfollow

The cache does `LREM` on both lists and `HINCRBY -1` on both counters. The queued `removeFollowerFromDB` runs `deleteOne` + `$inc -1`. Clients emit the socket event `unfollow user`, which is rebroadcast as `remove follower`.

## Lists

`GET /user/following` and `GET /user/followers/:userId` read the Redis list of ids and expand each one through `userCache.getUserFromCache` (skipping ids whose user hash is missing) into `IFollowerData` (`_id`, `username`, `avatarColor`, `postCount`, `followersCount`, `followingCount`, `profilePicture`, `uId`, `userProfile`). The DB fallback runs an aggregate on `Follower` with `$lookup` to `User` and `Auth`.

## Block / unblock

- Cache: `updateBlockedUserPropInCache` updates the JSON arrays `users:{me}.blocked` and `users:{other}.blockedBy`. The controller does **not await** this.
- Queue `blockedUsers`: both job names are handled by `blockedUserWorker.addBlockedUserToDB`, which branches on `type`. `blockUserService` uses `UserModel.bulkWrite` with `$push`, guarded by `$ne`, to block, and `$pull` to unblock.
- Real-time: clients emit `block user` / `unblock user`, which are rebroadcast as `blocked user id` / `unblocked user id`.
- **Blocking is only recorded.** Nothing on the server filters posts, chat or follows by `blocked` or `blockedBy`. Clients are expected to enforce it.

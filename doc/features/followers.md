# Feature: Followers and blocking

[Index](../README.md) · [API reference](../07-api-reference.md#followers-and-blocking) · Source: [`api/src/features/followers`](../../api/src/features/followers)

| Part | Files |
|---|---|
| Routes | [`followerRoutes.ts`](../../api/src/features/followers/routes/followerRoutes.ts) |
| Controllers | [`follower-user.ts`](../../api/src/features/followers/controllers/follower-user.ts), [`unfollow-user.ts`](../../api/src/features/followers/controllers/unfollow-user.ts), [`get-followers.ts`](../../api/src/features/followers/controllers/get-followers.ts), [`block-user.ts`](../../api/src/features/followers/controllers/block-user.ts) |
| Model | [`follower.schema.ts`](../../api/src/features/followers/models/follower.schema.ts) |
| Interfaces | [`follower.interface.ts`](../../api/src/features/followers/interfaces/follower.interface.ts) (`IFollowerData`, `IFollowerJobData`, `IBlockedUserJobData`, `IFollowers`) |
| Services | [`follower.service.ts`](../../api/src/shared/services/db/follower.service.ts), [`block-user.service.ts`](../../api/src/shared/services/db/block-user.service.ts), [`follower.cache.ts`](../../api/src/shared/services/redis/follower.cache.ts) |
| Queues/workers | [`follower.queue.ts`](../../api/src/shared/services/queues/follower.queue.ts), [`follower.worker.ts`](../../api/src/shared/workers/follower.worker.ts) |
| Socket | [`sockets/follower.ts`](../../api/src/shared/sockets/follower.ts) |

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
    A->>IO: emit('add follower', followeeData) to all but users across a block with the followee
    A->>FC: LPUSH following:{me} followee, LPUSH followers:{followee} me
    A->>FQ: addFollowerToDB {keyOne: me, keyTwo: followee, username, followerDocumentId}
    A-->>C: 200
    FQ->>FS: Follower.create + User bulkWrite $inc counts
    opt followee.notifications.follows
        FS-->>C: 'insert notification' (type 'follows') + 'followersEmail'
    end
```

Following a user you already follow, yourself, or a user across a block is refused (400, 400, 404).

## Unfollow

The follower is always the current user (the `:followerId` segment is ignored). `removeFollow(follower, followee)` in [`unfollow-user.ts`](../../api/src/features/followers/controllers/unfollow-user.ts) runs `followerCache.removeFollowInCache`, a Lua script that does `LREM` on both lists and lowers both counters only if the follow was there. It then queues `removeFollowerFromDB`, which lowers the Mongo counts only when it deleted the document. Both are safe to repeat, and block uses the same function. Clients emit the socket event `unfollow user`, which is rebroadcast as `remove follower`.

## Lists

`GET /user/following` and `GET /user/followers/:userId` read the Redis list of ids and expand each one through `userCache.getUserFromCache` (skipping ids whose user hash is missing) into `IFollowerData` (`_id`, `username`, `avatarColor`, `postCount`, `followersCount`, `followingCount`, `profilePicture`, `uId`, `userProfile`, the public view of the user: see [12.4](../12-privacy-and-blocking.md#124-what-users-see-of-each-other)). The DB fallback runs an aggregate on `Follower` with `$lookup` to `User` and `Auth`.

## Block / unblock

- `:followerId` must be a valid id and not yourself (400).
- Cache: `updateBlockedUserPropInCache` updates the JSON arrays `users:{me}.blocked` and `users:{other}.blockedBy` with a Lua script: atomic, no duplicates, and nothing for a user hash that is not cached.
- A block ends the follows between the two users in both directions (`removeFollow` twice).
- Mongo is written in the request, before the cache, with no queue: `blockUserService` uses `UserModel.bulkWrite` with `$push`, guarded by `$ne`, to block, and `$pull` to unblock. Mongo is where `hiddenUserIds` looks for a user whose Redis hash is missing, so the block holds at once for every user, and quick block/unblock toggles reach Mongo in order. If the write fails the request fails and the cache is left as it was.
- Real-time: clients emit `block user` / `unblock user`, which are relayed as `blocked user id` / `unblocked user id` to the blocker's own sockets only. The blocked user is not told. The server sends both users a fresh `user online` list and notification list (`insert notification`), leaving out each other while the block lasts.
- **The server enforces blocks both ways**: profiles, posts, comments, reactions, follows and chat. See [12-privacy-and-blocking.md](../12-privacy-and-blocking.md).

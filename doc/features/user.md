# Feature: User

[Index](../README.md) · [API reference](../07-api-reference.md#user) · Source: [`api/src/features/user`](../../api/src/features/user)

| Part | Files |
|---|---|
| Routes | [`userRoutes.ts`](../../api/src/features/user/routes/userRoutes.ts), [`healthRoutes.ts`](../../api/src/features/user/routes/healthRoutes.ts) (mounted at root, no auth) |
| Controllers | [`get-profile.ts`](../../api/src/features/user/controllers/get-profile.ts), [`search-user.ts`](../../api/src/features/user/controllers/search-user.ts), [`change-password.ts`](../../api/src/features/user/controllers/change-password.ts), [`update-basic-info.ts`](../../api/src/features/user/controllers/update-basic-info.ts), [`update-settings.ts`](../../api/src/features/user/controllers/update-settings.ts) |
| Schemes | [`info.ts`](../../api/src/features/user/schemes/info.ts) (`basicInfoSchema`, `socialLinksSchema`, `changePasswordSchema`, `notificationSettingsSchema`) |
| Model | [`user.schema.ts`](../../api/src/features/user/models/user.schema.ts) |
| Interfaces | [`user.interface.ts`](../../api/src/features/user/interfaces/user.interface.ts) (`IUserDocument`, `IBasicInfo`, `ISocialLinks`, `INotificationSettings`, `IEmailJob`, `IUserJob`, `ISearchUser`, `ISocketData`) |
| Services | [`user.service.ts`](../../api/src/shared/services/db/user.service.ts), [`user.cache.ts`](../../api/src/shared/services/redis/user.cache.ts), [`user.queue.ts`](../../api/src/shared/services/queues/user.queue.ts), [`user.worker.ts`](../../api/src/shared/workers/user.worker.ts) |
| Socket | [`sockets/user.ts`](../../api/src/shared/sockets/user.ts) (presence, block relays) |

## Reads

| Endpoint | Cache path | DB fallback |
|---|---|---|
| `GET /user/all/:page` (12/page) | `ZRANGE user … REV` of the list without the viewer and the users in a block with them (the start moves past those ranked before it, `ZREVRANK`) → `HGETALL users:*`; total = `ZCARD user` minus those in the list. Order: by the random `uId`, fixed but not by age | `getAllUsers` aggregate with `_id: { $nin }` (`$lookup` Auth), newest first; total = `countDocuments` with the same `$nin` |
| … followers part of the same response | `followers:{me}` list → user hashes | `followerService.getFollowerData` |
| `GET /user/profile`, `/user/profile/:userId` | `HGETALL users:{id}` | `getUserById` |
| `GET /user/profile/posts/:username/:userId/:uId` | user hash + `ZRANGE userPosts:{uId} REV`, then only the posts the current user may see | `getPosts({ username })`, limit 100, same filter |
| `GET /user/profile/user/suggestions` | shuffle all `user` members, take 10, drop those in `followers:{me}` and self | `$sample` 10, drop already-followed |
| `GET /user/profile/search/:query` | — | regex (escaped, case-insensitive) on `Auth.username` + `$lookup` User |

Users across a block with the current user are left out of all, suggestions and search, and their profiles answer 404 ([12-privacy-and-blocking.md](../12-privacy-and-blocking.md)). `/user/all` leaves them out before paging, so every page but the last holds 12 and `totalUsers` counts only the users the viewer may see.

Every other user in these responses is `publicUser(user)`: no email, block lists or notification settings. `GET /user/profile` (and `/user/profile/:userId` with your own id) returns `ownUser(user)`, which drops only `blockedBy`. See [12.4](../12-privacy-and-blocking.md#124-what-users-see-of-each-other).

`getUserFromCache` returns a parsed object (see [Redis serialization](../04-redis-cache.md#43-serialization-rules)), or `null` when the `users:<id>` hash does not exist (`HGETALL` of a missing key is `{}`). Callers fall back to `userService.getUserById` on `null`; follower lists skip ids whose hash is gone.

## Writes

```mermaid
sequenceDiagram
    participant C as Client
    participant E as Edit / UpdateSettings
    participant UC as UserCache
    participant UQ as userQueue
    participant W as userWorker → userService
    C->>E: PUT /user/profile/basic-info {quote, work, school, location}
    loop each body key
        E->>UC: updateSingleUserItemInCache(userId, key, value) (HSET)
    end
    E->>UQ: updateBasicInfoInDB {key: userId, value: body}
    E-->>C: 200
    UQ->>W: updateUserInfo → UserModel.updateOne $set
```

- **Social links** (`PUT /social-links`) → the hash field `social` holds the whole object → job `updateSocialLinksInDB`.
- **Notification settings** (`PUT /settings`) → the hash field `notifications` → job `updateNotificationSettings`. These flags are read **from Redis** by comment, reaction, follow and chat code to decide whether to notify or send email.
- **Change password** (`PUT /change-password`) does not use a queue. It checks the current password, hashes the new one with `hashPassword`, calls `userService.updatePassword(username, hash)` (not awaited) and queues a `changePassword` email.

## Health routes

`healthRoutes` lives in this feature but is mounted at the root, without auth, in [`routes.ts`](../../api/src/routes.ts). The routes are `/health` and `/env`. Both methods add routes to **one shared router**, which `routes.ts` then mounts twice.

## Presence (socket)

`setup` → the socket is counted in the Redis presence set (shared by all processes) + `user online` broadcast (users in a block get their own list, see [13](../12-privacy-and-blocking.md)). See [real-time](../06-realtime-sockets.md#64-events-client--server).

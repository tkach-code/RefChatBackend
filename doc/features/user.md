# Feature: User

[Index](../README.md) · [API reference](../07-api-reference.md#user) · Source: [`src/features/user`](../../src/features/user)

| Part | Files |
|---|---|
| Routes | [`userRoutes.ts`](../../src/features/user/routes/userRoutes.ts), [`healthRoutes.ts`](../../src/features/user/routes/healthRoutes.ts) (mounted at root, no auth) |
| Controllers | [`get-profile.ts`](../../src/features/user/controllers/get-profile.ts), [`search-user.ts`](../../src/features/user/controllers/search-user.ts), [`change-password.ts`](../../src/features/user/controllers/change-password.ts), [`update-basic-info.ts`](../../src/features/user/controllers/update-basic-info.ts), [`update-settings.ts`](../../src/features/user/controllers/update-settings.ts) |
| Schemes | [`info.ts`](../../src/features/user/schemes/info.ts) (`basicInfoSchema`, `socialLinksSchema`, `changePasswordSchema`, `notificationSettingsSchema`) |
| Model | [`user.schema.ts`](../../src/features/user/models/user.schema.ts) |
| Interfaces | [`user.interface.ts`](../../src/features/user/interfaces/user.interface.ts) (`IUserDocument`, `IBasicInfo`, `ISocialLinks`, `INotificationSettings`, `IEmailJob`, `IUserJob`, `ISearchUser`, `ILogin`, `ISocketData`) |
| Services | [`user.service.ts`](../../src/shared/services/db/user.service.ts), [`user.cache.ts`](../../src/shared/services/redis/user.cache.ts), [`user.queue.ts`](../../src/shared/services/queues/user.queue.ts), [`user.worker.ts`](../../src/shared/workers/user.worker.ts) |
| Socket | [`sockets/user.ts`](../../src/shared/sockets/user.ts) (presence, block relays) |

## Reads

| Endpoint | Cache path | DB fallback |
|---|---|---|
| `GET /user/all/:page` (12/page) | `ZRANGE user newSkip limit REV` excluding self → `HGETALL users:*`; total = `ZCARD user` | `getAllUsers` aggregate (`$lookup` Auth); total = `countDocuments` |
| … followers part of the same response | `followers:{me}` list → user hashes | `followerService.getFollowerData` |
| `GET /user/profile`, `/user/profile/:userId` | `HGETALL users:{id}` | `getUserById` |
| `GET /user/profile/posts/:username/:userId/:uId` | user hash + `ZRANGE post uId uId BYSCORE` | `getPosts({ username })`, limit 100 |
| `GET /user/profile/user/suggestions` | shuffle all `user` members, take 10, drop those in `followers:{me}` and self | `$sample` 10, drop already-followed |
| `GET /user/profile/search/:query` | — | regex (escaped, case-insensitive) on `Auth.username` + `$lookup` User |

`getUserFromCache` returns a parsed object (see [Redis serialization](../04-redis-cache.md#43-serialization-rules)). For an unknown id it returns an object with empty or garbage fields, **not** `null`. `HGETALL` of a missing key is `{}`, which is still truthy, so cache-or-DB checks written as `cachedUser ? … : …` never fall back to the DB.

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

`healthRoutes` lives in this feature but is mounted at the root, without auth, in [`routes.ts`](../../src/routes.ts). The routes are `/health`, `/env`, `/instance` and `/fibo/:num`. All four methods add routes to **one shared router**, which `routes.ts` then mounts four times.

## Presence (socket)

`setup {userId}` → `connectedUsersMap` + `user online` broadcast. See [real-time](../06-realtime-sockets.md#64-events-client--server).

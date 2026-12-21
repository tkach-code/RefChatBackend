# 6. Real-time (Socket.IO)

[← Queues & workers](05-queues-and-workers.md) · [Index](README.md) · Next: [API reference →](07-api-reference.md)

## 6.1 Setup

In [`setupServer.ts`](../api/src/setupServer.ts):

- `new Server(httpServer, { cors: { origin: CLIENT_URL, credentials: true } })`.
- `@socket.io/redis-adapter` with a pub client and a sub client, so `io.emit` reaches clients connected to **any** process or instance. Its `socket.io#*` channels are server-wide Redis pub/sub, so they are in none of the databases ([04-redis-cache.md](04-redis-cache.md)); the pair connects with plain `REDIS_HOST`.
- Clients connect through the Kong gateway (`http://localhost:3014/socket.io/`, both transports (the web app uses WebSocket only), its own rate limit of 600 requests a minute per IP: [13-api-gateway.md](13-api-gateway.md#132-routes)).
- `socketIOConnections(io)` creates the six handlers in [`api/src/shared/sockets/`](../api/src/shared/sockets) and calls `listen()` on each.

### Authentication

Every connection is authenticated during the handshake by [`socketAuth`](../api/src/shared/sockets/auth.ts) (`io.use`). The JWT is read from:

1. `auth.token` in the client options: `io(URL, { auth: { token } })` (the token is in the signin, signup and `/currentuser` responses), or
2. the `session` cookie, the same one the HTTP API uses. The cookie-session middleware also runs on the handshake request (`io.engine.use`), so a client connecting with `withCredentials: true` needs nothing else.

A missing, invalid or expired token rejects the connection with a `connect_error` (`Not authorized: …`). On success the payload is in `socket.data.user` (read it with `socketUser(socket)`), and the socket joins the room `user:<userId>` (`userRoom(userId)`).

## 6.2 Emitter objects

Each handler module **exports a module-level reference to the `Server`**. Controllers and services import it and call `emit` directly:

| Export | Module | Used by |
|---|---|---|
| `socketIOPostObject` | [`sockets/post.ts`](../api/src/shared/sockets/post.ts) | post controllers |
| `socketIOFollowerObject` | [`sockets/follower.ts`](../api/src/shared/sockets/follower.ts) | follower-user controller |
| `socketIOUserObject`, `stopPresence` | [`sockets/user.ts`](../api/src/shared/sockets/user.ts) | online presence; `stopPresence` on shutdown |
| `socketIOChatObject`, `chatRooms` | [`sockets/chat.ts`](../api/src/shared/sockets/chat.ts) | chat controllers |
| `socketIOImageObject` | [`sockets/image.ts`](../api/src/shared/sockets/image.ts) | image controllers |
| `socketIONotificationObject` | [`sockets/notification.ts`](../api/src/shared/sockets/notification.ts) | notification controllers; comment, reaction and follower **services** |

These are all the same `io` instance under different names. The references are assigned when the server starts; before that they are `undefined`. This is why tests set them the same way, with an unconnected server: `new SocketIOPostHandler(new Server())`, or `new SocketIOImageHandler().listen(new Server())` for image and notification (see [09-testing.md](09-testing.md)).

## 6.3 Events: server → client

Private events go only to the rooms of the users involved: `io.to(userRoom(id))` (one user) or `io.to(chatRooms(senderId, receiverId))` (both people in a conversation). Post events go to the post's audience ([12-privacy-and-blocking.md](12-privacy-and-blocking.md): `emitToAudience`). Events about a user (`update user`, `add follower`, `remove follower`, `delete image`) go to everyone except users in a block with that user, and users in a block get their own `user online` list. Nothing is sent with a plain `io.emit` to every socket except `user online` when nobody online is in a block. Each socket joins `user:<userId>` on connect (see [Authentication](#authentication)), so a user with several tabs open gets the event in each of them.

| Event | Payload | Delivered to | Emitted from |
|---|---|---|---|
| `add post` | `IPostDocument` | who may see the post (author; followers for `Followers`; everyone but users in a block with the author for `Public`) | [create-post](../api/src/features/post/controllers/create-post.ts) |
| `update post` | `IPostDocument`, `'posts'` | who may see the post. Online viewers who are or were in a block get their own copy, with `commentsCount` and `reactions` leaving out the users they hide ([12.2](12-privacy-and-blocking.md#122-how-it-works)). Everyone else gets `delete post` with its id, so a post that became less visible disappears | [update-post](../api/src/features/post/controllers/update-post.ts) |
| `delete post` | `postId` | everyone | [delete-post](../api/src/features/post/controllers/delete-post.ts) |
| `update like` | `IReactionDocument` | who may see the post, minus users in a block with the sender | relay of client `reaction` (dropped if the sender may not see the post) |
| `update comment` | `ICommentDocument` | as `update like` | relay of client `comment` |
| `add follower` | `IFollowerData` (the followee; `userProfile` is the public view) | everyone except users in a block with the followee | [follower-user](../api/src/features/followers/controllers/follower-user.ts) |
| `remove follower` | `{ userId }` (only the id is passed on) | everyone except users in a block with the sender or with `userId` | relay of client `unfollow user` |
| `user online` | `string[]` of user ids online in **any** process | everyone; a user who is or was in a block gets their own list without the users hidden from them | on `setup` / `disconnect`, when a dead process's sockets are swept, and to the two users right after a block or unblock |
| `blocked user id` / `unblocked user id` | `ISocketData { blockedUser, blockedBy }` | `blockedBy` only (the blocker's other tabs); the blocked user is not told | relays of `block user` / `unblock user` |
| `update user` | the user, or `{ bgImageId, bgImageVersion, userId: user }` | the user's own sockets get `ownUser`; everyone else except users in a block with the user gets `publicUser` ([12.4](12-privacy-and-blocking.md#124-what-users-see-of-each-other)) | [add-image](../api/src/features/images/controllers/add-image.ts) |
| `delete image` | image id | everyone except users in a block with the owner | [delete-image](../api/src/features/images/controllers/delete-image.ts) |
| `insert notification` | `INotificationDocument[]`, `{ userTo }` | `userTo` | comment, reaction and follower services; also both users after a block or unblock. The list is the whole list without senders in a block with `userTo`, so clients replace theirs |
| `update notification` | `notificationId` | the recipient | [update-notification](../api/src/features/notifications/controllers/update-notification.ts) |
| `delete notification` | `notificationId` | the recipient | [delete-notification](../api/src/features/notifications/controllers/delete-notification.ts) |
| `message received` | `IMessageData` | sender and receiver | [add-chat-message](../api/src/features/chat/controllers/add-chat-message.ts) |
| `chat list` | `IMessageData` | sender and receiver | add, mark-as-read and delete message controllers |
| `message read` | `IMessageData` | sender and receiver | [update-chat-message](../api/src/features/chat/controllers/update-chat-message.ts) (mark-as-read) |
| `message deleted` | `IMessageData` | sender and receiver | [delete-chat-message](../api/src/features/chat/controllers/delete-chat-message.ts) |
| `message reaction` | `IMessageData` | sender and receiver | [add-message-reaction](../api/src/features/chat/controllers/add-message-reaction.ts) |
| `add chat users` | `IChatUsers[]` (usernames): the pairs that include the receiver | the two users of the pair | add chat users |
| `remove chat users` | as `add chat users` | the two users of the pair; not the other user across a block | remove chat users |

## 6.4 Events: client → server

| Event | Payload | Handler | Effect |
|---|---|---|---|
| `setup` | ignored (was `{ userId }`) | `SocketIOUserHandler` | count this socket for the **authenticated** user in Redis (once per socket), broadcast `user online` |
| `disconnect` | — | `SocketIOUserHandler` | if the socket sent `setup`, uncount it, broadcast `user online` |
| `block user` / `unblock user` | `ISocketData` | `SocketIOUserHandler` | relayed as `blocked user id` / `unblocked user id` to the sender's own sockets only; ignored unless `blockedBy` is the sender |
| `reaction` | `IReactionDocument` (needs `postId`) | `SocketIOPostHandler` | relayed as `update like` to the post's audience |
| `comment` | `ICommentDocument` (needs `postId`) | `SocketIOPostHandler` | relayed as `update comment` to the post's audience |
| `unfollow user` | `IFollowers` | `SocketIOFollowerHandler` | relayed as `remove follower` (see above); dropped when `userId` is not an id or is across a block from the sender |

## 6.5 Flow example: online presence

```mermaid
sequenceDiagram
    participant A as Client A
    participant P1 as Process 1
    participant R as Redis adapter
    participant P2 as Process 2
    participant B as Client B
    A->>P1: connect + emit('setup')
    P1->>R: addConnection: HSETNX {presence}:sockets:P1 socket A, ZINCRBY {presence}:online A +1 (Lua)
    P1->>R: ZRANGE {presence}:online 1 +inf BYSCORE → [A, B]
    P1->>R: io.emit('user online', [A, B]) via the adapter
    R->>P2: fan-out
    P1-->>A: user online [A, B]
    P2-->>B: user online [A, B]
```

Presence is kept in Redis by [`PresenceCache`](../api/src/shared/services/redis/presence.cache.ts), so every process broadcasts the same list (keys in [04-redis-cache.md](04-redis-cache.md#42-key-schema)):

- A user is online while at least one of their sockets has sent `setup`, in any process. Closing one of two tabs keeps them online.
- Each change is one Lua script, so a socket's count, its removal and a sweep of its process are atomic and a count never drops below zero.
- **Heartbeat:** every 10 s each process refreshes `{presence}:alive:<instanceId>` (TTL 30 s) and checks the other registered processes. When a process's heartbeat has expired (it crashed or was killed), the first process to notice takes its sockets out of the counts and broadcasts the new list. So a crashed process's users go offline within about 30–40 s.
- **Recovery:** if a process finds on its heartbeat that it is no longer registered (it was swept after a long pause, or Redis lost its data), it counts its own sockets again.
- **Shutdown:** `stopPresence()` in the shutdown handler removes the process's sockets before the queues and Redis close.
- **Blocks:** the diagram shows the common case, one list for everyone. Users who are or were in a block are in the Redis set `users:inBlocks`, which the block script adds both users to. Each broadcast checks the online users against it (`SMISMEMBER`). It sends the shared list to everyone else (`io.except` their rooms), and each of them their own list without the users hidden from them. A block or unblock sends the two users a fresh list at once (`sendOnlineUsersTo`). The set is never pruned, so a user whose blocks were all lifted gets their own list, which is then the whole list.
- Broadcasts from two processes can cross, so a client can briefly hold a list one change behind; the next change corrects it.

## 6.6 Adding a socket event

See [11-extending.md → Add a socket event](11-extending.md#add-a-socket-event).

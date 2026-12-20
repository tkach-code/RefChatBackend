# 6. Real-time (Socket.IO)

[← Queues & workers](05-queues-and-workers.md) · [Index](README.md) · Next: [API reference →](07-api-reference.md)

## 6.1 Setup

In [`setupServer.ts`](../src/setupServer.ts):

- `new Server(httpServer, { cors: { origin: CLIENT_URL, credentials: true } })`.
- `@socket.io/redis-adapter` with a pub client and a sub client, so `io.emit` reaches clients connected to **any** process or instance.
- `socketIOConnections(io)` creates the six handlers in [`src/shared/sockets/`](../src/shared/sockets) and calls `listen()` on each.

### Authentication

Every connection is authenticated during the handshake by [`socketAuth`](../src/shared/sockets/auth.ts) (`io.use`). The JWT is read from:

1. `auth.token` in the client options: `io(URL, { auth: { token } })` (the token is in the signin, signup and `/currentuser` responses), or
2. the `session` cookie, the same one the HTTP API uses. The cookie-session middleware also runs on the handshake request (`io.engine.use`), so a client connecting with `withCredentials: true` needs nothing else.

A missing, invalid or expired token rejects the connection with a `connect_error` (`Not authorized: …`). On success the payload is in `socket.data.user` (read it with `socketUser(socket)`), and the socket joins the room `user:<userId>` (`userRoom(userId)`).

## 6.2 Emitter objects

Each handler module **exports a module-level reference to the `Server`**. Controllers and services import it and call `emit` directly:

| Export | Module | Used by |
|---|---|---|
| `socketIOPostObject` | [`sockets/post.ts`](../src/shared/sockets/post.ts) | post controllers |
| `socketIOFollowerObject` | [`sockets/follower.ts`](../src/shared/sockets/follower.ts) | follower-user controller |
| `socketIOUserObject`, `connectedUsersMap` | [`sockets/user.ts`](../src/shared/sockets/user.ts) | online presence only |
| `socketIOChatObject`, `chatRooms` | [`sockets/chat.ts`](../src/shared/sockets/chat.ts) | chat controllers |
| `socketIOImageObject` | [`sockets/image.ts`](../src/shared/sockets/image.ts) | image controllers |
| `socketIONotificationObject` | [`sockets/notification.ts`](../src/shared/sockets/notification.ts) | notification controllers; comment, reaction and follower **services** |

These are all the same `io` instance under different names. The references are assigned when the server starts; before that they are `undefined`. This is why tests overwrite them with `Object.defineProperties(module, { socketIOPostObject: { value: new Server(), writable: true } })` (see [09-testing.md](09-testing.md)).

## 6.3 Events: server → client

Private events go only to the rooms of the users involved: `io.to(userRoom(id))` (one user) or `io.to(chatRooms(senderId, receiverId))` (both people in a conversation). Public social events are still broadcast with `io.emit`. Each socket joins `user:<userId>` on connect (see [Authentication](#authentication)), so a user with several tabs open gets the event in each of them.

| Event | Payload | Delivered to | Emitted from |
|---|---|---|---|
| `add post` | `IPostDocument` | everyone | [create-post](../src/features/post/controllers/create-post.ts) |
| `update post` | `IPostDocument`, `'posts'` | everyone | [update-post](../src/features/post/controllers/update-post.ts) |
| `delete post` | `postId` | everyone | [delete-post](../src/features/post/controllers/delete-post.ts) |
| `update like` | `IReactionDocument` | everyone | relay of client `reaction` |
| `update comment` | `ICommentDocument` | everyone | relay of client `comment` |
| `add follower` | `IFollowerData` (the followee) | everyone | [follower-user](../src/features/followers/controllers/follower-user.ts) |
| `remove follower` | `IFollowers` | everyone | relay of client `unfollow user` |
| `user online` | `string[]` of user ids | everyone | on `setup` / `disconnect` |
| `blocked user id` / `unblocked user id` | `ISocketData { blockedUser, blockedBy }` | `blockedBy` and `blockedUser` | relays of `block user` / `unblock user` |
| `update user` | `IUserDocument`, or `{ bgImageId, bgImageVersion, userId }` | everyone | [add-image](../src/features/images/controllers/add-image.ts) |
| `delete image` | image id | everyone | [delete-image](../src/features/images/controllers/delete-image.ts) |
| `insert notification` | `INotificationDocument[]`, `{ userTo }` | `userTo` | comment, reaction and follower services |
| `update notification` | `notificationId` | the recipient | [update-notification](../src/features/notifications/controllers/update-notification.ts) |
| `delete notification` | `notificationId` | the recipient | [delete-notification](../src/features/notifications/controllers/delete-notification.ts) |
| `message received` | `IMessageData` | sender and receiver | [add-chat-message](../src/features/chat/controllers/add-chat-message.ts) |
| `chat list` | `IMessageData` | sender and receiver | add, mark-as-read and delete message controllers |
| `message read` | `IMessageData` | sender and receiver | [update-chat-message](../src/features/chat/controllers/update-chat-message.ts) (mark-as-read) |
| `message deleted` | `IMessageData` | sender and receiver | [delete-chat-message](../src/features/chat/controllers/delete-chat-message.ts) |
| `message reaction` | `IMessageData` | sender and receiver | [add-message-reaction](../src/features/chat/controllers/add-message-reaction.ts) |
| `add chat users` | `IChatUsers[]` (usernames) | everyone | add chat users |
| `remove chat users` | `IChatUsers[]` (usernames) | everyone | remove chat users |

## 6.4 Events: client → server

| Event | Payload | Handler | Effect |
|---|---|---|---|
| `setup` | ignored (was `{ userId }`) | `SocketIOUserHandler` | `connectedUsersMap.set(userId, socket.id)` for the **authenticated** user, add to the online list, broadcast `user online` |
| `disconnect` | — | `SocketIOUserHandler` | remove from the map and online list, broadcast `user online` |
| `block user` / `unblock user` | `ISocketData` | `SocketIOUserHandler` | relayed as `blocked user id` / `unblocked user id` to the two users; ignored unless `blockedBy` is the sender |
| `reaction` | `IReactionDocument` | `SocketIOPostHandler` | rebroadcast as `update like` |
| `comment` | `ICommentDocument` | `SocketIOPostHandler` | rebroadcast as `update comment` |
| `unfollow user` | `IFollowers` | `SocketIOFollowerHandler` | rebroadcast as `remove follower` |

## 6.5 Flow example: online presence

```mermaid
sequenceDiagram
    participant A as Client A
    participant P1 as Process 1
    participant R as Redis adapter
    participant P2 as Process 2
    participant B as Client B
    A->>P1: connect + emit('setup', {userId: A})
    P1->>P1: connectedUsersMap[A] = socketId (process-local)
    P1->>R: io.emit('user online', [A])
    R->>P2: fan-out
    P1-->>A: user online [A]
    P2-->>B: user online [A]
```

Note that `users` and `connectedUsersMap` are **process-local**. With pm2 `-i 5`, the "online" list each process broadcasts contains only users connected to that process. See [12-known-issues.md](12-known-issues.md).

## 6.6 Adding a socket event

See [11-extending.md → Add a socket event](11-extending.md#add-a-socket-event).

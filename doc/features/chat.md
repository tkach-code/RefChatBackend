# Feature: Chat

[Index](../README.md) · [API reference](../07-api-reference.md#chat) · Source: [`src/features/chat`](../../src/features/chat)

| Part | Files |
|---|---|
| Routes | [`chatRoutes.ts`](../../src/features/chat/routes/chatRoutes.ts) |
| Controllers | [`add-chat-message.ts`](../../src/features/chat/controllers/add-chat-message.ts), [`get-chat-message.ts`](../../src/features/chat/controllers/get-chat-message.ts), [`update-chat-message.ts`](../../src/features/chat/controllers/update-chat-message.ts), [`delete-chat-message.ts`](../../src/features/chat/controllers/delete-chat-message.ts), [`add-message-reaction.ts`](../../src/features/chat/controllers/add-message-reaction.ts) |
| Schemes | [`chat.ts`](../../src/features/chat/schemes/chat.ts) (`addChatSchema`, `markChatSchema`) |
| Models | [`chat.schema.ts`](../../src/features/chat/models/chat.schema.ts) (`Message`), [`conversation.schema.ts`](../../src/features/chat/models/conversation.schema.ts) |
| Interfaces | [`chat.interface.ts`](../../src/features/chat/interfaces/chat.interface.ts) (`IMessageData`, `IChatList`, `IChatUsers`, `IChatJobData`, `IMessageNotification`, `ISenderReceiver`, `IReaction`, `IGetMessageFromCache`), [`conversation.interface.ts`](../../src/features/chat/interfaces/conversation.interface.ts) |
| Services | [`chat.service.ts`](../../src/shared/services/db/chat.service.ts), [`message.cache.ts`](../../src/shared/services/redis/message.cache.ts), [`chat.queue.ts`](../../src/shared/services/queues/chat.queue.ts), [`chat.worker.ts`](../../src/shared/workers/chat.worker.ts) |
| Socket | [`sockets/chat.ts`](../../src/shared/sockets/chat.ts) |

## Data layout

```mermaid
flowchart LR
    A["chatList:{A}<br/>[{receiverId: B, conversationId: X}, …]"] --> X
    B["chatList:{B}<br/>[{receiverId: A, conversationId: X}, …]"] --> X
    X["messages:{X}<br/>[msg1, msg2, … ] (chronological, RPUSH)"]
    CU["chatUsers<br/>[{userOne, userTwo}, …]"]
```

- Each pair of users shares one `conversationId`. The client sends it once it knows it; otherwise the server makes a new one on the first message.
- `chatList:{user}` is that user's list of counterparts, with at most one entry per receiver (deduplicated with `includes(receiverId)`).
- Messages are updated **in place** by index with `LSET`, for read flags, deletion and reactions. Messages are located by substring match of ids in the JSON strings.
- `chatUsers` records which pairs currently have a chat window open. The client uses it to decide whether a message is read straight away.

## Send a message

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (sender)
    participant A as Add.message
    participant CL as Cloudinary
    participant IO as socketIOChatObject
    participant MC as MessageCache
    participant EQ as emailQueue
    participant CQ as chatQueue
    participant CS as chatService
    C->>A: POST /chat/message {conversationId?, receiverId, receiver*, body, gifUrl, isRead, selectedImage, image?}
    A->>A: conversationId = given or new ObjectId
    A->>A: sender = userCache.getUserFromCache(me)
    opt selectedImage non-empty
        A->>CL: uploads(req.body.image, public_id=userId, overwrite)
    end
    A->>IO: emit('message received', msg), emit('chat list', msg)
    opt !isRead and receiver.notifications.messages
        A->>EQ: directMessageEmail (not awaited)
    end
    A->>MC: addChatListToCache(me→receiver), (receiver→me)
    A->>MC: RPUSH messages:{conversationId}
    A->>CQ: addChatMessageToDB (IMessageData)
    A-->>C: 200 {conversationId}
    CQ->>CS: Conversation.create if new, then Message.create
```

⚠ The controller uploads `req.body.image`, but `image` is not a key in `addChatSchema`. Joi rejects unknown keys by default, so a request that includes `image` fails with `"image" is not allowed`, and one without it uploads `undefined`. To fix chat images, add `image` to the schema.

## Read

| Endpoint | Cache | DB fallback |
|---|---|---|
| `GET /chat/message/conversation-list` | For each `chatList:{me}` entry, the **last** message of `messages:{conversationId}` | aggregate: match sender/receiver = me, `$group` by conversation with `$last`, sort `createdAt` |
| `GET /chat/message/user/:receiverId` | Find the conversation in `chatList:{me}`, then `LRANGE messages:{id}` | match both directions, sort `createdAt: 1` |

## Update operations

| Operation | Endpoint | Cache | Socket | Job |
|---|---|---|---|---|
| Mark conversation read | `PUT /chat/message/mark-as-read {senderId, receiverId}` | sets `isRead = true` on every unread message (LSET) | `message read`, `chat list` | `markMessagesAsReadInDB` (`updateMany`, both directions) |
| Delete message | `DELETE /chat/message/mark-as-deleted/:messageId/:senderId/:receiverId/:type` | `deleteForMe` (and `deleteForEveryone` unless `type === 'deleteForMe'`) | `message read`, `chat list` | `markMessageAsDeletedInDB` |
| React | `PUT /chat/message/reaction {conversationId, messageId, reaction, type: add\|remove}` | removes the sender's earlier reaction, then pushes `{senderName, type: reaction}` if adding | `message reaction` | `updateMessageReaction` (`$push` / `$pull`) |
| Open/close chat window | `POST /chat/message/add-chat-users` / `remove-chat-users {userOne, userTwo}` | RPUSH / LREM `chatUsers` | `add chat users` (for both) | — |

## Real-time and privacy

- All chat events are `io.emit` broadcasts. **Every connected client receives every message payload.** Clients filter by sender and receiver ids.
- `join room` joins rooms named after the socket ids found in `connectedUsersMap` **by username**. However, `setup` stores entries keyed by `userId`, and the rooms are never used for emits. See [known issues](../12-known-issues.md).

# Feature: Chat

[Index](../README.md) · [API reference](../07-api-reference.md#chat) · Source: [`api/src/features/chat`](../../api/src/features/chat)

| Part | Files |
|---|---|
| Routes | [`chatRoutes.ts`](../../api/src/features/chat/routes/chatRoutes.ts) |
| Controllers | [`add-chat-message.ts`](../../api/src/features/chat/controllers/add-chat-message.ts), [`get-chat-message.ts`](../../api/src/features/chat/controllers/get-chat-message.ts), [`update-chat-message.ts`](../../api/src/features/chat/controllers/update-chat-message.ts), [`delete-chat-message.ts`](../../api/src/features/chat/controllers/delete-chat-message.ts), [`add-message-reaction.ts`](../../api/src/features/chat/controllers/add-message-reaction.ts) |
| Schemes | [`chat.ts`](../../api/src/features/chat/schemes/chat.ts) (`addChatSchema`, `markChatSchema`) |
| Models | [`chat.schema.ts`](../../api/src/features/chat/models/chat.schema.ts) (`Message`), [`conversation.schema.ts`](../../api/src/features/chat/models/conversation.schema.ts) |
| Interfaces | [`chat.interface.ts`](../../api/src/features/chat/interfaces/chat.interface.ts) (`IMessageData`, `IChatList`, `IChatUsers`, `IChatJobData`, `IMessageNotification`, `ISenderReceiver`, `IReaction`, `IGetMessageFromCache`), [`conversation.interface.ts`](../../api/src/features/chat/interfaces/conversation.interface.ts) |
| Services | [`chat.service.ts`](../../api/src/shared/services/db/chat.service.ts), [`message.cache.ts`](../../api/src/shared/services/redis/message.cache.ts), [`chat.queue.ts`](../../api/src/shared/services/queues/chat.queue.ts), [`chat.worker.ts`](../../api/src/shared/workers/chat.worker.ts) |
| Socket | [`sockets/chat.ts`](../../api/src/shared/sockets/chat.ts) |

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
    participant CL as Openinary
    participant IO as socketIOChatObject
    participant MC as MessageCache
    participant EQ as emailQueue
    participant CQ as chatQueue
    participant CS as chatService
    C->>A: POST /chat/message {conversationId?, receiverId, receiver*, body, gifUrl, isRead, selectedImage?}
    A->>A: conversationId = given or new ObjectId
    A->>A: sender = userCache.getUserFromCache(me)
    opt selectedImage (data URL) non-empty
        A->>CL: uploadImage(selectedImage, 'chat') → selectedImage = url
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

`selectedImage` carries the image as a data URL; the stored message holds its Openinary URL instead.

## Read

| Endpoint | Cache | DB fallback |
|---|---|---|
| `GET /chat/message/conversation-list` | For each `chatList:{me}` entry, the **last** message of `messages:{conversationId}` | aggregate: match sender/receiver = me, `$group` by conversation with `$last`, sort `createdAt` |
| `GET /chat/message/user/:receiverId` | Find the conversation in `chatList:{me}`, then `LRANGE messages:{id}` | match both directions, sort `createdAt: 1` |

## Update operations

| Operation | Endpoint | Cache | Socket | Job |
|---|---|---|---|---|
| Mark conversation read | `PUT /chat/message/mark-as-read {senderId, receiverId}` | sets `isRead = true` on every unread message (LSET) | `message read`, `chat list` | `markMessagesAsReadInDB` (`updateMany`, both directions) |
| Delete message | `DELETE /chat/message/mark-as-deleted/:messageId/:senderId/:receiverId/:type` | `deleteForMe` (and `deleteForEveryone` unless `type === 'deleteForMe'`) | `message deleted`, `chat list` | `markMessageAsDeletedInDB` |
| React | `PUT /chat/message/reaction {conversationId, messageId, reaction, type: add\|remove}` | removes the sender's earlier reaction, then pushes `{senderName, type: reaction}` if adding | `message reaction` | `updateMessageReaction` (`$push` / `$pull`) |
| Open/close chat window | `POST /chat/message/add-chat-users` / `remove-chat-users {userOne, userTwo}` | RPUSH / LREM `chatUsers` | `add chat users` / `remove chat users` | — |

## Real-time and privacy

- Across a block ([12-privacy-and-blocking.md](../12-privacy-and-blocking.md)), sending a message, reading the messages and reacting to one answer 403, and the conversation is left out of the conversation list.

- Message events (`message received`, `chat list`, `message read`, `message deleted`, `message reaction`) go only to the `user:<id>` rooms of the sender and the receiver (`chatRooms` in [`sockets/chat.ts`](../../api/src/shared/sockets/chat.ts)).
- `add chat users` and `remove chat users` go only to the two users of the pair, each with the pairs that include them. The pair must include the current user (400). Opening a chat window across a block answers 403, and closing one does not tell the other user.

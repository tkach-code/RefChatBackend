# 3. Data model (MongoDB)

[← Request lifecycle](02-request-lifecycle.md) · [Index](README.md) · Next: [Redis cache →](04-redis-cache.md)

All models are Mongoose 9 schemas in `api/src/features/*/models/`. The third argument to `model()` sets the **collection name**, which is singular and capitalized (`'Auth'`, `'User'`, `'Post'`, …). Aggregation `$lookup`s use these names directly, so do not rename them.

## 3.1 Entity relationship diagram

```mermaid
erDiagram
    Auth ||--|| User : "User.authId"
    User ||--o{ Post : "Post.userId"
    Post ||--o{ Comment : "Comment.postId"
    Post ||--o{ Reaction : "Reaction.postId"
    User ||--o{ Follower : "followerId"
    User ||--o{ Follower : "followeeId"
    User ||--o{ Notification : "userTo / userFrom"
    User ||--o{ Image : "Image.userId"
    Conversation ||--o{ Message : "Message.conversationId"
    User ||--o{ Message : "senderId / receiverId"
    User }o--o{ User : "blocked / blockedBy"

    Auth {
        ObjectId _id
        string username "First-letter-uppercased"
        string uId "12-digit random"
        string email "lowercased"
        string password "bcrypt (pre-save hook)"
        string avatarColor
        Date createdAt
        string passwordResetToken
        number passwordResetExpires
    }
    User {
        ObjectId _id "== userId"
        ObjectId authId
        string profilePicture
        number postsCount
        number followersCount
        number followingCount
        ObjectId[] blocked
        ObjectId[] blockedBy
        object notifications "messages, reactions, comments, follows (bool)"
        object social "facebook, instagram, twitter, youtube"
        string work
        string school
        string location
        string quote
        string bgImageVersion
        string bgImageId
    }
    Post {
        ObjectId _id
        ObjectId userId
        string username "denormalized"
        string avatarColor "denormalized"
        string profilePicture "denormalized"
        string post
        string bgColor
        string imgId
        string imgVersion
        string videoId
        string videoVersion
        string feelings
        string gifUrl
        string privacy "Public | Followers | Private"
        number commentsCount
        object reactions "like, love, happy, wow, sad, angry counters"
        Date createdAt
    }
    Comment {
        ObjectId _id
        ObjectId postId
        string comment
        string username
        string avatarColor
        string profilePicture
        Date createdAt
    }
    Reaction {
        ObjectId _id
        ObjectId postId
        string type
        string countedType "type the post counters include"
        number version "last change applied"
        string username
        string avataColor "sic"
        string profilePicture
        Date createdAt
    }
    Follower {
        ObjectId _id
        ObjectId followerId
        ObjectId followeeId
        Date createdAt
    }
    Notification {
        ObjectId _id
        ObjectId userTo
        ObjectId userFrom
        bool read
        string message
        string notificationType "comment | reactions | follows"
        ObjectId entityId
        ObjectId createdItemId
        string comment
        string reaction
        string post
        string imgId
        string imgVersion
        string gifUrl
        Date createdAt
    }
    Image {
        ObjectId _id
        ObjectId userId
        string bgImageVersion
        string bgImageId
        string imgVersion
        string imgId
        ObjectId postId "post images only"
        Date createdAt
    }
    Conversation {
        ObjectId _id
        ObjectId senderId
        ObjectId receiverId
    }
    Message {
        ObjectId _id
        ObjectId conversationId
        ObjectId senderId
        ObjectId receiverId
        string senderUsername
        string senderAvatarColor
        string senderProfilePicture
        string receiverUsername
        string receiverAvatarColor
        string receiverProfilePicture
        string body
        string gifUrl
        string selectedImage
        bool isRead
        bool deleteForMe
        bool deleteForEveryone
        array reaction "[{senderName, type}]"
        Date createdAt
    }
```

## 3.2 Collections

| Collection | Schema file | Interface | Indexes |
|---|---|---|---|
| `Auth` | [`auth.schema.ts`](../api/src/features/auth/models/auth.schema.ts) | [`IAuthDocument`](../api/src/features/auth/interfaces/auth.interface.ts) | `username` (unique), `email` (unique) |
| `User` | [`user.schema.ts`](../api/src/features/user/models/user.schema.ts) | [`IUserDocument`](../api/src/features/user/interfaces/user.interface.ts) | `authId` |
| `Post` | [`post.schema.ts`](../api/src/features/post/models/post.schema.ts) | [`IPostDocument`](../api/src/features/post/interfaces/post.interface.ts) | `userId` |
| `Comment` | [`comment.schema.ts`](../api/src/features/comments/models/comment.schema.ts) | [`ICommentDocument`](../api/src/features/comments/interfaces/comment.interface.ts) | `postId` |
| `Reaction` | [`reaction.schema.ts`](../api/src/features/reactions/models/reaction.schema.ts) | [`IReactionDocument`](../api/src/features/reactions/interfaces/reaction.interface.ts) | `postId`; `(postId, username)` unique. A removed reaction stays as a marker with `type: ''` ([§5.4](05-queues-and-workers.md#54-worker-pattern)). |
| `Follower` | [`follower.schema.ts`](../api/src/features/followers/models/follower.schema.ts) | [`IFollowerDocument`](../api/src/features/followers/interfaces/follower.interface.ts) | `followerId`, `followeeId` |
| `Notification` | [`notification.schema.ts`](../api/src/features/notifications/models/notification.schema.ts) | [`INotificationDocument`](../api/src/features/notifications/interfaces/notification.interface.ts) | `userTo` |
| `Image` | [`image.schema.ts`](../api/src/features/images/models/image.schema.ts) | [`IFileImageDocument`](../api/src/features/images/interfaces/image.interface.ts) | `userId`, `createdAt` |
| `Conversation` | [`conversation.schema.ts`](../api/src/features/chat/models/conversation.schema.ts) | [`IConversationDocument`](../api/src/features/chat/interfaces/conversation.interface.ts) | none |
| `Message` | [`chat.schema.ts`](../api/src/features/chat/models/chat.schema.ts) | [`IMessageDocument`](../api/src/features/chat/interfaces/chat.interface.ts) | none |

## 3.3 Design notes

### Auth and User are split

- `Auth` holds credentials and identity: `username`, `email`, `password`, `uId`, `avatarColor`, `createdAt`.
- `User` holds the profile, counters and settings. It has **no `username`, `email` or `createdAt`**.
- So every "full user" read in [`user.service.ts`](../api/src/shared/services/db/user.service.ts) does `$lookup` from `Auth` on `authId` and projects the identity fields (`aggregateProject()`). Notifications and follower lists do the same.
- In Redis the two are **merged** into one `users:{userId}` hash (see [04-redis-cache.md](04-redis-cache.md)).

### Password handling

- In [`auth.schema.ts`](../api/src/features/auth/models/auth.schema.ts) a `pre('save')` hook bcrypt-hashes `password` (10 salt rounds) on **every** save.
- `comparePassword()` and `hashPassword()` are instance methods.
- `toJSON` removes `password`.
- Change-password bypasses the hook. It hashes with `hashPassword()` and writes using `AuthModel.updateOne` ([`userService.updatePassword`](../api/src/shared/services/db/user.service.ts)).

### Denormalization

| Data | Copied into | Kept in sync? |
|---|---|---|
| username, avatarColor, profilePicture | `Post` | No. Profile picture changes do not update old posts. The author's email is not copied (since 2026-12-20). |
| username, avatarColor, profilePicture | `Comment`, `Reaction` | No |
| sender/receiver username, avatarColor, profilePicture | `Message` | No |
| `postsCount`, `followersCount`, `followingCount` | `User` | Yes, by `$inc` in workers (and `HINCRBY`/`HSET` in Redis) |
| `commentsCount`, `reactions.{type}` counters | `Post` | Yes, by `$inc` in workers |

### Identification by username

`Comment` and `Reaction` record the author by **username**, not userId. Reaction lookups (`getSinglePostReactionByUsername`, `getReactionsByUsername`) and the reaction upsert (`findOneAndUpdate({postId, username}, …, {upsert: true})`) all depend on this. Because usernames are normalized with `Helpers.firstLetterUppercase`, always normalize before you query.

### Notifications

[`notification.schema.ts`](../api/src/features/notifications/models/notification.schema.ts) defines an instance method, `insertNotification(body)`. It creates the document and then returns **all** notifications for `userTo` (through `notificationService.getNotifications`). Callers create a throwaway instance (`new NotificationModel()`) just to call it. The list it returns is what gets emitted on the `insert notification` socket event. The comment and reaction jobs use `notificationService.insertNotificationOnce(body)` instead, which upserts on `userTo`, `userFrom`, `notificationType`, `createdItemId` and `reaction` so that a retried job doesn't save the notification twice, and also returns whether it was new.

`notificationType` values in use: `'comment'`, `'reactions'`, `'follows'`. Direct messages produce an **email only**, with no notification document.

### Chat

- A `Conversation` is created lazily by `chatService.addMessageToDB` the first time a message with a new `conversationId` is persisted. The API generates the `conversationId` when the client does not send one.
- Message deletion is soft: `deleteForMe` / `deleteForEveryone`.
- Reactions are an embedded array of `{ senderName, type }`, at most one per sender.

### Schema quirks to watch

- `Reaction.avataColor` is misspelled (the reaction controller writes the same spelling, so it is stored). `Comment.avatarColor` was also misspelled until 2026-12-20, so comments saved before then have no colour.
- `createdAt` defaults are `default: Date.now` (evaluated per document). Until 2026-12-20 they were `Date.now()`, evaluated once at module load, so older Reaction and Follower documents carry the process start time.
- `User` has no `createdAt`, yet `userService.getAllUsers` sorts by it.

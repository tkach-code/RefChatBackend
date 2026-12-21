# 5. Queues and workers

[← Redis cache](04-redis-cache.md) · [Index](README.md) · Next: [Real-time sockets →](06-realtime-sockets.md)

Background persistence and email go through **BullMQ 6** queues stored in Redis database `REDIS_QUEUE_DB`, 2 by default (ioredis connections, keys under the `bullmq:` prefix; [04-redis-cache.md](04-redis-cache.md) lists what each database holds).

- Queues: [`api/src/shared/services/queues/`](../api/src/shared/services/queues)
- Workers: [`api/src/shared/workers/`](../api/src/shared/workers)
- Bull Board dashboard: **`GET /queues`** (HTTP Basic auth with `OPS_USERNAME` / `OPS_PASSWORD`; open in development when no password is set)

## 5.1 BaseQueue

[`base.queue.ts`](../api/src/shared/services/queues/base.queue.ts):

```mermaid
classDiagram
    class BaseQueue {
        <<abstract>>
        +queue: Queue (bullmq)
        +log: Logger
        #constructor(queueName)
        #addJob(name, data: IBaseJobData)
        #processJob(name, concurrency, processor)
        +startWorker() bool
    }
    BaseQueue <|-- UserQueue
    BaseQueue <|-- PostQueue
    BaseQueue <|-- ReactionQueue
    BaseQueue <|-- CommentQueue
    BaseQueue <|-- FollowerQueue
    BaseQueue <|-- BlockedUserQueue
    BaseQueue <|-- NotificationQueue
    BaseQueue <|-- ImageQueue
    BaseQueue <|-- ChatQueue
    BaseQueue <|-- EmailQueue
```

- `new Queue(queueName, { connection: { url: config.redisUrl(REDIS_QUEUE_DB) }, prefix: 'bullmq' })`. Each queue is also registered with Bull Board (`BullMQAdapter`).
- Default job options: `{ attempts: 3, backoff: { type: 'fixed', delay: 5000 }, removeOnComplete: true }`. Completed jobs are removed straight away; failed jobs stay in Redis.
- `addJob(name, data)` is fire-and-forget: an enqueue error is logged, not thrown.
- `IBaseJobData` is a **union of every job payload type**. A new payload interface must be added to it.
- Each subclass constructor calls `processJob(name, 5, worker.method)` for every job name. That only **registers** the processor. BullMQ has no per-name processors (Bull had), so each queue gets **one `Worker`** that dispatches on `job.name`; its concurrency is the sum of the registered values (5 per job name). A job whose name has no processor fails with `No processor registered for job …` and is retried like any failure.
- **`startWorkers()`** starts the worker of every queue constructed so far (once each) and returns their names. [`app.ts`](../api/src/app.ts) calls it after MongoDB and Redis are connected, unless `RUN_WORKERS=false`; the worker process [`worker.ts`](../api/src/worker.ts) always calls it. `worker.ts` imports every queue module explicitly, and [`worker.test.ts`](../api/src/test/worker.test.ts) fails if a queue is missing there.
- Worker events are logged: `completed`, `failed` (with the error and attempt number), `stalled`, `error`.
- `closeQueues()` closes every worker (letting running jobs finish) and queue. [`app.ts`](../api/src/app.ts) and [`worker.ts`](../api/src/worker.ts) call it on SIGINT/SIGTERM and on fatal errors through [`handleShutdown`](../api/src/shared/globals/helpers/shutdown.ts), with a 10 s cap.
- Each subclass exposes a typed `add*Job(name, data)` wrapper and is exported as a singleton, for example `export const postQueue = new PostQueue()`.

## 5.2 Job catalogue

Blocks have no queue: the block request writes Mongo itself (`blockUserService`, before the cache), so a block holds at once for a user whose Redis hash is missing, and a block and an unblock reach Mongo in the order they were made.

| Queue (BullMQ name) | Job name | Enqueued by | Worker → Service |
|---|---|---|---|
| `user` | `updateBasicInfoInDB` | [update-basic-info](../api/src/features/user/controllers/update-basic-info.ts) `info` | → `userService.updateUserInfo` |
| `user` | `updateSocialLinksInDB` | update-basic-info `social` | → `userService.updateSocialLinks` |
| `user` | `updateNotificationSettings` | [update-settings](../api/src/features/user/controllers/update-settings.ts) | → `userService.updateNotificationSettings` |
| `posts` | `addPostToDB` | [create-post](../api/src/features/post/controllers/create-post.ts) | `postWorker.savePostToDB` → `postService.addPostToDB` |
| `posts` | `updatePostInDB` | [update-post](../api/src/features/post/controllers/update-post.ts) | → `postService.editPost` |
| `posts` | `deletePostFromDB` | [delete-post](../api/src/features/post/controllers/delete-post.ts) | → `postService.deletePost` (post, its comments and reactions, Openinary file if unused) |
| `reactions` | `addReactionToDB` | [add-reactions](../api/src/features/reactions/controllers/add-reactions.ts) | → `reactionService.addReactionDataToDB` (+ notification, email) |
| `reactions` | `removeReactionFromDB` | [remove-reaction](../api/src/features/reactions/controllers/remove-reaction.ts) | → `reactionService.removeReactionDataFromDB` |
| `comments` | `addCommentToDB` | [add-comment](../api/src/features/comments/controllers/add-comment.ts) | → `commentService.addCommentToDB` (+ notification, email) |
| `followers` | `addFollowerToDB` | [follower-user](../api/src/features/followers/controllers/follower-user.ts) | → `followerService.addFollowerToDB` (+ notification, email) |
| `followers` | `removeFollowerFromDB` | [unfollow-user](../api/src/features/followers/controllers/unfollow-user.ts), and twice from block | → `followerService.removeFollowerFromDB` (lowers the counts only when it deleted the follow, so it is safe to repeat) |
| `notifications` | `updateNotification` | [update-notification](../api/src/features/notifications/controllers/update-notification.ts) | → `notificationService.updateNotification` (mark read) |
| `notifications` | `deleteNotification` | [delete-notification](../api/src/features/notifications/controllers/delete-notification.ts) | → `notificationService.deleteNotification` |
| `images` | `addUserProfileImageToDB` | [add-image](../api/src/features/images/controllers/add-image.ts) `profileImage` | → `imageService.addUserProfileImageToDB` |
| `images` | `updateBGImageInDB` | add-image `backgroundImage` | → `imageService.addBackgroundImageToDB` |
| `images` | `addImageToDB` | create-post / update-post with image | → `imageService.addImage(…, '', postId)` (upsert per user, post and image) |
| `images` | `removeImageFromDB` | [delete-image](../api/src/features/images/controllers/delete-image.ts) | → `imageService.removeImageFromDB` (+ Openinary file if unused) |
| `images` | `removeBackgroundImageFromDB` | delete-image `backgroundImage` | → `imageService.removeBackgroundImageFromDB` (also clears `User.bgImageId`/`bgImageVersion`) |
| `chats` | `addChatMessageToDB` | [add-chat-message](../api/src/features/chat/controllers/add-chat-message.ts) | → `chatService.addMessageToDB` |
| `chats` | `markMessagesAsReadInDB` | [update-chat-message](../api/src/features/chat/controllers/update-chat-message.ts) | → `chatService.markMessagesAsRead` |
| `chats` | `markMessageAsDeletedInDB` | [delete-chat-message](../api/src/features/chat/controllers/delete-chat-message.ts) | → `chatService.markMessageAsDeleted` |
| `chats` | `updateMessageReaction` | [add-message-reaction](../api/src/features/chat/controllers/add-message-reaction.ts) | → `chatService.updateMessageReaction` |
| `emails` | `forgotPasswordEmail` | [password](../api/src/features/auth/controllers/password.ts) (forgot **and** reset confirmation) | `emailWorker.addNotificationEmail` → `mailTransport.sendEmail` |
| `emails` | `changePassword` | [change-password](../api/src/features/user/controllers/change-password.ts) | same |
| `emails` | `commentsEmail` | `commentService.addCommentToDB` | same |
| `emails` | `reactionsEmail` | `reactionService.addReactionDataToDB` | same |
| `emails` | `followersEmail` | `followerService.addFollowerToDB` | same |
| `emails` | `directMessageEmail` | add-chat-message (when `!isRead` and receiver has `notifications.messages`) | same |

## 5.3 Payload shapes

The field names are generic. Here is what they mean per job (types live in each feature's `interfaces/`):

| Job | Payload |
|---|---|
| `update*InDB`, `updateNotificationSettings` | `{ key: userId, value: body }` |
| `addPostToDB` | `{ key: userId, value: IPostDocument }` |
| `updatePostInDB` | `{ key: postId, value: IPostDocument }` |
| `deletePostFromDB` | `{ keyOne: postId, keyTwo: userId }` |
| `addReactionToDB` | `IReactionJob { postId, userTo, userFrom, username, type, reactionObject, version }` (the counters change from the reaction's `countedType`, see §5.4) |
| `removeReactionFromDB` | `{ postId, username, version }` |
| `addCommentToDB` | `ICommentJob { postId, userTo, userFrom, username, comment }` |
| `addFollowerToDB` | `{ keyOne: currentUserId (follower), keyTwo: followeeId, username, followerDocumentId }` |
| `removeFollowerFromDB` | `{ keyOne: followeeId, keyTwo: followerId }` |
| `updateNotification` / `deleteNotification` | `{ key: notificationId }` |
| image jobs | `{ key: userId, value?: url, imgId, imgVersion, postId? }` or `{ imageId }` (`postId` for a post's image) |
| `addChatMessageToDB` | `IMessageData` |
| email jobs | `IEmailJob { receiverEmail, template (rendered HTML), subject }` |

## 5.4 Worker pattern

Every worker method has the same shape (see [`post.worker.ts`](../api/src/shared/workers/post.worker.ts)):

```ts
async savePostToDB(job: Job): Promise<void> {
  try {
    const { key, value } = job.data;
    await postService.addPostToDB(key, value);
    await job.updateProgress(100);
  } catch (error) {
    log.error(error);
    throw error;            // rejected promise → BullMQ retry (up to 3 attempts, 5 s apart)
  }
}
```

Workers hold no logic. Business side effects such as notifications and emails live in the **DB services**.

**Jobs that need their post** (`addCommentToDB`, `addReactionToDB`) receive the worker's lock `token` as a second argument. Jobs in different queues are not ordered, so such a job can run before `addPostToDB` has saved the post. The service checks for the post before it writes anything and throws `PostNotSavedError`; the worker then calls [`waitForPost`](../api/src/shared/globals/helpers/wait-for-post.ts), which moves the job to the delayed set for 5 s (`DelayedError`, which does not use one of the 3 attempts). After 10 minutes of waiting it fails for good (`UnrecoverableError`), since the post's own job failed or the post was deleted.

**Retries are safe** for these two jobs, which a retry after a partial run used to get wrong:

- `addCommentToDB` upserts the comment by its id and sets `commentsCount` with `$max` to the number of saved comments (comments are only deleted with their post, so the count only grows and jobs may finish in any order).
- `addReactionToDB` keeps `countedType` on the reaction: the type the post's counters include for it (`''` until counted). The counters change only in the run that switches `countedType` to the new type (`findOneAndUpdate` with `countedType: { $ne: type }`), so a retry neither counts twice nor loses the change. A reaction saved before the field existed gets `countedType` = its type first. `removeReactionFromDB` keeps the document as a **removal marker** (`type: ''`) and takes off `countedType` once, in the run that clears it (or the type, for such a reaction). The reaction reads leave markers out.
- Jobs for one user's reaction on a post can also run **out of order** (one queue, concurrency 10): a remove can run before the add it undoes, or an older type change after a newer one. Each change carries a `version`, taken in Redis with the cache change itself (the Redis time in ms, or one more than the user's last version when that is not later; kept in `reactionVersions:{postId}`). A job writes only over a document whose `version` is not newer (`findOneAndUpdate` with `version: { $lte }`, upsert), and the unique `(postId, username)` index turns the upsert against a newer document into a duplicate-key error, which the job takes as "skip": no counters and no notification. Two jobs that insert the first document at once: the loser tries once more. Jobs queued before `version` existed count as 0, so any versioned change wins over them.
- Both save their notification with `notificationService.insertNotificationOnce` (an upsert on recipient, sender, type, item and reaction) and queue the email only when it was new. The socket emit is repeated on a retry, which is harmless.

## 5.5 Notification fan-out from workers

Three services produce notifications after persisting: comment, reaction and follower. The flow is the same each time:

```mermaid
sequenceDiagram
    participant W as worker
    participant S as *Service
    participant UC as UserCache
    participant M as MongoDB
    participant IO as socketIONotificationObject
    participant EQ as emailQueue
    W->>S: addXToDB(data)
    par
        S->>M: create/update entity
        S->>UC: getUserFromCache(userTo)
    end
    alt userTo.notifications.(type) && userFrom != userTo
        S->>M: insertNotificationOnce(...) (comment, reaction) or NotificationModel#insertNotification(...) (follow)
        M-->>S: all notifications of userTo
        S->>IO: emit('insert notification', notifications, { userTo })
        S->>EQ: addEmailJob('(type)Email', { receiverEmail, template, subject }) (comment, reaction: only for a new notification)
    end
```

The recipient's settings are read from **Redis** (`users:{userTo}.notifications`).

`socketIONotificationObject` ([`sockets/notification.ts`](../api/src/shared/sockets/notification.ts)) is the Socket.IO server in an API process. A worker process has no server, so [`worker.ts`](../api/src/worker.ts) calls `useRedisEmitter(redisClient)`: the emit is published with `@socket.io/redis-emitter` on the shared Redis client and delivered by the Redis adapter of whichever API process holds the user's socket.

## 5.6 Operating queues

- Dashboard: `http://localhost:3013/queues`. It lists every queue with failed, active and completed jobs, and lets you retry.
- Raw keys: `redis-cli -n 2 --scan --pattern 'bullmq:*'`, or the `queues` connection in Redis Commander. Keys under `bull:*` are leftovers from the old Bull queues; BullMQ never reads them and they can be deleted.
- Failed jobs are not alerted on. Check Bull Board after changing a service.
- Separate workers: `RUN_WORKERS=false npm run dev` for the API and `make dev-worker` (`npm run dev:worker`) for the jobs. In Docker, `make app-up-split` does the same with an api and a worker container ([10-configuration-and-deployment.md](10-configuration-and-deployment.md#running-the-backend-in-docker)). With the API alone, jobs wait in `bullmq:<queue>:wait` until a worker starts.

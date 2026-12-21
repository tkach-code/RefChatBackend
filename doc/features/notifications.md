# Feature: Notifications

[Index](../README.md) · [API reference](../07-api-reference.md#notifications) · Source: [`api/src/features/notifications`](../../api/src/features/notifications)

| Part | Files |
|---|---|
| Routes | [`notificationRoutes.ts`](../../api/src/features/notifications/routes/notificationRoutes.ts) |
| Controllers | [`get-notifications.ts`](../../api/src/features/notifications/controllers/get-notifications.ts), [`update-notification.ts`](../../api/src/features/notifications/controllers/update-notification.ts), [`delete-notification.ts`](../../api/src/features/notifications/controllers/delete-notification.ts) |
| Model | [`notification.schema.ts`](../../api/src/features/notifications/models/notification.schema.ts) (`insertNotification` instance method); [`notification.service.ts`](../../api/src/shared/services/db/notification.service.ts) `insertNotificationOnce` (used by the comment and reaction jobs, safe to retry) |
| Interfaces | [`notification.interface.ts`](../../api/src/features/notifications/interfaces/notification.interface.ts) (`INotificationDocument`, `INotification`, `INotificationJobData`, `INotificationTemplate`) |
| Services | [`notification.service.ts`](../../api/src/shared/services/db/notification.service.ts), [`notification.queue.ts`](../../api/src/shared/services/queues/notification.queue.ts), [`notification.worker.ts`](../../api/src/shared/workers/notification.worker.ts) |
| Socket | [`sockets/notification.ts`](../../api/src/shared/sockets/notification.ts) |
| Email template | [`notification-template.ts`](../../api/src/shared/services/emails/templates/notifications/notification-template.ts) |

## Where notifications come from

This feature only reads, marks and deletes notifications. They are **created inside other features' DB services**, after the worker persists the triggering entity:

| Trigger | Service | `notificationType` | `entityId` | `createdItemId` | Setting checked | Email job |
|---|---|---|---|---|---|---|
| Comment on a post | [`commentService.addCommentToDB`](../../api/src/shared/services/db/comment.service.ts) | `comment` | postId | commentId | `notifications.comments` | `commentsEmail` |
| Reaction on a post | [`reactionService.addReactionDataToDB`](../../api/src/shared/services/db/reaction.service.ts) | `reactions` | postId | reactionId | `notifications.reactions` | `reactionsEmail` |
| New follower | [`followerService.addFollowerToDB`](../../api/src/shared/services/db/follower.service.ts) | `follows` | follower's userId | Follower doc id | `notifications.follows` | `followersEmail` |
| Direct message | [`add-chat-message.ts`](../../api/src/features/chat/controllers/add-chat-message.ts) | — (no document) | — | — | `notifications.messages` | `directMessageEmail` |

The common flow is shown in [queues §5.5](../05-queues-and-workers.md#55-notification-fan-out-from-workers).

The post context (`post` text, `imgId`, `imgVersion`, `gifUrl`) and the `comment` / `reaction` text are copied into the notification, so the client can render it without more requests.

## Read

`GET /notifications` → `notificationService.getNotifications(userId)`: match `userTo`, leaving out senders in a block with the user (`hiddenUserIds`; the notifications are kept and come back at an unblock), `$lookup` `User` then `Auth` for the sender, and project `userFrom: { profilePicture, username, avatarColor, uId }`. The result is **not sorted and not paginated**.

## Mark read / delete

Both emit first (`update notification` / `delete notification` with the id), then queue `updateNotification` (`read: true`) or `deleteNotification`. Neither checks that the notification belongs to the current user.

## Socket delivery

`insert notification` goes only to the `user:<userTo>` room, with `(notifications, { userTo })`. For comments and reactions `userTo` is the post's author, not a value from the client. If you add a notification type, follow [11-extending.md → Add a notification type](../11-extending.md#add-a-notification-type).

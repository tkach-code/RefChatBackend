# 7. API reference

[← Real-time sockets](06-realtime-sockets.md) · [Index](README.md) · Next: [Email & media →](08-email-and-media.md)

- Base path: `/api/v1` (the root-level health and ops routes are the exception).
- Auth: 🔓 public · 🔒 requires the `session` cookie holding a valid JWT (see [02-request-lifecycle.md](02-request-lifecycle.md#22-authentication)).
- Sample requests: [`endpoints/*.http`](../endpoints), numbered in the order to run them. They use VS Code REST Client request variables (`# @name`) to pass ids between requests, and the second test user created at the end of `02-auth.http`.
- Ownership: endpoints that change or delete a post, notification, image or chat message answer **403** when it belongs to another user and **404** when it does not exist. A chat message can be deleted for everyone only by its author, and a message reaction needs the user to be part of the conversation.
- **Side effects** legend: **M** = MongoDB write in the request · **C** = Redis cache write · **Q** = queue job · **S** = socket emit · **E** = email · **U** = Openinary upload.

## Ops and health (root, no prefix)

| Method | Path | Auth | Handler | Notes |
|---|---|---|---|---|
| GET | `/health` | 🔓 | [`healthRoutes`](../src/features/user/routes/healthRoutes.ts) | Plain-text pid + date. For load-balancer health checks. |
| GET | `/env` | 🔑 | `healthRoutes` | Prints `NODE_ENV` |
| GET | `/queues` | 🔑 | Bull Board | Queue dashboard (can retry and delete jobs) |
| GET | `/metrics` | 🔑 | [`metrics.ts`](../src/shared/globals/helpers/metrics.ts) | Prometheus metrics in the text format, for a Prometheus scraper (no UI). See [configuration §10.4](10-configuration-and-deployment.md#104-monitoring) |

🔑 = HTTP Basic auth with `OPS_USERNAME` / `OPS_PASSWORD` ([`ops-auth.ts`](../src/shared/globals/helpers/ops-auth.ts)). When `OPS_PASSWORD` is empty these pages are open in development and answer 404 everywhere else.

## Auth

Feature guide: [features/auth.md](features/auth.md)

| Method | Path | Auth | Controller | Body schema | Side effects |
|---|---|---|---|---|---|
| POST | `/signup` | 🔓 | [`SignUp.create`](../src/features/auth/controllers/signup.ts) | `signupSchema` {username 4–8, password 4–8, email, avatarColor, avatarImage (data URL)} | M `Auth` + `User` (in the request; 400 on a duplicate username or email), U, C `users:*` + `user`, sets cookie |
| POST | `/signin` | 🔓 | [`SignIn.read`](../src/features/auth/controllers/signin.ts) | `loginSchema` {username, password} | sets cookie (reads Mongo) |
| GET | `/signout` | 🔓 | [`SignOut.update`](../src/features/auth/controllers/signout.ts) | — | clears session |
| POST | `/forgot-password` | 🔓 | [`Password.create`](../src/features/auth/controllers/password.ts) | `emailSchema` {email} | Mongo token update, Q/E `forgotPasswordEmail` |
| POST | `/reset-password/:token` | 🔓 | `Password.update` | `passwordSchema` {password, confirmPassword} | Mongo save, Q/E confirmation |
| GET | `/currentuser` | 🔒 | [`CurrentUser.read`](../src/features/auth/controllers/current-user.ts) | — | → `{ token, isUser, user }` |

## User

Feature guide: [features/user.md](features/user.md)

| Method | Path | Controller | Body | Side effects / source |
|---|---|---|---|---|
| GET | `/user/all/:page` | [`Get.all`](../src/features/user/controllers/get-profile.ts) | — | Users (PAGE_SIZE 12) + current user's followers. Cache → DB. |
| GET | `/user/profile` | `Get.profile` | — | Current user. Cache → DB. |
| GET | `/user/profile/:userId` | `Get.profileByUserId` | — | Cache → DB |
| GET | `/user/profile/posts/:username/:userId/:uId` | `Get.profileAndPosts` | — | User + their posts |
| GET | `/user/profile/user/suggestions` | `Get.randomUserSuggestions` | — | Up to 10 random non-followed users |
| GET | `/user/profile/search/:query` | [`Search.user`](../src/features/user/controllers/search-user.ts) | — | Mongo regex on `Auth.username` |
| PUT | `/user/profile/change-password` | [`Update.password`](../src/features/user/controllers/change-password.ts) | `changePasswordSchema` | Mongo direct, Q/E `changePassword` |
| PUT | `/user/profile/basic-info` | [`Edit.info`](../src/features/user/controllers/update-basic-info.ts) | `basicInfoSchema` {quote, work, school, location} | C, Q `updateBasicInfoInDB` |
| PUT | `/user/profile/social-links` | `Edit.social` | `socialLinksSchema` | C, Q `updateSocialLinksInDB` |
| PUT | `/user/profile/settings` | [`UpdateSettings.notification`](../src/features/user/controllers/update-settings.ts) | `notificationSettingsSchema` | C, Q `updateNotificationSettings` |

## Posts

Feature guide: [features/post.md](features/post.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/post/all/:page` | [`Get.posts`](../src/features/post/controllers/get-posts.ts) | — | → `{ posts, totalPosts }` (PAGE_SIZE 10) |
| GET | `/post/images/:page` | `Get.postsWithImages` | — | posts with `imgId` or `gifUrl` |
| GET | `/post/videos/:page` | `Get.postsWithVideos` | — | posts with `videoId` |
| POST | `/post` | [`Create.post`](../src/features/post/controllers/create-post.ts) | `postSchema` | S `add post`, C, Q `addPostToDB` → 201 |
| POST | `/post/image/post` | `Create.postWithImage` | `postWithImageSchema` (image required) | U, S, C, Q `addPostToDB` + `addImageToDB` → 201 |
| POST | `/post/video/post` | `Create.postWithVideo` | `postWithVideoSchema` (video required) | U (video), S, C, Q → 201 |
| PUT | `/post/:postId` | [`Update.posts`](../src/features/post/controllers/update-post.ts) | `postSchema` | C, S `update post`, Q `updatePostInDB` |
| PUT | `/post/image/:postId` | `Update.postWithImage` | `postWithImageSchema` | Keep the existing image (imgId+imgVersion) or upload a new one |
| PUT | `/post/video/:postId` | `Update.postWithVideo` | `postWithVideoSchema` | Same, for video |
| DELETE | `/post/:postId` | [`Delete.post`](../src/features/post/controllers/delete-post.ts) | — | S `delete post`, C (removes the post, comments and reactions keys), Q `deletePostFromDB` |

## Reactions

Feature guide: [features/reactions.md](features/reactions.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/post/reactions/:postId` | [`Get.reactions`](../src/features/reactions/controllers/get-reactions.ts) | — | → `{ reactions, count }` |
| GET | `/post/single/reaction/username/:username/:postId` | `Get.singleReactionByUsername` | — | → `{ reactions: obj, count }` |
| GET | `/post/reactions/username/:username` | `Get.reactionsByUsername` | — | Mongo only |
| POST | `/post/reaction` | [`Add.reaction`](../src/features/reactions/controllers/add-reactions.ts) | `addReactionSchema` {userTo, postId, type (one of the six types), profilePicture?; previousReaction and postReactions are ignored} | C, Q `addReactionToDB` (→ notification + email) |
| DELETE | `/post/reaction/:postId/:previousReaction/:postReactions` | [`Remove.reaction`](../src/features/reactions/controllers/remove-reaction.ts) | — (only `postId` is used) | C, Q `removeReactionFromDB` |

## Comments

Feature guide: [features/comments.md](features/comments.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/post/comments/:postId` | [`Get.comments`](../src/features/comments/controllers/get-comments.ts) | — | → `{ comments }` |
| GET | `/post/commentsnames/:postId` | `Get.commentsNamesFromCache` | — | → `{ comments: { count, names } }` |
| GET | `/post/single/comment/:postId/:commentId` | `Get.singleComment` | — | → `{ comments: obj }` |
| POST | `/post/comment` | [`Add.comment`](../src/features/comments/controllers/add-comment.ts) | `addCommentSchema` {userTo, postId, comment, profilePicture?} | C, Q `addCommentToDB` (→ notification + email) |

## Followers and blocking

Feature guide: [features/followers.md](features/followers.md)

| Method | Path | Controller | Side effects |
|---|---|---|---|
| GET | `/user/following` | [`Get.userFollowing`](../src/features/followers/controllers/get-followers.ts) | Cache `following:{me}` → DB |
| GET | `/user/followers/:userId` | `Get.userFollowers` | Cache `followers:{userId}` → DB |
| PUT | `/user/follow/:followerId` | [`Add.follower`](../src/features/followers/controllers/follower-user.ts) | C counts + lists, S `add follower`, Q `addFollowerToDB`. `:followerId` is the user **being followed**. 400 if it is yourself or you already follow them. |
| PUT | `/user/unfollow/:followeeId/:followerId` | [`Remove.follower`](../src/features/followers/controllers/unfollow-user.ts) | C, Q `removeFollowerFromDB` |
| PUT | `/user/block/:followerId` | [`AddUser.block`](../src/features/followers/controllers/block-user.ts) | C `blocked`/`blockedBy`, Q `addBlockedUserToDB` |
| PUT | `/user/unblock/:followerId` | `AddUser.unblock` | C, Q `removeBlockedUserFromDB` |

## Images

Feature guide: [features/images.md](features/images.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/images/:userId` | [`Get.images`](../src/features/images/controllers/get-images.ts) | — | Mongo only |
| POST | `/images/profile` | [`Add.profileImage`](../src/features/images/controllers/add-image.ts) | `addImageSchema` {image} | U (public_id = userId, overwrite), C `profilePicture`, S `update user`, Q `addUserProfileImageToDB` |
| POST | `/images/background` | `Add.backgroundImage` | `addImageSchema` {image: data URL **or** an existing Openinary URL (`{OPENINARY_PUBLIC_URL}/t/...`, else 400)} | U (if data URL), C, S, Q `updateBGImageInDB` |
| DELETE | `/images/:imageId` | [`Delete.image`](../src/features/images/controllers/delete-image.ts) | — | S `delete image`, Q `removeImageFromDB` |
| DELETE | `/images/background/:bgImageId` | `Delete.backgroundImage` | — | C clears bg fields, S, Q `removeBackgroundImageFromDB` |

## Notifications

Feature guide: [features/notifications.md](features/notifications.md)

| Method | Path | Controller | Side effects |
|---|---|---|---|
| GET | `/notifications` | [`Get.notifications`](../src/features/notifications/controllers/get-notifications.ts) | Mongo only |
| PUT | `/notification/:notificationId` | [`Update.notification`](../src/features/notifications/controllers/update-notification.ts) | S `update notification`, Q `updateNotification` (mark read) |
| DELETE | `/notification/:notificationId` | [`Delete.notification`](../src/features/notifications/controllers/delete-notification.ts) | S `delete notification`, Q `deleteNotification` |

## Chat

Feature guide: [features/chat.md](features/chat.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/chat/message/conversation-list` | [`Get.conversationList`](../src/features/chat/controllers/get-chat-message.ts) | — | Last message per conversation |
| GET | `/chat/message/user/:receiverId` | `Get.messages` | — | All messages with the receiver |
| POST | `/chat/message` | [`Add.message`](../src/features/chat/controllers/add-chat-message.ts) | `addChatSchema` | U (optional image), S `message received` + `chat list`, C, Q `addChatMessageToDB`, E (if unread and enabled) → `{ conversationId }` |
| POST | `/chat/message/add-chat-users` | `Add.addChatUsers` | `{ userOne, userTwo }` (not validated) | C `chatUsers`, S `add chat users` |
| POST | `/chat/message/remove-chat-users` | `Add.removeChatUsers` | `{ userOne, userTwo }` | C, S `remove chat users` |
| PUT | `/chat/message/mark-as-read` | [`Update.message`](../src/features/chat/controllers/update-chat-message.ts) | `markChatSchema` {senderId, receiverId} | C, S `message read` + `chat list`, Q `markMessagesAsReadInDB` |
| PUT | `/chat/message/reaction` | [`Message.reaction`](../src/features/chat/controllers/add-message-reaction.ts) | `{ conversationId, messageId, reaction, type: 'add'\|'remove' }` (not validated) | C, S `message reaction`, Q `updateMessageReaction` |
| DELETE | `/chat/message/mark-as-deleted/:messageId/:senderId/:receiverId/:type` | [`Delete.markMessageAsDeleted`](../src/features/chat/controllers/delete-chat-message.ts) | — (`type`: `deleteForMe` \| `deleteForEveryone`) | C, S `message deleted` + `chat list`, Q `markMessageAsDeletedInDB` |

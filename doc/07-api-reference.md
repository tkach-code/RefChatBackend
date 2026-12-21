# 7. API reference

[← Real-time sockets](06-realtime-sockets.md) · [Index](README.md) · Next: [Email & media →](08-email-and-media.md)

- Base path: `/api/v1` (the root-level health and ops routes are the exception).
- Through the Kong gateway (`http://localhost:8000`, [13-api-gateway.md](13-api-gateway.md)): only `/api/v1`, `/health`, `/socket.io/` and `/media/t/` are reachable. The gateway may answer **429** (rate limit per IP: 10 a minute and 60 an hour on signup, signin and password reset, 300 a minute on the rest) or **413** (body over 1 MB, or over 50 MB on the endpoints that take a file) before the API sees the request. Every response has an `X-Request-ID`.
- Auth: 🔓 public · 🔒 requires the `session` cookie holding a valid JWT (see [02-request-lifecycle.md](02-request-lifecycle.md#22-authentication)).
- Sample requests: [`api/endpoints/*.http`](../api/endpoints), numbered in the order to run them. They use VS Code REST Client request variables (`# @name`) to pass ids between requests, and the second test user created at the end of `02-auth.http`.
- Ownership: endpoints that change or delete a post, notification, image or chat message answer **403** when it belongs to another user and **404** when it does not exist. A chat message can be deleted for everyone only by its author, and a message reaction needs the user to be part of the conversation.
- Privacy and blocks ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)): a user, post, or a post's comments and reactions that the current user may not see answer **404**, as if missing; lists leave them out. Chat with a user across a block answers **403**.
- Users in responses: another user is always the public view (no email, block lists or notification settings), and the current user's own profile is everything except `blockedBy` ([12.4](12-privacy-and-blocking.md#124-what-users-see-of-each-other)).
- **Side effects** legend: **M** = MongoDB write in the request · **C** = Redis cache write · **Q** = queue job · **S** = socket emit · **E** = email · **U** = Openinary upload.

## Ops and health (root, no prefix)

| Method | Path | Auth | Handler | Notes |
|---|---|---|---|---|
| GET | `/health` | 🔓 | [`healthRoutes`](../api/src/features/user/routes/healthRoutes.ts) | Plain-text pid + date. For load-balancer health checks. |
| GET | `/env` | 🔑 | `healthRoutes` | Prints `NODE_ENV` |
| GET | `/queues` | 🔑 | Bull Board | Queue dashboard (can retry and delete jobs) |
| GET | `/metrics` | 🔑 | [`metrics.ts`](../api/src/shared/globals/helpers/metrics.ts) | Prometheus metrics in the text format, for a Prometheus scraper (no UI). See [configuration §10.4](10-configuration-and-deployment.md#104-monitoring) |

🔑 = HTTP Basic auth with `OPS_USERNAME` / `OPS_PASSWORD` ([`ops-auth.ts`](../api/src/shared/globals/helpers/ops-auth.ts)). When `OPS_PASSWORD` is empty these pages are open in development and answer 404 everywhere else.

## Auth

Feature guide: [features/auth.md](features/auth.md)

| Method | Path | Auth | Controller | Body schema | Side effects |
|---|---|---|---|---|---|
| POST | `/signup` | 🔓 | [`SignUp.create`](../api/src/features/auth/controllers/signup.ts) | `signupSchema` {username 4–8, password 4–8, email, avatarColor, avatarImage (data URL)} | M `Auth` + `User` (in the request; 400 on a duplicate username or email), U, C `users:*` + `user`, sets cookie |
| POST | `/signin` | 🔓 | [`SignIn.read`](../api/src/features/auth/controllers/signin.ts) | `loginSchema` {username, password} | sets cookie (reads Mongo) |
| GET | `/signout` | 🔓 | [`SignOut.update`](../api/src/features/auth/controllers/signout.ts) | — | clears session |
| POST | `/forgot-password` | 🔓 | [`Password.create`](../api/src/features/auth/controllers/password.ts) | `emailSchema` {email} | Mongo token update, Q/E `forgotPasswordEmail` |
| POST | `/reset-password/:token` | 🔓 | `Password.update` | `passwordSchema` {password, confirmPassword} | Mongo save, Q/E confirmation |
| GET | `/currentuser` | 🔒 | [`CurrentUser.read`](../api/src/features/auth/controllers/current-user.ts) | — | → `{ token, isUser, user }` |

## User

Feature guide: [features/user.md](features/user.md)

| Method | Path | Controller | Body | Side effects / source |
|---|---|---|---|---|
| GET | `/user/all/:page` | [`Get.all`](../api/src/features/user/controllers/get-profile.ts) | — | Users (PAGE_SIZE 12, full pages; without the current user and the users in a block with them, also in `totalUsers`) + current user's followers. Cache → DB. |
| GET | `/user/profile` | `Get.profile` | — | Current user. Cache → DB. |
| GET | `/user/profile/:userId` | `Get.profileByUserId` | — | Cache → DB. 404 across a block |
| GET | `/user/profile/posts/:username/:userId/:uId` | `Get.profileAndPosts` | — | User + the posts the current user may see. 404 across a block |
| GET | `/user/profile/user/suggestions` | `Get.randomUserSuggestions` | — | Up to 10 random non-followed users |
| GET | `/user/profile/search/:query` | [`Search.user`](../api/src/features/user/controllers/search-user.ts) | — | Mongo regex on `Auth.username` |
| PUT | `/user/profile/change-password` | [`Update.password`](../api/src/features/user/controllers/change-password.ts) | `changePasswordSchema` | Mongo direct, Q/E `changePassword` |
| PUT | `/user/profile/basic-info` | [`Edit.info`](../api/src/features/user/controllers/update-basic-info.ts) | `basicInfoSchema` {quote, work, school, location} | C, Q `updateBasicInfoInDB` |
| PUT | `/user/profile/social-links` | `Edit.social` | `socialLinksSchema` | C, Q `updateSocialLinksInDB` |
| PUT | `/user/profile/settings` | [`UpdateSettings.notification`](../api/src/features/user/controllers/update-settings.ts) | `notificationSettingsSchema` | C, Q `updateNotificationSettings` |

## Posts

Feature guide: [features/post.md](features/post.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/post/all/:page` | [`Get.posts`](../api/src/features/post/controllers/get-posts.ts) | — | → `{ posts, totalPosts }` (PAGE_SIZE 10): only posts the current user may see; `totalPosts` counted in Mongo. Page N continues where the page N-1 this user was served ended (posts added since don't shift it); page 1 starts over |
| GET | `/post/images/:page` | `Get.postsWithImages` | — | posts with `imgId` or `gifUrl` |
| GET | `/post/videos/:page` | `Get.postsWithVideos` | — | posts with `videoId` |
| GET | `/post/:postId` | `Get.post` | — | → `{ post }`: one post, for a link or a notification. Cache → DB. 404 when it is missing or the current user may not see it; counters as in the feed |
| POST | `/post` | [`Create.post`](../api/src/features/post/controllers/create-post.ts) | `postSchema` (`privacy`: `Public` (default), `Followers` or `Private`) | S `add post` (to the post's audience), C, Q `addPostToDB` → 201 |
| POST | `/post/image/post` | `Create.postWithImage` | `postWithImageSchema` (image required) | U, S, C, Q `addPostToDB` + `addImageToDB` → 201 |
| POST | `/post/video/post` | `Create.postWithVideo` | `postWithVideoSchema` (video required) | U (video), S, C, Q → 201 |
| PUT | `/post/:postId` | [`Update.posts`](../api/src/features/post/controllers/update-post.ts) | `postSchema` (no `privacy`: kept) | C, S `update post` to the audience and `delete post` to everyone else, Q `updatePostInDB` |
| PUT | `/post/image/:postId` | `Update.postWithImage` | `postWithImageSchema` | Keep the existing image (imgId+imgVersion) or upload a new one |
| PUT | `/post/video/:postId` | `Update.postWithVideo` | `postWithVideoSchema` | Same, for video |
| DELETE | `/post/:postId` | [`Delete.post`](../api/src/features/post/controllers/delete-post.ts) | — | S `delete post`, C (removes the post, comments and reactions keys), Q `deletePostFromDB` |

## Reactions

Feature guide: [features/reactions.md](features/reactions.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/post/reactions/:postId` | [`Get.reactions`](../api/src/features/reactions/controllers/get-reactions.ts) | — | → `{ reactions, count }` |
| GET | `/post/single/reaction/username/:username/:postId` | `Get.singleReactionByUsername` | — | → `{ reactions: obj, count }` |
| GET | `/post/reactions/username/:username` | `Get.reactionsByUsername` | — | Mongo only |
| POST | `/post/reaction` | [`Add.reaction`](../api/src/features/reactions/controllers/add-reactions.ts) | `addReactionSchema` {postId, type (one of the six types), profilePicture?; userTo, previousReaction and postReactions are ignored}. 404 if the user may not see the post | C, Q `addReactionToDB` (→ notification + email) |
| DELETE | `/post/reaction/:postId/:previousReaction/:postReactions` | [`Remove.reaction`](../api/src/features/reactions/controllers/remove-reaction.ts) | — (only `postId` is used) | C, Q `removeReactionFromDB` |

## Comments

Feature guide: [features/comments.md](features/comments.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/post/comments/:postId` | [`Get.comments`](../api/src/features/comments/controllers/get-comments.ts) | — | → `{ comments }` |
| GET | `/post/commentsnames/:postId` | `Get.commentsNamesFromCache` | — | → `{ comments: { count, names } }` |
| GET | `/post/single/comment/:postId/:commentId` | `Get.singleComment` | — | → `{ comments: obj }` |
| POST | `/post/comment` | [`Add.comment`](../api/src/features/comments/controllers/add-comment.ts) | `addCommentSchema` {postId, comment, profilePicture?; userTo is ignored: the notification goes to the post's author}. 404 if the user may not see the post | C, Q `addCommentToDB` (→ notification + email) |

## Followers and blocking

Feature guide: [features/followers.md](features/followers.md)

| Method | Path | Controller | Side effects |
|---|---|---|---|
| GET | `/user/following` | [`Get.userFollowing`](../api/src/features/followers/controllers/get-followers.ts) | Cache `following:{me}` → DB |
| GET | `/user/followers/:userId` | `Get.userFollowers` | Cache `followers:{userId}` → DB. 404 across a block; users across a block left out (also from `/user/following`) |
| GET | `/user/blocked` | `Get.blockedUsers` | The users the current user blocked (`users`, each `publicUser`), cache → DB: the only place their names come from, since their profiles and search answer 404 across the block. Never who blocked the current user |
| PUT | `/user/follow/:followerId` | [`Add.follower`](../api/src/features/followers/controllers/follower-user.ts) | C counts + lists, S `add follower` (not to users across a block with the followee), Q `addFollowerToDB`. `:followerId` is the user **being followed**. 400 if it is yourself or you already follow them, 404 across a block. |
| PUT | `/user/unfollow/:followeeId/:followerId` | [`Remove.follower`](../api/src/features/followers/controllers/unfollow-user.ts) | C (Lua: both lists, counts only if the follow was there), Q `removeFollowerFromDB`. The follower is always the current user: `:followerId` is ignored |
| PUT | `/user/block/:followerId` | [`AddUser.block`](../api/src/features/followers/controllers/block-user.ts) | M `User.blocked`/`blockedBy` (in the request, first), C `blocked`/`blockedBy` (Lua, no duplicates), ends follows both ways (C, Q `removeFollowerFromDB` ×2). 400 for yourself or an invalid id |
| PUT | `/user/unblock/:followerId` | `AddUser.unblock` | M (in the request, first), C |

## Images

Feature guide: [features/images.md](features/images.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/images/:userId` | [`Get.images`](../api/src/features/images/controllers/get-images.ts) | — | Mongo, plus the post cache for privacy. 404 across a block; for others, images of posts they may not see (or whose post is gone) are left out |
| POST | `/images/profile` | [`Add.profileImage`](../api/src/features/images/controllers/add-image.ts) | `addImageSchema` {image} | U (public_id = userId, overwrite), C `profilePicture`, S `update user`, Q `addUserProfileImageToDB` |
| POST | `/images/background` | `Add.backgroundImage` | `addImageSchema` {image: data URL **or** an existing Openinary URL (`{OPENINARY_PUBLIC_URL}/t/...`, else 400)} | U (if data URL), C, S, Q `updateBGImageInDB` |
| DELETE | `/images/:imageId` | [`Delete.image`](../api/src/features/images/controllers/delete-image.ts) | — | S `delete image` (not to users across a block), Q `removeImageFromDB` |
| DELETE | `/images/background/:bgImageId` | `Delete.backgroundImage` | — | C clears bg fields, S, Q `removeBackgroundImageFromDB` |

## Notifications

Feature guide: [features/notifications.md](features/notifications.md)

| Method | Path | Controller | Side effects |
|---|---|---|---|
| GET | `/notifications` | [`Get.notifications`](../api/src/features/notifications/controllers/get-notifications.ts) | Mongo only |
| PUT | `/notification/:notificationId` | [`Update.notification`](../api/src/features/notifications/controllers/update-notification.ts) | S `update notification`, Q `updateNotification` (mark read) |
| DELETE | `/notification/:notificationId` | [`Delete.notification`](../api/src/features/notifications/controllers/delete-notification.ts) | S `delete notification`, Q `deleteNotification` |

## Chat

Feature guide: [features/chat.md](features/chat.md)

| Method | Path | Controller | Body | Side effects |
|---|---|---|---|---|
| GET | `/chat/message/conversation-list` | [`Get.conversationList`](../api/src/features/chat/controllers/get-chat-message.ts) | — | Last message per conversation, without conversations across a block |
| GET | `/chat/message/user/:receiverId` | `Get.messages` | — | All messages with the receiver. 403 across a block |
| POST | `/chat/message` | [`Add.message`](../api/src/features/chat/controllers/add-chat-message.ts) | `addChatSchema` | U (optional image), S `message received` + `chat list`, C, Q `addChatMessageToDB`, E (if unread and enabled) → `{ conversationId }`. 403 across a block |
| POST | `/chat/message/add-chat-users` | `Add.addChatUsers` | `chatUsersSchema` `{ userOne, userTwo }` (usernames; one must be the current user) | C `chatUsers`, S `add chat users` to the two users. 400 for a pair without the current user, 404 for an unknown user, 403 across a block |
| POST | `/chat/message/remove-chat-users` | `Add.removeChatUsers` | `chatUsersSchema` `{ userOne, userTwo }` | C, S `remove chat users` to the two users (not to the other user across a block). 400, 404 as above |
| PUT | `/chat/message/mark-as-read` | [`Update.message`](../api/src/features/chat/controllers/update-chat-message.ts) | `markChatSchema` {senderId, receiverId} | C, S `message read` + `chat list`, Q `markMessagesAsReadInDB`. Marks only what `senderId` sent to `receiverId` (in the cache as in Mongo); the events carry the conversation's last message |
| PUT | `/chat/message/reaction` | [`Message.reaction`](../api/src/features/chat/controllers/add-message-reaction.ts) | `{ conversationId, messageId, reaction, type: 'add'\|'remove' }` (not validated) | C, S `message reaction`, Q `updateMessageReaction`. 403 across a block |
| DELETE | `/chat/message/mark-as-deleted/:messageId/:senderId/:receiverId/:type` | [`Delete.markMessageAsDeleted`](../api/src/features/chat/controllers/delete-chat-message.ts) | — (`type`: `deleteForMe` \| `deleteForEveryone`) | C, S `message deleted` + `chat list`, Q `markMessageAsDeletedInDB` |

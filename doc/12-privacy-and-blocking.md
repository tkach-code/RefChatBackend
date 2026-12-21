# 12. Post privacy and blocking

The rules live in one module, [`visibility.ts`](../api/src/shared/globals/helpers/visibility.ts). Every read path, write path and socket event that shows one user's content to another goes through it. The privacy values are in [`post-privacy.ts`](../api/src/shared/globals/helpers/post-privacy.ts), which has no imports, so the post model and schemas can use it.

## 12.1 Rules

**Post privacy.** `privacy` is one of:

| Value | Who sees the post |
|---|---|
| `Public` | everyone |
| `Followers` | the author and the users who follow the author |
| `Private` | the author only |

- Creating a post without `privacy` (or with `''`/`null`) makes it `Public`.
- Updating a post without `privacy` keeps its current value.
- Any other value answers 400 (`Privacy must be one of Public, Followers, Private`), and the Mongo model has the same `enum`.
- A stored value outside the three (there are none after a fresh database) is treated like `Private`.

**Blocking works both ways.** While either user has blocked the other, the two are *hidden* from each other:

| Area | Effect |
|---|---|
| Profile | `GET /user/profile/:userId`, `/user/profile/posts/...`, `/user/followers/:userId` and `/images/:userId` answer **404** (`User not found`). The users are left out of `/user/all`, suggestions, search and both follow lists. |
| Posts | each other's posts are left out of every feed and profile, and **404** for anything addressed by post id |
| Comments, reactions | commenting or reacting on the other's posts answers **404** (`Post not found`). Their comments and reactions on *any* post are hidden from each other, including from `/post/commentsnames`, the reaction count and `/post/reactions/username/:username`. A post's `commentsCount` and `reactions` counters leave them out too. |
| Following | `PUT /user/follow/:id` answers **404**. Blocking ends any follow between the two, in both directions, with the counts. |
| Chat | sending a message, reading the messages (`GET /chat/message/user/:receiverId`) and reacting to a message answer **403** (`You cannot message this user`). The conversation is left out of both chat lists. |
| Live events | `add post`, `update post`, the `update like`/`update comment` relays, `update user`, `add follower`, `remove follower` and `delete image` do not reach the other user. Each gets an online list (`user online`) without the other, a fresh one right after the block or unblock. Chat-window events (`add/remove chat users`) go only to the two users of a pair. |

The blocked user gets no notification and never sees `blockedBy` (§12.4), and unblocking restores visibility. If both users blocked each other, both must unblock.

## 12.2 How it works

```mermaid
flowchart LR
    req[request] --> viewer["getViewer(currentUser)<br/>following, hidden ids, hidden usernames"]
    viewer --> post{"canSeePost(viewer, {userId, privacy})"}
    viewer --> user{"canSeeUser(viewer, id)"}
    post --> feed[feeds, profile posts, comment and reaction reads and writes, image gallery]
    user --> lists[profiles, user lists, search, follow lists]
    blk["hiddenUserIds(a)"] --> chat[follow, chat]
    aud["postAudience(post)"] --> sock[post socket events]
```

- **Viewer.** `getViewer(userId)` builds the viewer once per request:
  - `following`: the `following:{id}` list, or Mongo when that list is empty.
  - `hidden`: the union of `users:{id}.blocked` and `.blockedBy`, or the Mongo user when the hash is missing.
  - `hiddenUsernames`: the usernames of `hidden`, because comments and reactions name their author by username.
  - Checking only the viewer's own two lists covers both directions, since a block always writes `blocked` on one user and `blockedBy` on the other.
- **Post check.** `getPostAccess(postId)` reads `userId` and `privacy` from `posts:{id}`, else Mongo. `assertCanSeePost` turns "no such post" and "may not see it" into the same 404.
- **Feeds.** Each viewer sees a different subset of the one shared feed ZSET, so a page is not a fixed index range.
  - `postCache.getFeedFromCache(keep, skip, limit, after)` walks the feed newest first from where the viewer's previous page ended, reading only the fields `keep` needs, until the page is full ([04-redis-cache.md §4.4](04-redis-cache.md#44-pagination-and-ordering)).
  - When the feed is not cached, `postService.getFeed` runs the same rule as a Mongo filter, from the same position.
  - `totalPosts` comes from `postService.countFeed` in Mongo, so it can trail the cache by the few seconds a queued post job takes.
- **Image gallery.** Post images are also saved to the user's gallery (`addImageToDB`), with the `postId` of their post. For anyone but the owner, `/images/:userId` shows such an image only if the viewer may see that post, found with `getPostsAccess` (the Redis post hash first, so a post whose Mongo job has not run yet is known; a post found nowhere hides it). Other images (profile, background, post images saved before `postId`) are shown unless a post found in Mongo by `imgId` may not be seen. `getPostsAccess` reads the cache first, then Mongo for the rest.
- **Socket events.** `postAudience(post)` returns either `{ only: userIds }` (Followers: author plus followers; Private: author) or `{ allExcept: userIds }` (Public: everyone except the users in a block with the author).
  - `emitToAudience` sends to the matching `user:<id>` rooms. An empty `only` sends nothing, because `io.to([])` would reach every socket.
  - When an update narrows a post, `emitOutsideAudience` sends `delete post` to everyone outside the new audience, so their clients drop it.
  - The client-driven `reaction`/`comment` relays are dropped when the sender may not see the post. Otherwise they go to the post's audience minus the users in a block with the sender.
- **Counters.** A post's `commentsCount` and `reactions` are stored once for everyone. `withVisibleCounts(viewer, posts)` lowers them on the way out for a viewer who hides someone: two Mongo aggregates count the hidden users' comments, and their reactions by `countedType`, on the page's posts. They never go below zero. Feeds and profile posts apply it. Viewers who hide nobody skip it, at no cost. Mongo trails the cache by the seconds a queued job takes, so a comment or reaction that a hidden user has just added can show in the count for those seconds. An edited post's `update post` event follows the same rule: `onlineViewersInBlocks(audience)` finds the online audience members in `users:inBlocks`, each of them gets a copy with `withVisibleCounts` in their `user:<id>` room, and the rest of the audience gets the post as stored.
- **Notifications.** Comment and reaction notifications go to the post's author from `getPostAccess`. The `userTo` the client sends is ignored, so a blocked user can't aim a notification at the blocker through someone else's post. Notifications from before a block are kept but left out of every list (`getNotifications` matches `userFrom: { $nin: hidden }`), so they come back after an unblock. A block or unblock sends both users their list again (`insert notification` carries the whole list).
- **Block writes.**
  - Mongo is written first, in the request (`blockUserService`, no queue). It is what `hiddenUserIds` reads when a user's Redis hash is missing, so a block holds at once even for an evicted user.
  - `updateBlockedUserPropInCache` is one Lua script per user hash. It is atomic, never duplicates an id, and skips a user who is not cached (Mongo already has the block), so it can't create a half-filled hash.
  - `removeFollowInCache` (Lua: `LREM` both lists, lower both counts only if the follow was there) and `removeFollowerFromDB` (counts change only when the document was deleted) are safe to repeat. Unfollow uses them too.

## 12.3 Adding a read path

Anything that shows one user's content or profile to another must apply the rules:

1. Build the viewer with `getViewer(req.currentUser.userId)`.
2. For a user: `assertCanSeeUser(viewer, userId)` (404), or filter lists with `canSeeUser`.
3. For a post or anything addressed by post id: `await assertCanSeePost(viewer, postId)` (404). Filter post lists with `canSeePost`.
4. For comments, reactions and anything else that names its author by username: `withoutHiddenUsernames(viewer, items)`.
5. For a socket event about a post: `emitToAudience(io, await postAudience(post), event, ...)`. Never use `io.emit`.
6. For a user in a response or event: `publicUser(user)` when someone else sees it, `ownUser(user)` when the user does (§12.4). Never send a user document as it comes from the cache or Mongo.

In controller tests, replace the module with [`api/src/mocks/visibility.mock.ts`](../api/src/mocks/visibility.mock.ts) (see its header). Its lookups default to "no blocks, a Public post", and the rule functions are the real ones. [`privacy-and-blocking.test.ts`](../api/src/test/privacy-and-blocking.test.ts) covers each enforcement point, [`user-privacy.test.ts`](../api/src/test/user-privacy.test.ts) covers the user views, and [`visibility.test.ts`](../api/src/shared/globals/helpers/test/visibility.test.ts) covers the module.

## 12.4 What users see of each other

The cached user hash and the Mongo user hold private fields: the email, the block lists and the notification settings. [`user-view.ts`](../api/src/shared/globals/helpers/user-view.ts) has the two views that leave the server:

| View | Used for | Fields |
|---|---|---|
| `publicUser(user)` | any user shown to someone else: profiles, `/user/all`, suggestions, search, the `userProfile` of follow-list entries, `add follower`, `update user` to others, the users one blocked (`/user/blocked`, the only way to see them across the block, so they can be unblocked) | an allowlist (`PUBLIC_USER_FIELDS`): `_id`, `uId`, `username`, `avatarColor`, `profilePicture`, the three counters, `work`, `school`, `quote`, `location`, `social`, `bgImageId`, `bgImageVersion`, `createdAt` |
| `ownUser(user)` | the user's own profile, `/currentuser`, sign-in, `update user` to their own sockets | everything except `blockedBy` (and a password, if one were present) |

- `userViewFor(viewerId, user)` picks between them, for endpoints that take any user id.
- The public view is an allowlist, so a field added to the user later stays private until it is added there.
- `blockedBy` is never sent, not even to its owner, so a blocked user is not told. For the same reason the `blocked user id` / `unblocked user id` relays go only to the blocker's own sockets.
- Posts do not store the author's email. Comments, reactions and messages never did.
- Search projects only `_id`, `username`, `avatarColor` and `profilePicture`.

## 12.5 Not covered

Nothing known: every path that shows content or a profile goes through these rules.

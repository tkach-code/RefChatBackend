# Feature: Posts

[Index](../README.md) · [API reference](../07-api-reference.md#posts) · Source: [`api/src/features/post`](../../api/src/features/post)

| Part | Files |
|---|---|
| Routes | [`postRoutes.ts`](../../api/src/features/post/routes/postRoutes.ts) |
| Controllers | [`create-post.ts`](../../api/src/features/post/controllers/create-post.ts), [`get-posts.ts`](../../api/src/features/post/controllers/get-posts.ts), [`update-post.ts`](../../api/src/features/post/controllers/update-post.ts), [`delete-post.ts`](../../api/src/features/post/controllers/delete-post.ts) |
| Schemes | [`post.schemes.ts`](../../api/src/features/post/schemes/post.schemes.ts) (`postSchema`, `postWithImageSchema`, `postWithVideoSchema`) |
| Model | [`post.schema.ts`](../../api/src/features/post/models/post.schema.ts) |
| Interfaces | [`post.interface.ts`](../../api/src/features/post/interfaces/post.interface.ts) (`IPostDocument`, `IGetPostsQuery`, `ISavePostToCache`, `IPostJobData`) |
| Services | [`post.service.ts`](../../api/src/shared/services/db/post.service.ts), [`post.cache.ts`](../../api/src/shared/services/redis/post.cache.ts), [`post.queue.ts`](../../api/src/shared/services/queues/post.queue.ts), [`post.worker.ts`](../../api/src/shared/workers/post.worker.ts) |
| Socket | [`sockets/post.ts`](../../api/src/shared/sockets/post.ts) |
| Tests | [`controllers/test/`](../../api/src/features/post/controllers/test) |

## Post shape

`IPostDocument` fields: `post` (text), `bgColor`, `feelings`, `privacy` (`Public` \| `Followers` \| `Private`, validated; see [Privacy](#privacy)), `gifUrl`, `profilePicture`, `imgId`/`imgVersion`, `videoId`/`videoVersion`, `commentsCount`, `reactions {like, love, happy, wow, sad, angry}`, plus the author's denormalized `userId`, `username`, `email` and `avatarColor`.

The client builds the media URL as `{OPENINARY_PUBLIC_URL}/t/{imgId}` (or `{videoId}`): the id is the Openinary path, e.g. `posts/{uuid}.png`. The `*Version` field is the upload time in seconds and is not part of the URL.

## Create

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant Cr as Create
    participant CL as Openinary
    participant IO as socketIOPostObject
    participant PC as PostCache
    participant PQ as postQueue
    participant IQ as imageQueue
    C->>Cr: POST /post | /post/image/post | /post/video/post
    opt image / video
        Cr->>CL: uploadImage(image, 'posts') / uploadVideo(video, 'posts')
    end
    Cr->>Cr: build IPostDocument (_id = new ObjectId, counters = 0)
    Cr->>IO: emit('add post', post)
    Cr->>PC: savePostToCache → ZADD post {score: uId}, HSET posts:{id}, users:{me}.postsCount+1
    Cr->>PQ: addPostToDB {key: userId, value: post}
    opt image post
        Cr->>IQ: addImageToDB {key: userId, imgId, imgVersion}
    end
    Cr-->>C: 201
    PQ-->>PQ: worker → PostModel.create + User.postsCount $inc 1
```

## Read (feed)

`Get.posts`, `postsWithImages` and `postsWithVideos` use `PAGE_SIZE = 10` and return only the posts the current user may see ([privacy and blocking](../12-privacy-and-blocking.md)).

- A page starts where the viewer's previous page ended (`feedPages:{viewerId}:{kind}`, see [04-redis-cache.md §4.4](../04-redis-cache.md#44-pagination-and-ordering)), so deep pages cost about as much as the first. Page 1 starts over.
- Cache: `postCache.getFeedFromCache(keep, skip, limit, after)` walks the `post` ZSET newest first and keeps the posts that pass `keep`: visibility, plus the kind of feed. It returns `null` when the feed is not cached.
- Mongo: `postService.getFeed(viewer, kind, skip, limit, after)`, the same rule as a filter, sorted by `{createdAt: -1, _id: -1}`.
- Images: (`imgId` and `imgVersion`) or `gifUrl` in the cache; `imgId` or `gifUrl` not empty in Mongo.
- Videos: `videoId` (and `videoVersion` in the cache).
- Only `/post/all` returns `totalPosts`: `postService.countFeed`, counted in Mongo (it can trail the cache by a few seconds).
- `commentsCount` and `reactions` leave out the comments and reactions of users in a block with the viewer (`withVisibleCounts`, see [12.2](../12-privacy-and-blocking.md#122-how-it-works)). Profile posts do the same.

## Read (one post)

`Get.post` (`GET /post/:postId`) sends one post, for a link or a notification that points to it. `assertCanSeePost` answers 404 first when the post is missing or the current user may not see it, so a hidden post looks the same as a missing one. Then `postCache.getPostFromCache(postId)` (the `posts:{postId}` hash), else `postService.getPostById(postId)`, and the counters go through `withVisibleCounts` as in the feed.

## Privacy

`privacy` is `Public` (the default when left out on create), `Followers` or `Private`; anything else answers 400. An update that leaves it out keeps the current value. `add post` and `update post` go only to the users who may see the post, and an update sends `delete post` to everyone else. See [12-privacy-and-blocking.md](../12-privacy-and-blocking.md).

## Update

| Endpoint | Behaviour |
|---|---|
| `PUT /post/:postId` | Overwrites the text fields, keeps `imgId`/`imgVersion` from the body, and clears video fields. |
| `PUT /post/image/:postId` | If the body has `imgId` and `imgVersion`, the update keeps that image. Otherwise it uploads `image` and replaces it. |
| `PUT /post/video/:postId` | Same, for `videoId`/`videoVersion` vs `video`. |

All three call `postCache.updatePostInCache` (HSET fields, then `HGETALL`), emit `update post` with `(post, 'posts')` (viewers who hide someone get their own counts, see [privacy](../12-privacy-and-blocking.md)) and queue `updatePostInDB` (`$set`). A new image also queues `addImageToDB`.

## Delete

`DELETE /post/:postId`:

1. Emits `delete post`.
2. Cache: `ZREM post`, `DEL posts:{id}`, `comments:{id}`, `reactions:{id}` and `reactionVersions:{id}`, and decrements `postsCount`.
3. Queues `deletePostFromDB`, which deletes the post, its `Comment` and `Reaction` documents and (if nothing else uses it) its image or video in Openinary, and decrements `postsCount` only if the post was still there.

Only the author can delete a post (403 otherwise).

# Feature: Comments

[Index](../README.md) · [API reference](../07-api-reference.md#comments) · Source: [`api/src/features/comments`](../../api/src/features/comments)

| Part | Files |
|---|---|
| Routes | [`commentRoutes.ts`](../../api/src/features/comments/routes/commentRoutes.ts) |
| Controllers | [`add-comment.ts`](../../api/src/features/comments/controllers/add-comment.ts), [`get-comments.ts`](../../api/src/features/comments/controllers/get-comments.ts) |
| Schemes | [`comment.ts`](../../api/src/features/comments/schemes/comment.ts) |
| Model | [`comment.schema.ts`](../../api/src/features/comments/models/comment.schema.ts) |
| Interfaces | [`comment.interface.ts`](../../api/src/features/comments/interfaces/comment.interface.ts) (`ICommentDocument`, `ICommentJob`, `ICommentNameList`, `IQueryComment`) |
| Services | [`comment.service.ts`](../../api/src/shared/services/db/comment.service.ts), [`comment.cache.ts`](../../api/src/shared/services/redis/comment.cache.ts), [`comment.queue.ts`](../../api/src/shared/services/queues/comment.queue.ts), [`comment.worker.ts`](../../api/src/shared/workers/comment.worker.ts) |

## Add a comment

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Add.comment
    participant CC as CommentCache
    participant CQ as commentQueue
    participant CS as commentService
    participant M as MongoDB
    C->>A: POST /post/comment {postId, comment, profilePicture}
    A->>A: assertCanSeePost (404 if not), userTo = post author
    A->>CC: LPUSH comments:{postId} JSON, posts:{postId}.commentsCount + 1
    A->>CQ: addCommentToDB {postId, userTo, userFrom, username, comment}
    A-->>C: 200
    CQ->>CS: addCommentToDB
    CS->>M: Post.exists? (if not: job delayed 5 s, up to 10 min)
    CS->>M: Comment.updateOne({_id}, $setOnInsert, upsert)
    CS->>M: Comment.countDocuments({postId}) → n
    par
        CS->>M: Post $max commentsCount: n
        CS->>CS: userCache.getUserFromCache(userTo)
    end
    opt userTo.notifications.comments && userFrom != userTo
        CS->>M: insertNotificationOnce ('comment')
        CS-->>C: socket 'insert notification'
        CS->>CS: emailQueue 'commentsEmail' (only for a new notification)
    end
```

The job is safe to retry and waits for its post when it runs first; see [queues §5.4](../05-queues-and-workers.md#54-worker-pattern).

There is no edit or delete for comments. Clients also emit the socket event `comment`, which is relayed as `update comment` to the users who may see the post. The reads answer 404 for a post the user may not see and leave out comments by users across a block ([privacy and blocking](../12-privacy-and-blocking.md)).

## Reads

| Endpoint | Response | Cache | DB |
|---|---|---|---|
| `/post/comments/:postId` | `comments: ICommentDocument[]` (newest first) | `LRANGE comments:{postId}` | match `postId`, sort `createdAt -1` |
| `/post/commentsnames/:postId` | `comments: { count, names[] }` | names from the list + `LLEN` | `$group` with `$addToSet username` (unique) |
| `/post/single/comment/:postId/:commentId` | `comments: ICommentDocument` | find by `_id` in the list | match `_id` |

Note that the two paths differ: the cache path returns every username, including repeats. The DB path returns unique names.

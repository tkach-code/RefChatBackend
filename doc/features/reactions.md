# Feature: Reactions

[Index](../README.md) · [API reference](../07-api-reference.md#reactions) · Source: [`src/features/reactions`](../../src/features/reactions)

| Part | Files |
|---|---|
| Routes | [`reactionRoutes.ts`](../../src/features/reactions/routes/reactionRoutes.ts) |
| Controllers | [`add-reactions.ts`](../../src/features/reactions/controllers/add-reactions.ts), [`get-reactions.ts`](../../src/features/reactions/controllers/get-reactions.ts), [`remove-reaction.ts`](../../src/features/reactions/controllers/remove-reaction.ts) |
| Schemes | [`reactions.ts`](../../src/features/reactions/schemes/reactions.ts) (`addReactionSchema`; `removeReactionSchema` is defined but unused) |
| Model | [`reaction.schema.ts`](../../src/features/reactions/models/reaction.schema.ts) |
| Interfaces | [`reaction.interface.ts`](../../src/features/reactions/interfaces/reaction.interface.ts) (`IReactionDocument`, `IReactions`, `IReactionJob`, `IQueryReaction`) |
| Services | [`reaction.service.ts`](../../src/shared/services/db/reaction.service.ts), [`reaction.cache.ts`](../../src/shared/services/redis/reaction.cache.ts), [`reaction.queue.ts`](../../src/shared/services/queues/reaction.queue.ts), [`reaction.worker.ts`](../../src/shared/workers/reaction.worker.ts) |

## Model

Each user has at most one reaction per post. Reaction types: `like`, `love`, `happy`, `wow`, `sad`, `angry`. Counters are kept in `Post.reactions` (Mongo) and `posts:{id}.reactions` (Redis), and the individual reactions are kept in the `Reaction` collection and the `reactions:{postId}` list.

**The client computes the new counters.** Requests carry `postReactions` (the full `IReactions` object after the change) and `previousReaction` (the type being replaced, or empty).

## Add or change a reaction

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Add.reaction
    participant RC as ReactionCache
    participant RQ as reactionQueue
    participant RS as reactionService
    participant M as MongoDB
    C->>A: POST /post/reaction {userTo, postId, type, previousReaction, postReactions, profilePicture}
    A->>RC: savePostReactionToCache
    Note right of RC: if previousReaction → remove user's old item from reactions:{postId}<br/>LPUSH reactions:{postId} new JSON<br/>HSET posts:{postId}.reactions = postReactions
    A->>RQ: addReactionToDB (IReactionJob)
    A-->>C: 200
    RQ->>RS: addReactionDataToDB
    par
        RS->>M: Reaction.replaceOne({postId, type: previousReaction, username}, obj, upsert)
        RS->>M: Post.findOneAndUpdate $inc reactions.{previous} -1, reactions.{type} +1
        RS->>RS: userCache.getUserFromCache(userTo)
    end
    opt userTo.notifications.reactions && userTo != userFrom
        RS->>M: insertNotification (type 'reactions')
        RS-->>C: socket 'insert notification'
        RS->>RS: emailQueue 'reactionsEmail'
    end
```

Clients also emit the socket event `reaction`, which the server rebroadcasts as `update like` (see [sockets](../06-realtime-sockets.md)).

## Remove

`DELETE /post/reaction/:postId/:previousReaction/:postReactions`. `postReactions` is a **URL-encoded JSON object** that is passed to `JSON.parse`, so malformed input throws.

- Cache: remove the user's reaction from the list, then `HSET` the counters.
- Queue `removeReactionFromDB` → `Reaction.deleteOne({postId, type, username})` + `$inc reactions.{previous} -1`.

## Reads

| Endpoint | Cache | DB |
|---|---|---|
| `/post/reactions/:postId` | `LRANGE reactions:{postId}` + `LLEN` | aggregate by `postId` |
| `/post/single/reaction/username/:username/:postId` | finds the item by `postId` and `username` (username compared exactly as given) | match by `postId` and normalized `username` |
| `/post/reactions/username/:username` | — | match by normalized `username` |

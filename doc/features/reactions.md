# Feature: Reactions

[Index](../README.md) · [API reference](../07-api-reference.md#reactions) · Source: [`api/src/features/reactions`](../../api/src/features/reactions)

| Part | Files |
|---|---|
| Routes | [`reactionRoutes.ts`](../../api/src/features/reactions/routes/reactionRoutes.ts) |
| Controllers | [`add-reactions.ts`](../../api/src/features/reactions/controllers/add-reactions.ts), [`get-reactions.ts`](../../api/src/features/reactions/controllers/get-reactions.ts), [`remove-reaction.ts`](../../api/src/features/reactions/controllers/remove-reaction.ts) |
| Schemes | [`reactions.ts`](../../api/src/features/reactions/schemes/reactions.ts) (`addReactionSchema`) |
| Model | [`reaction.schema.ts`](../../api/src/features/reactions/models/reaction.schema.ts) |
| Interfaces | [`reaction.interface.ts`](../../api/src/features/reactions/interfaces/reaction.interface.ts) (`IReactionDocument`, `IReactions`, `IReactionJob`, `IQueryReaction`) |
| Services | [`reaction.service.ts`](../../api/src/shared/services/db/reaction.service.ts), [`reaction.cache.ts`](../../api/src/shared/services/redis/reaction.cache.ts), [`reaction.queue.ts`](../../api/src/shared/services/queues/reaction.queue.ts), [`reaction.worker.ts`](../../api/src/shared/workers/reaction.worker.ts) |

## Model

Each user has at most one reaction per post. Reaction types: `like`, `love`, `happy`, `wow`, `sad`, `angry`. Counters are kept in `Post.reactions` (Mongo) and `posts:{id}.reactions` (Redis), and the individual reactions are kept in the `Reaction` collection and the `reactions:{postId}` list.

**The server computes the counters.** It finds the user's current reaction itself (in `reactions:{postId}` for Redis, in the `Reaction` collection for Mongo), so `previousReaction` and `postReactions` sent by older clients are accepted but ignored. `type` must be one of the six types ([`reaction-counts.ts`](../../api/src/shared/globals/helpers/reaction-counts.ts)).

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
    C->>A: POST /post/reaction {postId, type, profilePicture}
    A->>A: assertCanSeePost (404 if not), userTo = post author
    A->>RC: savePostReactionToCache
    Note right of RC: one Lua script: LREM the user's old item, LPUSH the new JSON,<br/>posts:{postId}.reactions −1 old, +1 new, next version in reactionVersions:{postId}
    A->>RQ: addReactionToDB (IReactionJob with version)
    A-->>C: 200
    RQ->>RS: addReactionDataToDB
    RS->>M: Post.exists? (if not: job delayed 5 s, up to 10 min)
    RS->>M: Reaction.findOneAndUpdate({postId, username, version ≤ job's}, $set obj + version, upsert) (countedType '' when new)
    Note right of RS: a newer change is stored: duplicate key, job ends here
    RS->>M: Reaction.findOneAndUpdate({_id, version, countedType ≠ type}, countedType = type) → old countedType
    par
        RS->>M: if claimed: Post $inc reactions.{old countedType} -1, reactions.{type} +1
        RS->>RS: userCache.getUserFromCache(userTo)
    end
    opt userTo.notifications.reactions && userTo != userFrom
        RS->>M: insertNotificationOnce (type 'reactions')
        RS-->>C: socket 'insert notification'
        RS->>RS: emailQueue 'reactionsEmail' (only for a new notification)
    end
```

`countedType` makes the job safe to retry: only the run that switches it changes the counters. `version` makes it safe to run out of order: a change older than the stored one is skipped, so a remove that runs before the add it undoes still wins. See [queues §5.4](../05-queues-and-workers.md#54-worker-pattern).

Clients also emit the socket event `reaction`, which the server relays as `update like` to the users who may see the post (see [sockets](../06-realtime-sockets.md)). The reads answer 404 for a post the user may not see and leave out reactions by users across a block ([privacy and blocking](../12-privacy-and-blocking.md)).

## Remove

`DELETE /post/reaction/:postId/:previousReaction/:postReactions`. Only `postId` is used; the other two segments are kept so existing clients still match the route.

- Cache: remove the user's reaction from the list and decrement its counter (the same Lua script, which also takes the change's version).
- Queue `removeReactionFromDB` → unless a newer change is stored, turn the user's document into a removal marker (`type: ''`, the job's `version`; inserted if the add has not run yet), then `$inc reactions.{its countedType} -1` in the run that clears `countedType` (its `type` for a reaction saved before `countedType` existed; nothing if it was never counted). The reads below leave markers out.

## Reads

| Endpoint | Cache | DB |
|---|---|---|
| `/post/reactions/:postId` | `LRANGE reactions:{postId}` + `LLEN` | aggregate by `postId` |
| `/post/single/reaction/username/:username/:postId` | finds the item by `postId` and `username` (username compared exactly as given) | match by `postId` and normalized `username` |
| `/post/reactions/username/:username` | — | match by normalized `username` |

# 11. Extending the project: recipes

[← Configuration & deployment](10-configuration-and-deployment.md) · [Index](README.md) · Next: [Privacy and blocking →](12-privacy-and-blocking.md)

Each recipe lists the files to touch, in order, and follows the conventions already in the code. Use the "bookmarks" feature (users saving posts) as an example throughout.

## Contents

- [Add a feature module](#add-a-feature-module)
- [Add an endpoint to an existing feature](#add-an-endpoint-to-an-existing-feature)
- [Add a background job](#add-a-background-job)
- [Add a cache class or key](#add-a-cache-class-or-key)
- [Add a socket event](#add-a-socket-event)
- [Add a notification type](#add-a-notification-type)
- [Add an email](#add-an-email)
- [Add an environment variable](#add-an-environment-variable)
- [Write the controller tests](#write-the-controller-tests)
- [Checklist before opening a PR](#checklist-before-opening-a-pr)

---

## Add a feature module

```mermaid
flowchart LR
    A[1 alias] --> B[2 interfaces] --> C[3 model] --> D[4 scheme] --> E[5 DB service] --> F[6 cache] --> G[7 worker + queue] --> H[8 controllers] --> I[9 routes] --> J[10 mount in routes.ts] --> K[11 tests + .http]
```

1. **Path alias.** Add `"@bookmark/*": ["src/features/bookmarks/*"]` to [`tsconfig.json`](../api/tsconfig.json) `paths` **and** `'@bookmark/(.*)': ['<rootDir>/src/features/bookmarks/$1']` to [`jest.config.ts`](../api/jest.config.ts) `moduleNameMapper`.
2. **Interfaces.** Create `api/src/features/bookmarks/interfaces/bookmark.interface.ts` with `IBookmarkDocument extends Document` and `IBookmarkJob` (the queue payload).
3. **Model.** Create `models/bookmark.schema.ts`. Follow the existing convention and give the collection name explicitly: `model<IBookmarkDocument>('Bookmark', schema, 'Bookmark')`. Index the foreign keys. Use `default: Date.now` (no parentheses).
4. **Validation.** Create `schemes/bookmark.ts` exporting a Joi `ObjectSchema`. Every body key the client sends must be listed, because unknown keys are rejected.
5. **DB service.** Create `api/src/shared/services/db/bookmark.service.ts` with the class and `export const bookmarkService = new BookmarkService()`. Put all Mongoose queries here.
6. **Cache** (if the data is hot). See [Add a cache class or key](#add-a-cache-class-or-key).
7. **Worker and queue.** See [Add a background job](#add-a-background-job).
8. **Controllers.** Create `controllers/add-bookmark.ts`, and so on:

   ```ts
   const bookmarkCache: BookmarkCache = new BookmarkCache();

   export class Add {
     @joiValidation(addBookmarkSchema)
     public async bookmark(req: Request, res: Response): Promise<void> {
       const { postId } = req.body;
       const data: IBookmarkDocument = { _id: new ObjectId(), postId, userId: req.currentUser!.userId, createdAt: new Date() } as IBookmarkDocument;
       await bookmarkCache.saveBookmarkToCache(`${req.currentUser!.userId}`, data);   // cache first
       bookmarkQueue.addBookmarkJob('addBookmarkToDB', { key: `${req.currentUser!.userId}`, value: data }); // persist async
       res.status(HTTP_STATUS.CREATED).json({ message: 'Bookmark added' });
     }
   }
   ```

   - Never use `this` inside handlers; call helpers as `Add.prototype.helper(...)`.
   - Throw `BadRequestError` / `NotAuthorizedError` / … from `@global/helpers/error-handler`.
   - Before changing or deleting a user-owned record, check its owner with `assertOwner(ownerId, req.currentUser!.userId, 'Bookmark')` from [`@global/helpers/ownership`](../api/src/shared/globals/helpers/ownership.ts) (404 if missing, 403 if someone else's).
   - For reads, use cache first and fall back to the DB service when the result is empty.
   - If other users should see the change live, emit a socket event (see below).
9. **Routes.** Create `routes/bookmarkRoutes.ts`, copying [`commentRoutes.ts`](../api/src/features/comments/routes/commentRoutes.ts):

   ```ts
   class BookmarkRoutes {
     private router: Router;
     constructor() { this.router = express.Router(); }
     public routes(): Router {
       this.router.post('/post/bookmark', authMiddleware.checkAuthentication, Add.prototype.bookmark);
       return this.router;
     }
   }
   export const bookmarkRoutes: BookmarkRoutes = new BookmarkRoutes();
   ```
10. **Mount.** In [`api/src/routes.ts`](../api/src/routes.ts) add `app.use(BASE_PATH, authMiddleware.verifyUser, bookmarkRoutes.routes());`.
11. **Tests and samples.** Add `controllers/test/*.test.ts` (see [below](#write-the-controller-tests)), an `api/src/mocks/bookmark.mock.ts` if needed, and `api/endpoints/NN-bookmark.http` (numbered after the files it depends on). Update [07-api-reference.md](07-api-reference.md) and add a `doc/features/bookmarks.md` page.

## Add an endpoint to an existing feature

1. Add a Joi schema to the feature's `schemes/` file (when there is a body).
2. Add a method to an existing controller class, or create a new controller file named `verb-noun.ts`.
3. Register it in the feature's `routes/*Routes.ts` with `authMiddleware.checkAuthentication`.
4. Watch for **route ordering and collisions**. Feature routers share `/api/v1`, and paths like `/user/...` appear in both [`followerRoutes`](../api/src/features/followers/routes/followerRoutes.ts) and [`userRoutes`](../api/src/features/user/routes/userRoutes.ts). Routers are mounted in the order given in `routes.ts`, and the first match wins.
5. If it shows one user's content or profile to another, apply the privacy and block rules ([12-privacy-and-blocking.md §12.3](12-privacy-and-blocking.md#123-adding-a-read-path)).
6. Add a test, an `.http` sample and an API reference row.

## Add a background job

To add to an existing queue, for example `posts`:

1. **Payload type.** Add fields to `IPostJobData`, or create a new interface. A new interface must be added to the `IBaseJobData` union in [`base.queue.ts`](../api/src/shared/services/queues/base.queue.ts).
2. **DB service method.** Add, for example, `postService.archivePost(...)`.
3. **Worker method** in [`post.worker.ts`](../api/src/shared/workers/post.worker.ts), copying the try / `await job.updateProgress(100)` / catch-log-and-`throw` shape. Workers return a promise and take no `done` callback (BullMQ processors are promise-based).
4. **Register** it in the queue constructor: `this.processJob('archivePostInDB', 5, postWorker.archivePost);`
5. **Enqueue** it from the controller: `postQueue.addPostJob('archivePostInDB', { key, value })`.

To create a new queue:

```ts
// api/src/shared/services/queues/bookmark.queue.ts
class BookmarkQueue extends BaseQueue {
  constructor() {
    super('bookmarks');                                   // BullMQ queue name (also shown in Bull Board)
    this.processJob('addBookmarkToDB', 5, bookmarkWorker.addBookmarkToDB);
  }
  public addBookmarkJob(name: string, data: IBookmarkJob): void {
    this.addJob(name, data);
  }
}
export const bookmarkQueue: BookmarkQueue = new BookmarkQueue();
```

Then import it in [`api/src/worker.ts`](../api/src/worker.ts) (`import '@service/queues/bookmark.queue';`), so the separate worker process runs it too. [`worker.test.ts`](../api/src/test/worker.test.ts) fails until you do.

Remember:

- Jobs run in every process that runs workers: each API process by default, or only the `worker.ts` processes when the API has `RUN_WORKERS=false`.
- A job that notifies users emits through `socketIONotificationObject`, which works in both kinds of process. Don't import another socket object (`socketIOPostObject` and so on) in a worker or DB service: it is unset in a worker process.
- Jobs in different queues are not ordered: don't rely on another queue's job having run. A job that needs its post can throw `PostNotSavedError` before writing anything and call `waitForPost` in its worker, like the comment and reaction jobs ([05-queues-and-workers.md §5.4](05-queues-and-workers.md#54-worker-pattern)).
- Jobs are retried 3 times on failure, and a retry runs again from the start after a partial run, so make worker logic **idempotent**. Use `upsert`, `$addToSet`, or `$ne` guards like [`block-user.service.ts`](../api/src/shared/services/db/block-user.service.ts), recompute counters instead of incrementing where you can, and claim a one-time change with a conditional update (see `countedType` in [`reaction.service.ts`](../api/src/shared/services/db/reaction.service.ts)).
- A job name must be registered with `processJob`. Otherwise its jobs fail with `No processor registered for job …` after 3 attempts.

## Add a cache class or key

1. Create `api/src/shared/services/redis/bookmark.cache.ts` with `class BookmarkCache extends BaseCache { constructor() { super('bookmarkCache'); } … }`.
2. Use `this.client` (the shared connection, already connected at startup; don't connect it yourself). In every method, wrap the body in try/catch, `log.error`, and throw `ServerError('Server error. Try again.')`.
3. Pick a key that follows the scheme in [04-redis-cache.md](04-redis-cache.md#42-key-schema): `bookmarks:{userId}` as a LIST of ids or JSON, or a ZSET if you need ordering or paging.
4. Serialize objects with `JSON.stringify` and parse with `Helpers.parseJson`.
5. Use `multi()` for multi-command updates, and **`await multi.exec()`**.
6. Document the new key in the key-schema table.

## Add a socket event

**Server → client** (most common): import an existing emitter and emit after the cache write, only to the users who may see the event ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)). Don't use a plain `io.emit`: it reaches every socket, including users in a block.

```ts
import { socketIOPostObject } from '@socket/post';
import { emitToAudience, postAudience, userAudience } from '@global/helpers/visibility';
import { userRoom } from '@socket/auth';

emitToAudience(socketIOPostObject, await postAudience(post), 'add bookmark', data); // about a post
emitToAudience(socketIOPostObject, await userAudience(userId), 'profile viewed', data); // about a user
socketIOPostObject.to(userRoom(userId)).emit('bookmark saved', data); // for one user only
```

To give a new domain its own handler:

1. Create `api/src/shared/sockets/bookmark.ts` with `export let socketIOBookmarkObject: Server;` and a handler class whose constructor or `listen(io)` assigns it. Copy [`sockets/image.ts`](../api/src/shared/sockets/image.ts) for emit-only use, or [`sockets/post.ts`](../api/src/shared/sockets/post.ts) when you also listen for client events.
2. Create it and call `listen()` in `ChatServer.socketIOConnections` in [`setupServer.ts`](../api/src/setupServer.ts).
3. In tests, set the emitter through the handler, `new SocketIOXHandler(new Server())` (see [09-testing.md](09-testing.md)).

**Client → server:** add `socket.on('event', handler)` inside the handler's `io.on('connection')`.

Each socket joins its user's room (`userRoom(userId)`) when it connects, so `io.to(userRoom(id))` reaches all of one user's sockets in every API process. The existing events go only to their audience this way; see [06-realtime-sockets.md](06-realtime-sockets.md) for who gets each one.

## Add a notification type

Follow [`comment.service.ts`](../api/src/shared/services/db/comment.service.ts):

1. **User setting.** Add a boolean to `User.notifications` in [`user.schema.ts`](../api/src/features/user/models/user.schema.ts), to `INotificationSettings`, to `notificationSettingsSchema` in [`info.ts`](../api/src/features/user/schemes/info.ts), and to the signup defaults in [`signup.ts`](../api/src/features/auth/controllers/signup.ts) `userData()`.
2. **In the DB service**, after persisting the entity, inside the worker flow:

   ```ts
   const userTo = await userCache.getUserFromCache(userToId);
   if (userTo?.notifications.bookmarks && userFrom !== userToId) {
     const { inserted, notifications } = await notificationService.insertNotificationOnce({
       userFrom, userTo: userToId, message: `${username} bookmarked your post.`,
       notificationType: 'bookmarks', entityId: postObjectId, createdItemId: bookmarkObjectId,
       createdAt: new Date(), comment: '', reaction: '', post: post.post, imgId: post.imgId!, imgVersion: post.imgVersion!, gifUrl: post.gifUrl!
     });
     socketIONotificationObject.to(userRoom(userToId)).emit('insert notification', notifications, { userTo: userToId });
     if (inserted) {   // a retried job finds the notification saved: don't email twice
       const template = notificationTemplate.notificationMessageTemplate({ username: userTo.username!, message: '…', header: 'Bookmark Notification' });
       emailQueue.addEmailJob('bookmarksEmail', { receiverEmail: userTo.email!, template, subject: '…' });
     }
   }
   ```
3. **Register** `'bookmarksEmail'` in [`email.queue.ts`](../api/src/shared/services/queues/email.queue.ts).
4. Document the type in [features/notifications.md](features/notifications.md).

## Add an email

See [08-email-and-media.md → Adding a new email](08-email-and-media.md#adding-a-new-email). Make sure the `.ejs` file reaches `api/build/` in production.

## Add an environment variable

1. Add a property, plus `this.X = process.env.X || ''` in the constructor, in [`api/src/config.ts`](../api/src/config.ts).
2. Add it to [`api/.env.development.example`](../api/.env.development.example).
3. Set it in every deployed environment (see [10-configuration-and-deployment.md](10-configuration-and-deployment.md#103-deployment)).
4. Document it in the env-var table.

## Write the controller tests

Template, based on the existing tests:

```ts
import { Request, Response } from 'express';
import { Server } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import { postMockRequest, postMockResponse } from '@root/mocks/post.mock';
import * as postServer from '@socket/post';
import { Add } from '@bookmark/controllers/add-bookmark';
import { BookmarkCache } from '@service/redis/bookmark.cache';
import { bookmarkQueue } from '@service/queues/bookmark.queue';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/bookmark.cache');

new postServer.SocketIOPostHandler(new Server());

describe('Add.bookmark', () => {
  beforeEach(() => jest.restoreAllMocks());
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers(); });

  it('rejects an invalid body', async () => {
    const req = postMockRequest({} as any, authUserPayload) as Request;
    await expect(Add.prototype.bookmark(req, postMockResponse())).rejects.toMatchObject({ statusCode: 400 });
  });

  it('caches, enqueues and responds 201', async () => {
    const req = postMockRequest({ postId: '60263f14648fed5246e322d9' } as any, authUserPayload) as Request;
    const res: Response = postMockResponse();
    jest.spyOn(BookmarkCache.prototype, 'saveBookmarkToCache');
    jest.spyOn(bookmarkQueue, 'addBookmarkJob');

    await Add.prototype.bookmark(req, res);

    expect(BookmarkCache.prototype.saveBookmarkToCache).toHaveBeenCalled();
    expect(bookmarkQueue.addBookmarkJob).toHaveBeenCalledWith('addBookmarkToDB', expect.objectContaining({ key: authUserPayload.userId }));
    expect(res.status).toHaveBeenCalledWith(201);
  });
});
```

## Checklist before opening a PR

- [ ] Alias added in **both** `tsconfig.json` and `jest.config.ts` (if new).
- [ ] `npm run lint:check`, `npm run prettier:check` and `npm test` pass (or `make check`).
- [ ] `npm run build` succeeds: `tsc` is strict, with `noImplicitAny`.
- [ ] New job names registered with `processJob`. New payload types added to `IBaseJobData`.
- [ ] Redis writes awaited (including `multi.exec()`).
- [ ] Content shown to other users goes through `@global/helpers/visibility`, post events through `emitToAudience`, and users sent to others through `publicUser` ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)).
- [ ] New socket events, keys, jobs and endpoints documented in `doc/`.
- [ ] `api/endpoints/*.http` sample added.

# api/CLAUDE.md

The backend. npm scripts run here or from the root as `npm --prefix api run <script>`; `api/.env` comes from `.env.development.example` (`make setup`). Architecture docs: `doc/01`–`doc/13`, recipes for adding things in `doc/11-extending.md`.

## Structure

- **Path aliases** replace relative imports: `@auth`, `@user`, `@post`, `@reaction`, `@comment`, `@follower`, `@notification`, `@image`, `@chat` (→ `src/features/<name>`), `@global` (`src/shared/globals`), `@service` (`src/shared/services`), `@socket` (`src/shared/sockets`), `@worker` (`src/shared/workers`), `@root` (`src`). A new alias goes in **both** `tsconfig.json` `paths` and `jest.config.ts` `moduleNameMapper`.
- **Bootstrap**: `src/app.ts` → `setupDatabase.ts` (Mongo and the shared Redis client, awaited first) → `ChatServer` in `setupServer.ts`. `src/routes.ts` mounts everything under `/api/v1`; every route but auth/signout goes through `authMiddleware.verifyUser`, which sets `req.currentUser` from the JWT in `req.session.jwt`.
- **Feature modules** (`src/features/<feature>/`): `controllers/` (classes whose methods are route handlers; tests in `controllers/test/`), `routes/`, `schemes/` (Joi), `models/` (Mongoose), `interfaces/`. Validate with the `@joiValidation(schema)` method decorator (`@global/decorators/joi-validation.decorators`). Throw `CustomError` subclasses from `@global/helpers/error-handler`; Express 5 forwards errors thrown in async handlers to the global handler.
- **Redis** is split by database: cache in `REDIS_CACHE_DB` (1), BullMQ in `REDIS_QUEUE_DB` (2). `REDIS_HOST` names no database; a new client takes its URL from `config.redisUrl(db)` (`doc/04-redis-cache.md`).
- **Gateway**: a new public endpoint that takes a file goes in the `uploads` route of `gateway/kong.yml` (`doc/13-api-gateway.md`).

## Write path: cache first, DB async

A write controller:
1. emits a Socket.IO event through an exported socket object (`socketIOPostObject` etc. from `src/shared/sockets/*`),
2. writes to Redis through a cache class in `src/shared/services/redis/` (extends `BaseCache`; the shared client is connected at startup, so methods never connect it),
3. enqueues a BullMQ job through a queue in `src/shared/services/queues/` (extends `BaseQueue`),
4. responds.

Reads come from the Redis cache first and fall back to the DB service in `src/shared/services/db/`.

## Jobs

A job is a name registered with `processJob` in its queue's constructor, a promise-based worker method in `src/shared/workers/`, a DB service method, and a data interface added to `IBaseJobData` in `base.queue.ts`. A new queue is also imported in `src/worker.ts` (`src/test/worker.test.ts` checks).

- Workers run in the API process or in the separate worker process (`RUN_WORKERS=false` on the API), which has no Socket.IO server: emit from jobs only through `socketIONotificationObject` (a Redis emitter there).
- Jobs in different queues are unordered and a retry reruns a job from the start: make every job idempotent. A job that needs its post throws `PostNotSavedError`, and its worker delays it with `waitForPost` (`doc/05-queues-and-workers.md` §5.4).

## Privacy and blocking

Post `privacy` is `Public`/`Followers`/`Private`; a block hides two users from each other both ways (`doc/12-privacy-and-blocking.md`).

- Every path that shows one user's content or profile to another goes through `@global/helpers/visibility` (`getViewer`, `assertCanSeePost`, `assertCanSeeUser`, `withoutHiddenUsernames`).
- Post socket events go through `emitToAudience(io, await postAudience(post), ...)`, never `io.emit`.
- A user sent to anyone else is `publicUser(user)`, a user's own profile `ownUser(user)` (`@global/helpers/user-view`), never the raw cache or Mongo user.

## Tests

**Unit tests** cover controllers (`src/**/test/*.ts`). Build `req`/`res` with helpers from `src/mocks/*.mock.ts`, `jest.mock('@service/queues/base.queue')` plus the specific queue/cache/socket modules, `jest.spyOn` cache/DB service methods, and call handlers as `Controller.prototype.method(req, res)`. Replace the visibility module with `src/mocks/visibility.mock.ts`.

- @swc/jest exports are read-only live bindings: replace modules with `jest.mock`, never by overwriting an export (`Object.defineProperty` on a module throws).
- Set a socket object the way the server does: `new SocketIOPostHandler(new Server())` (image and notification: `new SocketIOImageHandler().listen(new Server())`).
- Running jest directly needs `cross-env NODE_OPTIONS=--experimental-vm-modules` to load ESM-only packages such as `jose`; `npm test` and `make test-file` set it.

**End-to-end** (`e2e/`, `doc/09-testing.md` §9.6): one test file per `endpoints/*.http` file. A full run fails when a route lacks a `.http` request or a passing e2e test, so a new endpoint needs both. Tests create their own users and use `eventually()` for what queue jobs write.

# 2. Request lifecycle

[← Architecture](01-architecture.md) · [Index](README.md) · Next: [Data model →](03-data-model.md)

## 2.1 Middleware pipeline

Set up in [`ChatServer.start()`](../api/src/setupServer.ts), in this order:

```mermaid
flowchart TB
    req([HTTP request]) -.-> qp["query parser (parseQueryString)<br/>req.query on every read; repeated parameter → last value"]
    req --> rid["requestId<br/>X-Request-ID from the gateway, or a new UUID; echoed"]
    rid --> cs["cookie-session<br/>name='session', keys=[SECRET_KEY_ONE, SECRET_KEY_TWO]<br/>maxAge 7d, secure and sameSite 'none' unless development (then 'lax')"]
    cs --> helmet[helmet] --> cors["cors<br/>origin=CLIENT_URL, credentials"]
    cors --> comp[compression] --> json["json / urlencoded (50mb limit)"]
    json --> hpp["hpp (urlencoded bodies only)<br/>repeated field → last value"]
    hpp --> ops["opsAuth<br/>/queues, /metrics, /env"]
    ops --> stats["metrics<br/>serves /metrics, times every other request"]
    stats --> router{routes.ts}
    router -->|/queues| bull[Bull Board UI]
    router -->|/health /env| health[healthRoutes]
    router -->|/api/v1 signup, signin, forgot/reset, signout| auth[authRoutes - public]
    router -->|/api/v1/*| verify["authMiddleware.verifyUser<br/>JWT from req.session.jwt → req.currentUser"]
    verify --> feat["feature router<br/>authMiddleware.checkAuthentication → controller"]
    router -->|no match| nf["app.all('*') → 404 JSON"]
    feat -. throw .-> eh["error handler<br/>CustomError → status + serializeErrors()<br/>other errors → 500 JSON"]
    auth -. throw .-> eh
```

**HTTP parameter pollution.** A parameter sent more than once (`?page=1&page=2`) keeps its last value, so handlers and Joi schemas see strings, not arrays. For the query string this is the app's `query parser` ([`query-parser.ts`](../api/src/shared/globals/helpers/query-parser.ts)): Express 5 parses `req.query` again on every read, so a middleware such as hpp can't rewrite it. For urlencoded bodies it is hpp, which must run after the body parsers. JSON bodies are left alone: arrays there are deliberate. [`parameter-pollution.test.ts`](../api/src/test/parameter-pollution.test.ts) checks all three.

Key files:

- [`api/src/setupServer.ts`](../api/src/setupServer.ts): middleware, error handler, socket bootstrap.
- [`api/src/routes.ts`](../api/src/routes.ts): route mounting; `BASE_PATH = '/api/v1'`.
- [`api/src/shared/globals/helpers/auth-middleware.ts`](../api/src/shared/globals/helpers/auth-middleware.ts)

> **Local development:** with `NODE_ENV=development` the session cookie is `SameSite=Lax` and not `Secure`, so it works over plain HTTP on localhost. Everywhere else it is `SameSite=None; Secure`, which a client on another domain needs.

## 2.2 Authentication

```mermaid
sequenceDiagram
    participant C as Client
    participant API
    participant MW as authMiddleware
    C->>API: POST /api/v1/signin {username, password}
    API->>API: JwtHelper.sign({userId, uId, email, username, avatarColor}) (HS256, JWT_TOKEN, exp 7 days)
    API-->>C: 200 {user, token} + Set-Cookie: session=(signed jwt)
    C->>API: GET /api/v1/post/all/1 (cookie)
    API->>MW: verifyUser
    MW->>MW: JwtHelper.verify(req.session.jwt) → req.currentUser
    MW->>API: next()
    API->>MW: checkAuthentication (req.currentUser present?)
    API-->>C: 200 ...
```

- The JWT is stored **in the cookie session**, not in an `Authorization` header. The token is also returned in the response body, but the server only reads it from the cookie.
- The JWT expires after **7 days** (`exp`, the same as the cookie `maxAge`). `verifyUser` rejects expired tokens and tokens without `exp` with 401.
- `req.currentUser` is typed by a global augmentation in [`auth.interface.ts`](../api/src/features/auth/interfaces/auth.interface.ts) (`AuthPayload`).
- Signout sets `req.session = null`.
- `checkAuthentication` on each protected route is a second check; `verifyUser` has already thrown if there is no valid token.

## 2.3 Validation

[`@joiValidation(schema)`](../api/src/shared/globals/decorators/joi-validation.decorators.ts) is a method decorator. It wraps the handler and validates **`req.body` only**. Params and query are not validated. On failure it throws `JoiRequestValidationError(details[0].message)` → 400.

```ts
export class Create {
  @joiValidation(postSchema)
  public async post(req: Request, res: Response): Promise<void> { … }
}
```

`experimentalDecorators` and `emitDecoratorMetadata` are enabled in `tsconfig.json`.

## 2.4 Error handling

Error classes live in [`error-handler.ts`](../api/src/shared/globals/helpers/error-handler.ts):

| Class | HTTP status |
|---|---|
| `JoiRequestValidationError` | 400 |
| `BadRequestError` | 400 |
| `NotAuthorizedError` | 401 |
| `ForbiddenError` (the resource belongs to another user) | 403 |
| `NotFoundError` | 404 |
| `FileTooLargeError` | 413 |
| `ServerError` (thrown by every cache method on Redis failure) | 503 |

Response body: `{ message, status: 'error', statusCode }`.

The global handler logs every error. A `CustomError` is serialized as above. A client error raised by middleware (such as malformed JSON from body-parser, which carries `status` 400 and `expose: true`) is answered with its own status and message in the same shape. Any other error, such as a Mongoose CastError, is answered with `500 { message: 'Internal server error', status: 'error', statusCode: 500 }`, without exposing details.

## 2.5 Core pattern: write path (cache first, persist later)

Almost every mutating endpoint does this:

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant Ctl as Controller
    participant IO as Socket.IO (socketIO*Object)
    participant Cache as *Cache (Redis)
    participant Q as *Queue (BullMQ/Redis)
    participant W as *Worker
    participant Svc as *Service
    participant M as MongoDB

    C->>Ctl: POST/PUT/DELETE
    Ctl->>Ctl: @joiValidation(req.body)
    Ctl->>Ctl: build object with new ObjectId()
    Ctl->>IO: emit('add post', obj)  (broadcast)
    Ctl->>Cache: save/update (HSET/LPUSH/ZADD …)
    Ctl->>Q: addJob('addPostToDB', data)
    Ctl-->>C: 200/201 (before DB write)
    Q-->>W: process job (concurrency 5, attempts 3, backoff 5s)
    W->>Svc: e.g. postService.addPostToDB
    Svc->>M: insert/update
    opt notification-producing jobs (comment, reaction, follow)
        Svc->>M: insertNotificationOnce / insertNotification
        Svc->>IO: emit('insert notification', list, {userTo})
        Svc->>Q: emailQueue.addEmailJob(...)
    end
```

What follows from this pattern:

- **The client gets success before the data is in MongoDB.** For a short time the data exists only in Redis.
- **Redis must persist its data.** Reads trust a non-empty cache, and queued jobs hold writes that are not in MongoDB yet. A lost cache is rebuilt from MongoDB at startup, but queued jobs lost with it are gone. See [04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model).
- **Failed jobs** are retried 3 times with a fixed 5 s delay. After that they stay failed in Bull; inspect them at `/queues` (Bull Board).

## 2.6 Core pattern: read path (cache, then DB)

```mermaid
flowchart LR
    req[GET] --> c{cache has data?}
    c -- "yes (non-empty)" --> r1[respond from Redis]
    c -- "no / empty" --> db["*Service aggregate()<br/>MongoDB"] --> r2[respond from DB]
```

- "Cache miss" means **an empty result**, not a missing key. For lists (posts, comments, reactions, followers, chat) an empty Redis list falls back to Mongo.
- **DB results are not written back to the cache.** Nothing repopulates Redis.
- Some endpoints read **only from Mongo**: `GET /images/:userId`, `GET /notifications`, `GET /post/reactions/username/:username` and `GET /user/profile/search/:query`.

## 2.7 Response conventions

- JSON with a human-readable `message` plus payload fields, such as `{ message: 'All posts', posts, totalPosts }`.
- Status codes come from `http-status-codes` (`HTTP_STATUS.OK`, `CREATED`, …).
- Mutations usually return only `{ message }`. Clients are expected to get the new state through socket events.

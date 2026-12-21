# 1. Architecture overview

[← Index](README.md) · Next: [Request lifecycle →](02-request-lifecycle.md)

## 1.1 What the system is

RefChatBackend is a single Node.js/TypeScript service, a modular monolith, that serves a real-time social network:

- a **REST API** (Express 5) under `/api/v1`,
- **Socket.IO** for real-time push, with a Redis adapter so it works across processes,
- **background jobs** (BullMQ on Redis) that write to MongoDB and send email,
- **MongoDB** (Mongoose 9) as the system of record,
- **Redis** as both a read-through cache and the primary store for "hot" data (feed, comments, reactions, chat),
- **Openinary** (self-hosted) for image and video storage,
- **Nodemailer → Mailpit** (local SMTP catcher) for email.

## 1.2 System context

```mermaid
flowchart LR
    client["Web client (SPA)<br/>cookie session + socket.io-client"]
    kong["Kong gateway :3014<br/>rate and body limits · request ids"]
    subgraph server["RefChatBackend process (×N via pm2)"]
        api["Express REST API<br/>/api/v1/*"]
        io["Socket.IO server"]
        workers["BullMQ workers<br/>(same process)"]
    end
    redis[("Redis<br/>cache · BullMQ queues · socket.io adapter")]
    mongo[("MongoDB")]
    cloud["Openinary<br/>images / video"]
    mail["Mailpit SMTP"]

    client -- HTTP JSON · media --> kong
    client <-->|WebSocket / long-polling| kong
    kong -- /api/v1, /health --> api
    kong <-->|/socket.io/| io
    kong -- /media/t/ --> cloud
    api -- read/write --> redis
    api -- read (cache miss) --> mongo
    api -- enqueue jobs --> redis
    redis -- jobs --> workers
    workers -- persist --> mongo
    workers -- emit notifications --> io
    workers -- send --> mail
    api -- upload --> cloud
    io <-->|pub/sub| redis
```

Clients reach the server through the Kong gateway, which exposes only the public routes and applies rate and body limits ([13-api-gateway.md](13-api-gateway.md)). The API still uploads to Openinary directly.

## 1.3 Layered structure

All feature code follows the same vertical layering. Controllers never use Mongoose models directly for writes; they go through a **cache** class and a **queue**.

```mermaid
flowchart TB
    subgraph features["api/src/features/(feature)"]
        routes["routes/*Routes.ts<br/>Express Router"]
        controllers["controllers/*.ts<br/>class methods = handlers"]
        schemes["schemes/*.ts<br/>Joi schemas"]
        models["models/*.schema.ts<br/>Mongoose models"]
        interfaces["interfaces/*.ts<br/>TS types"]
    end
    subgraph shared["api/src/shared"]
        globals["globals/<br/>authMiddleware · CustomError · @joiValidation · Helpers · uploads()"]
        caches["services/redis/<br/>*Cache extends BaseCache"]
        queues["services/queues/<br/>*Queue extends BaseQueue"]
        workers["workers/<br/>*Worker"]
        dbsvc["services/db/<br/>*Service"]
        sockets["sockets/<br/>socketIO*Object emitters"]
        emails["services/emails/<br/>mailTransport + templates"]
    end

    routes --> controllers
    controllers -. "@joiValidation" .-> schemes
    controllers --> caches
    controllers --> queues
    controllers --> sockets
    controllers -- "reads on cache miss" --> dbsvc
    queues --> workers
    workers --> dbsvc
    workers --> emails
    dbsvc --> models
    dbsvc -- "notifications" --> sockets
    dbsvc -- "email jobs" --> queues
```

| Layer | Location | Responsibility |
|---|---|---|
| Routes | [`api/src/routes.ts`](../api/src/routes.ts), `features/*/routes/` | Maps URL + method to a controller method. One router class per feature exposes `routes()`. |
| Controllers | `features/*/controllers/` | Validate (decorator), build the domain object, write to the cache, emit socket events, enqueue a persistence job, respond. Reads use cache → DB fallback. |
| Schemes | `features/*/schemes/` | Joi `ObjectSchema`s used by `@joiValidation`. |
| Cache | [`api/src/shared/services/redis/`](../api/src/shared/services/redis) | All Redis access, with Redis-specific serialization. See [04-redis-cache.md](04-redis-cache.md). |
| Queues | [`api/src/shared/services/queues/`](../api/src/shared/services/queues) | BullMQ queues; each registers its job names and processors (one worker per queue). See [05-queues-and-workers.md](05-queues-and-workers.md). |
| Workers | [`api/src/shared/workers/`](../api/src/shared/workers) | Thin wrappers: take job data and call a DB service. |
| DB services | [`api/src/shared/services/db/`](../api/src/shared/services/db) | All Mongoose queries and aggregations. They also create notifications and enqueue notification emails. |
| Models | `features/*/models/` | Mongoose schemas. See [03-data-model.md](03-data-model.md). |
| Sockets | [`api/src/shared/sockets/`](../api/src/shared/sockets) | Socket.IO listeners, plus module-level exported `Server` references that any module can `emit` on. See [06-realtime-sockets.md](06-realtime-sockets.md). |

### Conventions you will see everywhere

- **Singletons.** Services, workers, queues and routers are classes exported as one instance (`export const postService = new PostService()`). Cache classes are the exception: each module that needs one creates its own `new PostCache()` at the top of the file.
- **Handlers are prototype methods.** Routes pass `SignUp.prototype.create` and similar, so `this` is **not** bound inside handlers. Controllers call their private helpers as `ClassName.prototype.helper(...)`, never `this.helper(...)`. Follow this pattern; see the comment in [`signup.ts`](../api/src/features/auth/controllers/signup.ts).
- **IDs are made by the API, not by Mongo.** Controllers create `new ObjectId()` up front, so the cache, the socket event and the later DB insert share one `_id`.
- **Errors are thrown, not passed to `next`.** Express 5 forwards errors thrown (or rejected) in async handlers to the global error handler in [`setupServer.ts`](../api/src/setupServer.ts).

## 1.4 Bootstrap sequence

Entry point: [`api/src/app.ts`](../api/src/app.ts).

```mermaid
sequenceDiagram
    autonumber
    participant App as app.ts (Application)
    participant Cfg as config.ts
    participant DB as setupDatabase.ts
    participant Srv as ChatServer (setupServer.ts)
    participant Mongo
    participant Redis

    App->>Cfg: validateConfig() (warns if OPENINARY_API_KEY is empty)
    App->>App: handleExit() (uncaughtException, SIGTERM, SIGINT → close queues and Redis, exit)
    App->>DB: await databaseConnection()
    par
        DB->>Mongo: mongoose.connect(DATABASE_URL) (exit 1 on failure)
    and
        DB->>Redis: redisConnection.connect() (shared cache client; retries until Redis answers)
    end
    Note over DB,Mongo: on 'disconnected' → mongoose.connect again
    DB->>Redis: checkRedisPersistence() (AOF or RDB, noeviction; refuses to start unless REDIS_PERSISTENCE_CHECK=warn)
    App->>App: startWorkers() (only when RUN_WORKERS is not false)
    App->>Redis: ensureCacheComplete() (no cache:complete → wait for queued jobs, rebuild the cache from Mongo)
    App-)Redis: reindexPostFeed() (background)
    App->>App: watchForCacheLoss() (every 15 s; cache:complete gone → shut down outside development)
    App->>Srv: new ChatServer(express()).start()
    Srv->>Srv: securityMiddleware (query parser, cookie-session, helmet, cors)
    Srv->>Srv: standardMiddleware (compression, json 50mb, urlencoded, hpp)
    Srv->>Srv: opsMiddleware (opsAuth on /queues, /metrics, /env)
    Srv->>Srv: apiMonitoring (Prometheus metrics at /metrics, request timing)
    Srv->>Srv: routesMiddleware → routes.ts
    Srv->>Srv: globalErrorHandler (404 catch-all + CustomError serializer)
    Srv->>Redis: socket.io adapter pub/sub clients connect
    Srv->>Srv: http.listen(3013)
    Srv->>Srv: register socket handlers (post, follower, user, chat, notification, image)
```

The server starts listening only after MongoDB and Redis are connected: the cache classes share one Redis client and do not connect it on demand. While Redis is unreachable at startup, the process waits and logs a `redisClient` error for each retry. It also waits until the cache is complete, rebuilding it from MongoDB when Redis lost it ([04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model)). The worker process ([`api/src/worker.ts`](../api/src/worker.ts)) runs the persistence check but not the rebuild: the rebuild waits for its jobs.

Notes:

- **Importing a controller constructs its queue**, which registers the queue's job processors but starts nothing. `startWorkers()` then starts one BullMQ worker per queue, after MongoDB and Redis are connected. By default every API process is also a job worker; with `RUN_WORKERS=false` it only enqueues, and [`api/src/worker.ts`](../api/src/worker.ts) runs the workers in a process of its own (§1.5).
- The HTTP port is hard-coded: `SERVER_PORT = 3013` in [`setupServer.ts`](../api/src/setupServer.ts).

## 1.5 Process model

In production, `npm start` runs `pm2 start ./build/src/app.js -i 5`: a **cluster of 5 processes** per host. Several hosts can run behind a load balancer. No deployment is defined yet (see [10-configuration-and-deployment.md](10-configuration-and-deployment.md#103-deployment)).

The queue workers run either **inside every API process** (the default) or in **separate worker processes**: start the API with `RUN_WORKERS=false` and run [`api/src/worker.ts`](../api/src/worker.ts) (`npm run start:worker`, or locally `make dev-worker`, or the `worker` container of `make app-up-split`) as many times as needed. A worker process connects MongoDB and Redis, imports every queue and starts its workers, but has no HTTP or Socket.IO server; notifications that jobs emit go through the Socket.IO Redis emitter to the API processes ([05-queues-and-workers.md §5.5](05-queues-and-workers.md#55-notification-fan-out-from-workers)). Heavy jobs (image uploads, emails) then don't compete with request handling.

```mermaid
flowchart LR
    lb["Load balancer"] --> i1 & i2
    subgraph i1["Host A (pm2 -i 5)"]
        p1["proc 1<br/>API + IO (+ workers unless RUN_WORKERS=false)"]
        p2["proc …5"]
    end
    subgraph i2["Host B"]
        p3["proc 1"]
        p4["proc …5"]
    end
    w["worker.ts process(es)<br/>(optional)"] <--> redis
    p1 & p2 & p3 & p4 <--> redis[("Redis")]
    p1 & p2 & p3 & p4 <--> mongo[("MongoDB")]
```

What this means for development:

- **Socket.IO broadcasts reach all processes** through `@socket.io/redis-adapter`. Online presence is kept in Redis, so it is shared by all processes ([06-realtime-sockets.md §6.5](06-realtime-sockets.md#65-flow-example-online-presence)). The only per-process socket state is the list of this process's own sockets that presence keeps to re-register them.
- **Any worker can run any job.** BullMQ shares out jobs across every process that runs workers; each runs one worker per queue, with up to 5 concurrent jobs per registered job name.
- **Jobs in different queues are not ordered.** A comment or reaction job can run before the job that saves its post (likely when jobs pile up while no worker runs); those jobs wait for the post ([05-queues-and-workers.md §5.4](05-queues-and-workers.md#54-worker-pattern)).
- The cookie session is stateless (signed cookie holding the JWT), so no sticky sessions are needed for REST.

## 1.6 Path aliases

Imports use aliases, not relative paths. They are defined **twice**, and both must stay in sync:

- [`tsconfig.json`](../api/tsconfig.json) `compilerOptions.paths`, used by `tsc`, `tsx` (dev, reads them itself) and `tsc-alias` (build output),
- [`jest.config.ts`](../api/jest.config.ts) `moduleNameMapper`, used by tests.

| Alias | Path |
|---|---|
| `@auth/*` | `api/src/features/auth/*` |
| `@user/*` | `api/src/features/user/*` |
| `@post/*` | `api/src/features/post/*` |
| `@reaction/*` | `api/src/features/reactions/*` |
| `@comment/*` | `api/src/features/comments/*` |
| `@follower/*` | `api/src/features/followers/*` |
| `@notification/*` | `api/src/features/notifications/*` |
| `@image/*` | `api/src/features/images/*` |
| `@chat/*` | `api/src/features/chat/*` |
| `@global/*` | `api/src/shared/globals/*` |
| `@service/*` | `api/src/shared/services/*` |
| `@socket/*` | `api/src/shared/sockets/*` |
| `@worker/*` | `api/src/shared/workers/*` |
| `@root/*` | `api/src/*` |

## 1.7 Technology stack

| Concern | Library | Where |
|---|---|---|
| HTTP | express 5, cors, helmet, hpp, compression, cookie-session | [`setupServer.ts`](../api/src/setupServer.ts) |
| Auth | jose (HS256 JWT), bcryptjs | [`jwt.ts`](../api/src/shared/globals/helpers/jwt.ts), [`auth-middleware.ts`](../api/src/shared/globals/helpers/auth-middleware.ts), [`auth.schema.ts`](../api/src/features/auth/models/auth.schema.ts) |
| Validation | joi | [`joi-validation.decorators.ts`](../api/src/shared/globals/decorators/joi-validation.decorators.ts) |
| DB | mongoose 9 | `features/*/models`, `shared/services/db` |
| Cache | redis 6 (node-redis, RESP3) | `shared/services/redis` |
| Queues | bullmq 6 (ioredis), @bull-board/api + @bull-board/express 9 | `shared/services/queues` |
| Real-time | socket.io 4, @socket.io/redis-adapter | `shared/sockets`, [`setupServer.ts`](../api/src/setupServer.ts) |
| Media | Openinary over `fetch` (no SDK) | [`media-upload.ts`](../api/src/shared/globals/helpers/media-upload.ts), [`media-url.ts`](../api/src/shared/globals/helpers/media-url.ts) |
| Email | nodemailer, ejs | `shared/services/emails` |
| Logging | bunyan (`config.createLogger(name)`) | everywhere |
| Monitoring | @prometheus-io/client (Prometheus metrics) | `/metrics`, [`metrics.ts`](../api/src/shared/globals/helpers/metrics.ts) |
| Tests | jest, @swc/jest | `features/*/controllers/test`, `api/src/mocks` |
| Runtime | pm2 (cluster), tsx watch (dev) | `api/package.json` scripts |

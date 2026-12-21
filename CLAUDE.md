# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A real-time social network backend built with Node.js, TypeScript, Express, MongoDB (Mongoose), Redis, BullMQ queues and Socket.IO. Features: auth, posts, reactions, comments, followers/blocking, private chat, image/video uploads (self-hosted Openinary), and in-app/email notifications. `ui/` is its web app (React + TypeScript), which reaches the backend only through the Kong gateway.

## Layout

The backend is the npm project in `api/` (`package.json`, `tsconfig.json`, `jest.config.ts`, `eslint.config.mjs`, `Dockerfile`, `.env`, `src/`, `endpoints/`); `ui/` is the web app, a separate npm project (see [Web app](#web-app-ui)). The root keeps what both share: `docker-compose.yml` (builds the backend from `./api`, `env_file: api/.env`), the `Makefile` (runs npm with `--prefix api` and compose with `--env-file api/.env`), `gateway/`, `monitoring/`, `tools/` (make helpers), `doc/` and the git-ignored `.data/`. Paths below are from the repository root.

## Commands

Run these in `api/` (or from the root as `npm --prefix api run <script>`):

```bash
npm install
npm run dev            # tsx watch (reads tsconfig paths), piped through bunyan; port 3013
npm run dev:worker     # queue workers alone (api/src/worker.ts); run the API with RUN_WORKERS=false
npm run build          # tsc (TypeScript 7) + tsc-alias (rewrites path aliases) + copy .ejs templates -> ./build
npm run typecheck      # tsc --noEmit (TypeScript 7); tests only transpile, so this is the type check
npm start              # production: pm2 cluster (5 instances) from ./build/src/app.js
npm run start:worker   # production: queue workers alone via pm2 from ./build/src/worker.js
npm test               # jest with coverage, single worker (-w=1)
npm run lint:check     # / lint:fix
npm run prettier:check # / prettier:fix
npm run seeds:dev      # seed fake users via api/src/seeds.ts
npm run e2e            # end-to-end suite (api/e2e) against the running backend, default http://localhost:3013
npm run e2e:check      # routes vs api/endpoints/*.http, without requests
npm run e2e:gateway    # quick happy flow through the Kong gateway (http://localhost:3014)
```

A root `Makefile` wraps these (`make help` lists targets): `make setup` (install + `api/.env` + `docker compose up -d`), `make dev`, `make check` (lint + prettier + typecheck + tests), `make up` (everything in Docker, the backend as api + worker containers: same as `make app-up-split`), `make up-deps` (the services alone, for `make dev`), `make monitoring-up` (Prometheus on :9090 and Grafana on :3011 with the gateway and API dashboard, profile `monitoring`, config in `monitoring/`, see `doc/10-configuration-and-deployment.md` §10.4), `down`/`up-tools`/`docker-clean`, `make test-file FILE=... T="..."`, `make e2e` (`make up`, then the end-to-end suite), `make e2e-run` (the suite against what runs), `make e2e-gateway` (a quick happy flow through Kong, `api/e2e/gateway`) and `make e2e-check`. `make app-up` instead runs the backend itself in Docker (`api/Dockerfile`, compose service `api` in the `app` profile; Kong then proxies to it directly, and it also takes `127.0.0.1:3013`, so it can't run alongside `make dev`), with `app-logs`, `app-restart` (rereads `api/.env`), `app-build` and `app-down`; `make app-up-split` runs the queue workers in a separate `worker` container (profile `workers`) and the API with `RUN_WORKERS=false`; the container takes `api/.env` with the service addresses switched to the compose services.

The web app has `ui-*` twins: `make ui-dev` (Vite on :3010), `ui-check` (part of `make check`), `ui-test`, `ui-up`/`ui-down` (its nginx container, also started by `make up`), `ui-e2e` and `ui-e2e-run` (Playwright).

Run a single test file or test: `make test-file FILE=api/src/features/auth/controllers/test/signin.test.ts T="should throw"` (or, in `api/`, `npx cross-env NODE_OPTIONS=--experimental-vm-modules jest <file> -t "..."`: Jest needs that flag to load ESM-only packages such as `jose`).

TypeScript runs side by side: `@typescript/native` (an alias of `typescript@7`) provides `tsc` for build and typecheck, while the `typescript` dependency is the alias `@typescript/typescript6` because typescript-eslint needs the classic compiler API that TypeScript 7 no longer ships. Don't replace the alias with plain `typescript@7`: lint would break. `npm run dev` (tsx) and tests (@swc/jest) only strip types and need neither.

npm scripts and Makefile recipes must run under both `sh` and `cmd.exe` (npm on Windows always uses `cmd.exe`; `make` from PowerShell does too): use `cross-env` for env vars, double-quoted globs (`\"src/**/*.ts\"` in package.json), bare bin names (`bunyan`, not `./node_modules/.bin/bunyan`), and in the Makefile make functions or `node -e` instead of shell syntax (`[ ]`, `if`, `rm`).

Requires Node 26 (`api/.nvmrc`). Local runs need MongoDB 9 with auth (defaults to `mongodb://admin:YH2xFchzgufv@localhost:27017/chat-backend?authSource=admin`), Redis, an SMTP server and Openinary; `docker compose up -d` starts all four, plus the Kong gateway (`http://localhost:3014`, configured by `gateway/kong.yml`, see `doc/13-api-gateway.md`), each with the test login `admin` / `YH2xFchzgufv` (Mailpit inbox at http://localhost:8025, Openinary dashboard at http://localhost:3012 with login `admin@refchat.local` / `YH2xFchzgufv`, its API under `/api`, so `OPENINARY_URL` ends in `/api`). Openinary prints its API key only on first start: `make openinary-key` (run by `make up`) keeps a working key in `api/.env` as `OPENINARY_API_KEY`, taking the logged one only when the current key fails; `make openinary-key-renew` replaces it (keys expire after a year). Both also set the keys' rate limit to `OPENINARY_API_KEY_RATE_LIMIT`. Copy `api/.env.development.example` to `api/.env`. `config.validateConfig()` refuses to start the server when a required variable (`JWT_TOKEN`, `SECRET_KEY_ONE`, `SECRET_KEY_TWO`, `REDIS_HOST`, `CLIENT_URL`) is empty; the rest fall back to defaults. The session cookie is `SameSite=Lax` without `Secure` when `NODE_ENV=development` (works over local HTTP) and `SameSite=None; Secure` otherwise.

## Architecture

Detailed docs live in [`doc/`](doc/README.md): API gateway (`doc/13-api-gateway.md`; a new public endpoint that takes a file must be added to its `uploads` route), Redis key schema (`doc/04-redis-cache.md`), job catalogue (`doc/05-queues-and-workers.md`), socket events (`doc/06-realtime-sockets.md`), endpoint table (`doc/07-api-reference.md`), extension recipes (`doc/11-extending.md`). When you add endpoints, jobs, cache keys or socket events, update the matching doc page.

**Path aliases** are used everywhere instead of relative imports: `@auth`, `@user`, `@post`, `@reaction`, `@comment`, `@follower`, `@notification`, `@image`, `@chat` (→ `api/src/features/<name>`), plus `@global` (`api/src/shared/globals`), `@service` (`api/src/shared/services`), `@socket` (`api/src/shared/sockets`), `@worker` (`api/src/shared/workers`), `@root` (`api/src`). A new alias must be added in **both** `api/tsconfig.json` `paths` and `api/jest.config.ts` `moduleNameMapper`.

**Bootstrap**: `api/src/app.ts` → `setupDatabase.ts` (Mongo and the shared Redis cache client, awaited before the server starts) → `ChatServer` in `setupServer.ts` (security/standard middleware, routes, Prometheus metrics at `/metrics` behind the ops Basic auth, global error handler, Socket.IO with Redis adapter). `api/src/routes.ts` mounts everything under `/api/v1`; all routes except auth/signout go through `authMiddleware.verifyUser`, which reads a JWT from the cookie session (`req.session.jwt`) and sets `req.currentUser`. Bull Board UI is at `/queues`; health/env/instance routes are mounted at the root. Redis is split by database: the cache in `REDIS_CACHE_DB` (1), BullMQ in `REDIS_QUEUE_DB` (2), and in 0 a `README` hash that `setupDatabase` rewrites at startup saying which is which; `REDIS_HOST` names no database, and new Redis clients get theirs from `config.redisUrl(db)` (`doc/04-redis-cache.md`).

**Feature modules** (`api/src/features/<feature>/`): `controllers/` (classes with methods used as route handlers; tests in `controllers/test/`), `routes/`, `schemes/` (Joi schemas), `models/` (Mongoose), `interfaces/`. Validation is applied with the `@joiValidation(schema)` method decorator (`api/src/shared/globals/decorators`), which throws `JoiRequestValidationError`. Errors are thrown as `CustomError` subclasses from `@global/helpers/error-handler` (Express 5 forwards errors thrown in async handlers) and serialized by the global handler.

**Write path — cache first, DB async**: controllers generally
1. emit a Socket.IO event (exported socket objects such as `socketIOPostObject` from `api/src/shared/sockets/*`),
2. write to Redis via a cache class in `api/src/shared/services/redis/` (extends `BaseCache`; all share one client, connected at startup, so methods don't connect it),
3. enqueue a BullMQ job via a queue in `api/src/shared/services/queues/` (extends `BaseQueue`; 3 attempts, 5s backoff, keys under the `bullmq:` prefix),
4. respond immediately.

Each queue registers job processors by name (`processJob`) in its constructor; `startWorkers()` (called by `app.ts` after the databases connect unless `RUN_WORKERS=false`, and always by the separate worker process `api/src/worker.ts`) runs one BullMQ `Worker` per queue that dispatches on `job.name` to a worker method in `api/src/shared/workers/` (promise-based, no `done` callback), which calls the Mongo service in `api/src/shared/services/db/`. Adding a new job means: job name in the queue constructor + worker method + DB service method, and adding its data interface to `IBaseJobData` in `base.queue.ts`. A new queue must also be imported in `api/src/worker.ts` (`api/src/test/worker.test.ts` checks). Jobs may run in a process without a Socket.IO server: emit from jobs only through `socketIONotificationObject` (a Redis emitter there). Jobs in different queues are not ordered and a retry reruns a job from the start: make jobs idempotent, and let a job that needs its post throw `PostNotSavedError` so its worker delays it with `waitForPost` (see the comment and reaction jobs, `doc/05-queues-and-workers.md` §5.4).

**Read path**: controllers read from Redis cache first and fall back to the DB service when the cache is empty.

**Privacy and blocking** (`doc/12-privacy-and-blocking.md`): post `privacy` is `Public`/`Followers`/`Private`, and a block hides two users from each other both ways. Every path that shows one user's content or profile to another must go through `@global/helpers/visibility` (`getViewer`, `assertCanSeePost`, `assertCanSeeUser`, `withoutHiddenUsernames`), and post socket events go through `emitToAudience(io, await postAudience(post), ...)`, never `io.emit`. A user sent to anyone else is `publicUser(user)` and a user's own profile `ownUser(user)` (`@global/helpers/user-view`), never the raw cache or Mongo user. Controller tests replace that module with `api/src/mocks/visibility.mock.ts`.

**Email**: `email.queue` → `email.worker` → `mail.transport.ts` (nodemailer to Mailpit at `SMTP_HOST`/`SMTP_PORT` in every environment) with EJS templates under `api/src/shared/services/emails/templates/`.

## Tests

End-to-end: `api/e2e` (`doc/09-testing.md` §9.6) sends real requests to every endpoint, one test file per `api/endpoints/*.http` file; its report fails a full run when a route has no `.http` request or no passing e2e test, so a new endpoint needs both. Its files create their own users and use `eventually()` for what queue jobs write.

Unit tests: controllers only (`api/src/**/test/*.ts`). Pattern: build fake `req`/`res` with helpers from `api/src/mocks/*.mock.ts` (e.g. `authMockRequest`, `authMockResponse`), `jest.mock('@service/queues/base.queue')` plus mocks of the specific queue/cache/socket modules, and `jest.spyOn` on cache/DB service methods. Call handlers as `Controller.prototype.method(req, res)`. Tests compile with @swc/jest, whose module exports are read-only live bindings: never overwrite an export (`Object.defineProperty` on a module throws). Set a socket object the way the server does, `new SocketIOPostHandler(new Server())` (image and notification: `new SocketIOImageHandler().listen(new Server())`), and replace modules with `jest.mock`.

## Web app (`ui/`)

Vite, React 19, TypeScript (typechecked with TypeScript 7 as in `api/`), React Router, TanStack Query, socket.io-client and CSS Modules; no component library. Docs: `doc/14-ui-app.md`; the design rules, screens and backend gaps: `ui/design.md` (follow it for any UI change, and record deviations there).

- Every request goes to Kong (`VITE_GATEWAY_URL` in `ui/.env`, default `http://localhost:3014`) through `src/api/client.ts` (`api`, or `upload` for files with progress); media through `mediaUrl` in `src/config.ts`. Never call the API on :3013 from the app. The app must run on :3010, the backend's `CLIENT_URL` (CORS).
- Endpoint wrappers live in `src/api/<area>.ts` with response types in `src/api/types.ts` taken from the backend's interfaces. A UI feature the API lacks needs a backend change first (with its docs, `.http` request and API e2e test), or stays out (design.md §13).
- Socket.IO is WebSocket-only, one connection in `src/realtime/RealtimeProvider.tsx`; each area's live component (`PostActivity`, `PeopleActivity`, `ChatActivity`, `ActivityLive`) updates query caches from events.
- ESLint's react-refresh rule: a `.tsx` file exports only components; put hooks, keys and helpers in `.ts` files.
- Unit tests (Vitest + React Testing Library) sit next to the code: `fakeApi` from `src/test/fetch.ts` answers requests keyed `"METHOD /path"` (an unfaked request fails), `renderRoutes` from `src/test/render.tsx` renders the real routes with a `FakeSocket`. TanStack notifies on a later tick: use `findBy`/`waitFor` after actions.
- Accessible names: text in adjacent spans runs together, so put separating spaces outside spans as `{' '}`.
- Playwright (`ui/e2e`, projects `desktop`, `mobile` 390px, `narrow` 320px for `accessibility.spec.ts` only) creates users on the API at :3013 (Kong allows 10 sign-ins a minute) and checks pages through roles and names. A new screen gets a spot in `accessibility.spec.ts` (axe, no sideways scrolling). Each test user uploads an avatar: Openinary's per-key limit is raised by `make openinary-key` from `OPENINARY_API_KEY_RATE_LIMIT` (`api/.env`); sign-ups failing with 503 mean it wasn't applied.

## Deployment

No production deployment is defined yet: the AWS/Terraform setup was removed on 2026-12-20, and how to deploy is still to be decided. `npm run build && npm start` (in `api/`) runs the build under pm2. See `doc/10-configuration-and-deployment.md` §10.3 for what a deployment needs.

`api/endpoints/*.http` contain example requests for every API area.

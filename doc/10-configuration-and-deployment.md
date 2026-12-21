# 10. Configuration and deployment

[← Testing](09-testing.md) · [Index](README.md) · Next: [Extending →](11-extending.md)

## 10.1 Environment variables

Loaded by `dotenv` in [`api/src/config.ts`](../api/src/config.ts) into the `config` singleton. Template: [`api/.env.development.example`](../api/.env.development.example).

| Variable | Used for | Default if unset |
|---|---|---|
| `DATABASE_URL` | Mongo connection string | `mongodb://admin:YH2xFchzgufv@localhost:27017/chat-backend?authSource=admin` (the local compose login) |
| `JWT_TOKEN` | JWT signing secret | **required** |
| `NODE_ENV` | `development`/`test` → non-secure cookies | `''` |
| `SECRET_KEY_ONE`, `SECRET_KEY_TWO` | cookie-session signing keys | **required** |
| `CLIENT_URL` | CORS origin (HTTP + Socket.IO), reset-password link | **required** |
| `REDIS_HOST` | Redis server URL (`redis://[user:password@]host:6379` or `rediss://…`) for cache, BullMQ and the Socket.IO adapter, without a database: startup fails when it names one. Locally `redis://admin:YH2xFchzgufv@localhost:6379` | **required** |
| `REDIS_CACHE_DB`, `REDIS_QUEUE_DB` | Redis databases (0–15) for the cache and for the BullMQ queues. Database 0 holds a `README` hash saying which is which ([04-redis-cache.md](04-redis-cache.md)). They may be equal | `1`, `2` |
| `OPENINARY_URL` | Openinary API the server uploads to (the full image serves it under `/api`) | `http://localhost:3012/api` |
| `OPENINARY_PUBLIC_URL` | Base URL clients load media from (`{base}/t/{path}`), when it differs from Openinary's own address. Locally `http://localhost:3014/media`: through the Kong gateway | `OPENINARY_URL` without `/api` |
| `OPENINARY_API_KEY` | Openinary API key (`make openinary-key` fills it in locally, `make openinary-key-renew` replaces it; [08-email-and-media.md](08-email-and-media.md#getting-an-api-key)); empty → startup warning, uploads fail with 503 | `''` |
| `SENDER_EMAIL` | From address | `no-reply@refchat.local` |
| `SMTP_HOST`, `SMTP_PORT` | Mailpit SMTP server (all environments) | `localhost`, `1025` |
| `OPS_USERNAME`, `OPS_PASSWORD` | HTTP Basic auth for `/queues`, `/metrics` and `/env`. With no password those pages are open in development and return 404 elsewhere | `admin`, `''` |
| `RUN_WORKERS` | `false`: the API process only enqueues jobs, and [`api/src/worker.ts`](../api/src/worker.ts) (`dev:worker` / `start:worker`) runs them. Anything else: the API runs the workers too | `true` |
| `REDIS_PERSISTENCE_CHECK` | `require`: refuse to start when Redis has neither AOF nor RDB snapshots on, or evicts keys ([04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model)). `warn`: log it and start, for a Redis that persists in a way the check can't see | `warn` when `NODE_ENV=development`, else `require` |
| `GATEWAY_API_URL` | Where the Kong gateway reaches the API. Read by docker compose, not by the API ([13-api-gateway.md](13-api-gateway.md#132-routes)) | the `api` container when it runs, else `http://host.docker.internal:3013` |
| `GATEWAY_API_RATE_LIMIT` | Requests a minute per IP that Kong allows on the API's routes (not auth, Socket.IO or media). Read by docker compose, not by the API ([13-api-gateway.md](13-api-gateway.md#132-routes)) | `300` (`api/.env` sets `1200` for local development) |
| `OPENINARY_API_KEY_RATE_LIMIT` | Requests a minute each Openinary API key allows (Openinary's default is 100). Written to Openinary's database by `make openinary-key`, not read by the API ([08-email-and-media.md](08-email-and-media.md#getting-an-api-key)); `api/.env` sets 1000 for the e2e suites | `''` (leave the keys as they are) |
| `API_URL` | Used only by [`seeds.ts`](../api/src/seeds.ts) | — |

`config.validateConfig()` runs at startup and throws, listing every missing value, when a **required** variable is unset or empty. The other variables fall back to the defaults above.

To add a variable: add a property and a constructor assignment in `Config` (and its name to `REQUIRED_KEYS` if it has no safe default), add it to `api/.env.development.example`, and set it in every deployed environment.

## 10.2 Local development

Prerequisites: Node 26 (`api/.nvmrc`) and Docker.

Every local service uses the test login `admin` / `YH2xFchzgufv`: the MongoDB root user, the Redis `admin` ACL user (the default user takes the same password), and the Mailpit, Mongo Express and Redis Commander web UIs. The Openinary dashboard (http://localhost:3012) takes `admin@refchat.local` / `YH2xFchzgufv`; the app uses the API key from `make openinary-key`.

```bash
docker compose up -d                  # MongoDB 9 :27017, Redis 8 :6379, Mailpit SMTP :1025 / UI :8025, Openinary dashboard + API :3012,
                                      # Kong gateway :3014 (admin :3015 and metrics :8100, local only)
                                      # --profile tools adds Mongo Express :8081 and Redis Commander :8082
cp api/.env.development.example api/.env   # fill in values; NODE_ENV=development
node tools/openinary-key.js           # = make openinary-key: keeps a working Openinary API key in api/.env
cd api                                # the backend's npm project
npm install
npm run dev                           # tsx watch, logs piped through bunyan, port 3013
```

The backend is the npm project in `api/` and the web app the one in `ui/` ([14-ui-app.md](14-ui-app.md): `make ui-dev` on :3010, or the `ui` container with `make up`); run their `npm` commands there, or use the `make` targets from the repository root. Docker Compose, the `Makefile`, `gateway/`, `monitoring/` and `doc/` stay at the root. `docker compose` itself reads `api/.env` for its `${...}` values (such as `GATEWAY_API_URL` and `OPS_PASSWORD`) only with `--env-file api/.env`, which the `make` targets pass.

- With `NODE_ENV=development` the session cookie is `SameSite=Lax` and not `Secure`, so plain HTTP works; nothing needs editing in [`setupServer.ts`](../api/src/setupServer.ts).
- The npm scripts and `make` targets work from bash on Linux/macOS and from PowerShell, cmd or Git Bash on Windows (GNU Make must be installed on Windows, e.g. `choco install make`).
- Clients use the Kong gateway at `http://localhost:3014` ([13-api-gateway.md](13-api-gateway.md)); the API also answers directly on port 3013, without the gateway's limits. `make gateway-check` validates [`gateway/kong.yml`](../gateway/kong.yml), `make gateway-reload` loads it.
- Useful tools: Bull Board at `/queues`, Prometheus metrics at `/metrics` (both on port 3013 only, not through the gateway), redis-commander, MongoDB Compass.

### Running the backend in Docker

Instead of `npm run dev`, the backend can run in a container: `make app-up` builds the image from the [`api/Dockerfile`](../api/Dockerfile) (the compiled build, run with `node build/src/app.js`, workers included) and starts it as the `api` service (compose profile `app`) together with the other services.

| Command | Does |
|---|---|
| `make app-up` | Build the image, start the backend and every service, and restart Kong so it proxies to the container. Clients use `http://localhost:3014`; `http://localhost:3013` reaches the container directly, from this machine only |
| `make up` / `make app-up-split` | Like `make app-up`, but the queue workers run in a `worker` container of their own (compose profile `workers`, `node build/src/worker.js`, same image) and the API container only enqueues jobs. `make up-deps` starts the services without the backend, for `npm run dev` |
| `make app-logs` | Follow the backend's logs (bunyan JSON), the worker's included |
| `make app-restart` | Recreate the container without rebuilding, so it reads `api/.env` again (after `make openinary-key`, for example) |
| `make app-build` | Build the image only |
| `make app-down` | Stop and remove the backend containers (api and worker), and restart Kong so it goes back to the API on the host; the other services keep running |

- The container reads `api/.env`, but compose sets the service addresses to the containers: `DATABASE_URL` (`mongodb:27017`, database `chat-backend`), `REDIS_HOST` (`redis:6379`), `SMTP_HOST`/`SMTP_PORT` (`mailpit:1025`) and `OPENINARY_URL` (`http://openinary:3000/api`). `OPENINARY_PUBLIC_URL` stays what browsers can reach.
- Kong reaches the container directly over the compose network (`http://api:3013`). `make app-up` and `make app-down` restart Kong, which picks the container when it runs and the API on the host (`npm run dev`) otherwise. Removing the container another way (`docker compose stop api`) leaves Kong answering 502 until `make gateway-reload`.
- Port 3013 is published on `127.0.0.1` only, for the ops pages (`/queues`, `/metrics`) and the seeder. It is the port `npm run dev` uses, so run one or the other.
- On fresh data, Openinary prints a new API key, once. `make up` saves it into `api/.env` before it starts the backend (it waits for the services to be healthy, then runs `make openinary-key`, which keeps a key in `api/.env` that still works). After `make app-up`, run `make openinary-key`, then `make app-restart`.
- **Split mode** (`make app-up-split`):
  - It runs the API container with `RUN_WORKERS=false`: compose takes the API's `RUN_WORKERS` from `API_RUN_WORKERS`, which the target sets, else from `api/.env`.
  - `make app-up` goes back to one container: it recreates the API with its workers and removes the worker containers. `make app-restart` also brings the API's workers back, so after it the API and the worker share the jobs; that is harmless, as BullMQ gives each job to one worker.
  - Jobs notify users through the Socket.IO Redis emitter, the path a deployment with separate workers uses ([05-queues-and-workers.md §5.5](05-queues-and-workers.md#55-notification-fan-out-from-workers)). Use it to check that path locally.
  - More workers: `npm --prefix api exec -- cross-env API_RUN_WORKERS=false docker compose --env-file api/.env --profile app --profile workers up -d --no-deps --scale worker=3 worker`.
- Code changes need `make app-up` again, which rebuilds the image. There is no watch mode: use `npm run dev` while coding.
- The image installs packages without install scripts, so `canvas` has no native binary there and the seeder doesn't run in it. `make seed` on the host works against the container (`API_URL=http://localhost:3013/api/v1`).
- `make down`, `make ps` and `make logs` cover the backend containers too.

### Scripts

In [`api/package.json`](../api/package.json); run them from `api/` (`npm run <script>`) or from the root with `npm --prefix api run <script>`.

| Script | What it does |
|---|---|
| `dev` | `tsx watch --clear-screen=false src/app.ts \| bunyan`: restarts on changes to imported files. On Windows the restart ends the old process at once, without the shutdown handler |
| `dev:worker` | `tsx watch --clear-screen=false src/worker.ts \| bunyan`: the queue workers alone (run the API with `RUN_WORKERS=false`) |
| `build` | `tsc` (TypeScript 7) → `build/`, then `tsc-alias` rewrites aliases to relative paths |
| `typecheck` | `tsc --noEmit` with TypeScript 7. Part of `make check`; tests transpile per file (`isolatedModules`) and don't type-check |
| `start` | `NODE_ENV=production pm2 start ./build/src/app.js -i 5 --attach --watch \| bunyan` |
| `start:worker` | `NODE_ENV=production pm2 start ./build/src/worker.js --name worker --attach \| bunyan` |
| `stop` / `delete` | `pm2 stop all` / `pm2 delete all` |
| `test` | jest with coverage, `-w=1 --forceExit --detectOpenHandles`, run with `NODE_OPTIONS=--experimental-vm-modules` so Jest can load ESM-only packages (`jose`) |
| `lint:check` / `lint:fix` | ESLint 10 flat config (`eslint.config.mjs`, typescript-eslint, prettier): single quotes, semicolons required |
| `prettier:check` / `prettier:fix` | printWidth 140, singleQuote, no trailing commas |
| `seeds:dev` / `seeds:prod` | `tsx src/seeds.ts` / `node ./build/src/seeds.js`: create 10 fake users through `POST {API_URL}/signup` (generates canvas avatars) |

### Dependency notes

- `overrides` in `api/package.json` forces `glob` to `^15.0.9` and `minimatch` to `^11.0.19`, past the moderate advisories `npm audit` reported for older versions (glob ≤14.0.5, minimatch 7.0.0–11.0.7).
  - The old versions came from Jest 30.5 (`@jest/reporters`, `jest-config`, `jest-runtime`, and `test-exclude` through `babel-plugin-istanbul`) and from bunyan's optional `mv` (`rimraf@2` → `glob@6`).
  - Each of those calls only `glob()`, `glob.sync()` or `minimatch(path, pattern, options)`, which the new majors keep. `mv` always passes `disableGlob`, so rimraf only loads glob.
  - When a Jest release depends on glob 15 itself, check `npm ls glob minimatch` and drop the overrides that are no longer needed.
- npm 12 blocks install scripts by default. `allowScripts` in `api/package.json` allows `canvas` (prebuilt binary for the seeder) and denies the optional native add-ons `@parcel/watcher`, `msgpackr-extract` and `dtrace-provider`, which all have JS fallbacks.
- The `typescript` dependency stays the TypeScript 6 alias until typescript-eslint supports TypeScript 7 (8.76 supports `<6.1`); see CLAUDE.md.

## 10.3 Deployment

No production deployment is defined in this repository. The AWS setup (Terraform, EC2 user-data and CodeDeploy) was removed on 2026-12-20, and how to deploy is still to be decided.

Whatever the target, the server needs:

- `npm run build`, then `npm start` (pm2, 5 processes; see [01-architecture.md §1.5](01-architecture.md#15-process-model)). Or the [`api/Dockerfile`](../api/Dockerfile) image, which runs one process (`node build/src/app.js`) and is restarted by its container runtime; for a worker process, run it with the command `node build/src/worker.js`. To keep jobs off the API processes, set `RUN_WORKERS=false` for them and run `npm run start:worker` (one or more worker processes, on the same or another host).
- MongoDB, Redis with persistence (AOF or RDB snapshots) and `maxmemory-policy noeviction` (on Redis Cluster or a managed Redis with only database 0, set `REDIS_CACHE_DB=0` and `REDIS_QUEUE_DB=0`), an SMTP server and Openinary. Queued jobs hold writes that are not in Mongo yet, so the API refuses to start without them ([04-redis-cache.md §4.5](04-redis-cache.md#45-consistency-model)). A lost cache is rebuilt from Mongo when the API starts.
- A process manager that restarts the API when it exits: pm2 does. An API process shuts down when Redis loses the cache, so that its restart rebuilds it.
- The required variables from §10.1, plus `NODE_ENV=production`, `OPS_PASSWORD` and the `OPENINARY_*` values.
- HTTPS in front: in production the session cookie is `SameSite=None; Secure`, and `trust proxy` is set for one proxy hop.
- A health check on `GET /health`.
- Before the first deploy over old data: drain the jobs left under the old Bull `bull:*` keys (BullMQ uses `bullmq:*`, see [05-queues-and-workers.md](05-queues-and-workers.md)). Media uploaded to Cloudinary before the switch to Openinary was not migrated.
- The Kong gateway in front ([13-api-gateway.md](13-api-gateway.md)), with TLS (on Kong or a load balancer), `KONG_TRUSTED_IPS`/`KONG_REAL_IP_HEADER` when a load balancer sits in front of it, and the API reachable only from Kong.

## 10.4 Monitoring

`GET /metrics` serves Prometheus metrics in the text format ([`metrics.ts`](../api/src/shared/globals/helpers/metrics.ts), using `@prometheus-io/client`). It is behind the ops Basic auth, so a scraper needs `OPS_USERNAME` / `OPS_PASSWORD`:

```yaml
scrape_configs:
  - job_name: refchat-api
    basic_auth: { username: admin, password: <OPS_PASSWORD> }
    static_configs:
      - targets: ['api-host:3013']
```

- **Default Node.js metrics**: CPU, memory, event-loop lag, GC, handles (`process_*`, `nodejs_*`).
- **`http_request_duration_seconds`** (histogram), labelled `method`, `route` and `status_code`. `route` is the route pattern (`/api/v1/post/comments/:postId`), so ids don't create a time series each. A request that reaches no route has `route="unmatched"`: unknown paths (404) and requests that `authMiddleware.verifyUser` rejects before the route (401). Requests for `/metrics` itself are not timed.
- Every series has `app_instance`, pm2's `NODE_APP_INSTANCE`. Each process counts only its own requests, and under pm2 cluster mode all of them share port 3013, so a scrape reaches whichever process pm2 picks. Because `app_instance` keeps each process's series apart, `sum(rate(http_request_duration_seconds_count[5m]))` still adds up correctly, but each process is sampled only every few scrapes. For exact per-scrape figures, give each process its own metrics port.
- Worker processes (`api/src/worker.ts`) serve no metrics; Bull Board at `/queues` shows the queues.

swagger-stats and its `/api-monitoring` UI were removed on 2026-12-20 (unmaintained since 2023, and the source of both high `npm audit` findings).

### Local Prometheus and Grafana

`make monitoring-up` starts Prometheus and Grafana (compose profile `monitoring`). Together they chart every request through the Kong gateway, plus the API process.

| | Where | Config |
|---|---|---|
| Grafana | http://localhost:3011, login `admin` / `YH2xFchzgufv`. It opens on the dashboard **RefChat: gateway and API** | [`monitoring/grafana/`](../monitoring/grafana/): the datasource and dashboard provisioning, and the dashboard JSON |
| Prometheus | http://localhost:9090 (no login). Keeps 15 days in `./.data/prometheus` | [`monitoring/prometheus.yml`](../monitoring/prometheus.yml) |

Both ports are bound to localhost. `make monitoring-down` removes the containers and keeps the data; `make monitoring-logs` follows their logs.

**What Prometheus scrapes** (every 15 s):

- `kong`: Kong's `prometheus` plugin at `kong:8100/metrics` ([13-api-gateway.md §13.4](13-api-gateway.md#134-request-ids-logs-and-metrics)).
- `refchat-api`: the API's `/metrics`, with `OPS_USERNAME` / `OPS_PASSWORD` from `api/.env`.
  - It scrapes the `api` container when it runs, and otherwise port 3013 of the host (`npm run dev`).
  - It doesn't scrape both, because both reach the same process when the container runs, and every request would count twice.
  - The container's entrypoint checks the `api` container's `/health` every 15 s and rewrites the target file when the answer changes. So starting or stopping the backend needs no restart; the switch shows in `make monitoring-logs`.
- `prometheus`: Prometheus itself.

**The dashboard.** Filter it with the **Kong route** and **API route** variables. It has these sections:

- **Gateway: overview.** Requests/s, requests in the range, 5xx and 4xx rates, p95 latency, and how many responses Kong produced itself (`source="kong"`: rate limits, body limits, upstream errors).
- **Gateway: traffic.**
  - Requests/s by route, by status class and by status code; errors by route; traffic by upstream service.
  - Totals in the range by route and by status code.
  - A per-route table of requests, 4xx and 5xx shares, p50/p95 latency and bytes sent.
- **Gateway: latency.** p50/p95/p99 of the total, upstream and Kong-only latency; p95 and average by route; a latency heatmap.
- **Gateway: bandwidth.** Ingress and egress, by route, and the average request and response sizes.
- **Gateway: Kong node.** Version and scrape status, connections by state, new connections and requests/s, Nginx timers, Lua VM memory per worker, shared-dictionary use (the rate-limit counters included).
- **API.**
  - Requests/s, the 5xx rate, p95 latency, uptime, event-loop lag and scrape status.
  - Requests and latency by route and status, with a per-route table.
  - CPU, memory and heap spaces, event-loop lag and utilization, GC time, active handles, open file descriptors.
- **Scrape targets.** Each target's state, scrape time and sample count.

**Caveats:**

- Kong counts only requests that match a route. A path that matches none gets Kong's 404 and appears in no metric.
- A counter series that appears for the first time (a new route or status code) adds nothing to `rate()` and `increase()` until its second scrape. So a burst that creates a new series is undercounted by that first scrape.
- Changes made to the dashboard in Grafana stay in `./.data/grafana` until the JSON file changes. To keep them, export the dashboard (Share → Export) over [`monitoring/grafana/dashboards/refchat.json`](../monitoring/grafana/dashboards/refchat.json). New JSON files in that folder are loaded too.
- If `OPS_PASSWORD` changes, recreate Prometheus (`make monitoring-up`): it reads the password when it starts.

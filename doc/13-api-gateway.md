# 13. API gateway (Kong)

[← Privacy and blocking](12-privacy-and-blocking.md) · [Index](README.md) · [Web app →](14-ui-app.md)

[Kong Gateway](https://github.com/Kong/kong) OSS 3.9.5 is the public entry point: clients, the web app in `ui/` among them ([14-ui-app.md](14-ui-app.md)), reach the API, Socket.IO and the media files through it on port 3014. It runs DB-less from one declarative file, [`gateway/kong.yml`](../gateway/kong.yml), as the `kong` service in [`docker-compose.yml`](../docker-compose.yml).

3.9.5 is the last open-source (Apache 2.0) release. Kong 3.10 and later ship only as the Enterprise image `kong/kong-gateway`.

## 13.1 What it does

| Duty | How | Where |
|---|---|---|
| Exposes only the public routes | Routes for `/api/v1`, `/socket.io/`, `/health` and `/media/t/`. Anything else (`/queues`, `/metrics`, `/env`) gets Kong's 404 | `routes` in `kong.yml` |
| Rate limits per client IP | `rate-limiting`, counters in each Kong node's memory (`policy: local`) | §13.3 |
| Caps request bodies | `request-size-limiting`: 1 MB on most routes, 50 MB where a file is uploaded | §13.3 |
| Request ids | `correlation-id` sets `X-Request-ID` (a UUID, or the client's own) on the request to the API and on the response. Kong's access log prints it; the API logs it with its errors | §13.4 |
| Gateway metrics | `prometheus`: requests per service, route and status, latencies, bandwidth | §13.4 |
| Serves the media | `/media/t/<path>` → Openinary's `/t/<path>`, GET and HEAD only, so Openinary's upload API and dashboard stay unreachable | §13.2 |

The API keeps its own security middleware (helmet, CORS, hpp, the 50 MB body parser, ops Basic auth), so it stays safe when called directly, as in local development.

## 13.2 Routes

| Route | Paths | Service | Rate limit per IP | Body limit |
|---|---|---|---|---|
| `auth` | `/api/v1/signup`, `/signin`, `/forgot-password`, `/reset-password/:token` | API | 10 a minute and 60 an hour | 50 MB (signup carries the avatar) |
| `uploads` | `/api/v1/chat/message`, `/images/profile`, `/images/background`, `/post/image/:id`, `/post/video/:id` (create included: `:id` is `post`) | API | the API's limit (`GATEWAY_API_RATE_LIMIT`, 300 a minute by default) | 50 MB |
| `api` | everything else under `/api/v1` | API | `GATEWAY_API_RATE_LIMIT` a minute (300 unless set; `api/.env` sets 1200 for local development), one counter for `api`, `uploads` and `health` | 1 MB |
| `socket-io` | `/socket.io/` (long-polling and WebSocket) | API | 600 a minute, its own counter | 1 MB (Socket.IO's own default) |
| `health` | `/health` (GET, HEAD) | API | the API's limit | 1 MB |
| `media` | `/media/t/` (GET, HEAD) | Openinary `http://openinary:3000/t` | 2000 a minute | — |

- **Which route matches.** The `auth` and `uploads` routes are regular expressions, case-insensitive, with an optional trailing slash, because Express matches paths that way. Kong evaluates regex routes before prefix routes. Once the auth limit is used up, variants such as `/api/v1/SignIn/`, `/API/v1/signin`, `/api/v1//signin`, `/api/v1/sign%69n` and `/api/v1/x/../signin` get a 429 or a 404, never the API. The live test checks this.
- **The API's address.** Kong picks it when it starts:
  - `GATEWAY_API_URL` from `api/.env`, when set (compose reads it with `--env-file api/.env`, as the `make` targets do);
  - otherwise `http://api:3013`, the `api` container over the compose network, when it runs (`make app-up`);
  - otherwise `http://host.docker.internal:3013`, the API on the host (`npm run dev`). On Linux, compose maps `host.docker.internal` with `extra_hosts`.

  Kong logs its choice (`gateway: the API is at ...`). `make app-up` and `make app-down` restart Kong so that it picks again; after any other change, `make gateway-reload`. Kong re-resolves hostnames every 5 seconds (`KONG_DNS_VALID_TTL`), so a recreated container with a new IP is found again.
- **The API routes' limit.** `GATEWAY_API_RATE_LIMIT` from `api/.env` sets the requests a minute per IP on the `api`, `uploads` and `health` routes: 300 when unset, and a value that isn't a whole number stops Kong at start. Local development sets 1200, because the web app's end-to-end suite (`ui/e2e`) runs many browsers from one IP and sends about 400 requests a minute. `make gateway-reload` applies a change.
- **Media URLs.** With `OPENINARY_PUBLIC_URL=http://localhost:3014/media` (the default in `api/.env`), the API hands out media URLs through the gateway: `http://localhost:3014/media/t/<path>`. It still uploads to Openinary directly, at `OPENINARY_URL`.
- **Socket.IO.** Both transports pass through. With one API process no sticky routing is needed. Several API processes behind Kong would need sticky long-polling (a Kong upstream with `hash_on`), or clients that use WebSocket only, as the web app (`ui/`) does.

## 13.3 Limits

- **Rate limits.**
  - A plugin on a route replaces the one on its service. So the `auth` and `socket-io` routes count apart from the rest of the API.
  - Over the limit, Kong answers `429 {"message": "Too many requests: try again later"}` with `Retry-After`.
  - Every response carries `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` and `X-RateLimit-*-Minute`.
  - Counters live in each Kong node's memory and count per fixed window (the current minute or hour). They reset when Kong restarts, and several Kong nodes would each count apart.
  - The count is not exact under a fast burst: Kong can let one or two requests past the limit, and `RateLimit-Remaining` can lag a request behind. In the live test the first refusal came at request 301 to 303 of a minute.
- **Body limits.** Kong answers `413 {"message": "Request size limit exceeded"}` before the body reaches Node.
- **CORS on Kong's own errors.** Kong's 429 and 413 responses would have no CORS headers, and a browser would report a CORS error instead of the status. So a `response-transformer` on the API service adds `Access-Control-Allow-Origin: <CLIENT_URL>` and `Access-Control-Allow-Credentials: true` to every response that lacks them. The API's own responses already have them and are not changed.
- **Client IPs.** Kong counts by the address that connects to it. It sends `X-Forwarded-For` to the API, which trusts one proxy hop (`trust proxy` in `setupServer.ts`), so `req.ip` is the same client.
  - Behind a load balancer, set `KONG_TRUSTED_IPS` and `KONG_REAL_IP_HEADER`, or every client counts as the load balancer.
  - Locally, all requests from the host come from Docker's gateway address and share one counter.

## 13.4 Request ids, logs and metrics

- **Request ids.** [`request-id.ts`](../api/src/shared/globals/helpers/request-id.ts) keeps the `X-Request-ID` that Kong set, or makes a UUID when the API is called directly. It echoes the id and stores it in `res.locals.requestId`. The global error handler logs with it, as `"requestId"`.
- **Access log.** Kong's access log (`docker compose logs kong`) has one line per request, ending in `upstream=<status> request_id=<id>`. The format is set by `KONG_NGINX_HTTP_LOG_FORMAT` in compose.
- **Prometheus metrics.** They are at `http://localhost:8100/metrics`, Kong's status listener, bound to localhost and not proxied. They include `kong_http_requests_total{service,route,code,source}` (`source="kong"` for Kong's own 429/413 and upstream errors; a request that matches no route gets Kong's 404 and is not counted), `kong_request_latency_ms`, `kong_upstream_latency_ms` and `kong_bandwidth_bytes`. The API's own metrics stay at its `/metrics`. `make monitoring-up` starts Prometheus and Grafana with a dashboard of both: http://localhost:3011 ([10-configuration-and-deployment.md §10.4](10-configuration-and-deployment.md#104-monitoring)).
- **Admin API.** It is at `http://localhost:3015`, also local only. In DB-less mode it is read-only, but `POST /config` replaces the whole configuration until the next restart.
- **Headers.** `KONG_HEADERS=off` keeps the `Server`/`Via` headers that name Kong and its version, and the latency headers, out of responses.

## 13.5 Changing the configuration

1. Edit [`gateway/kong.yml`](../gateway/kong.yml). `{{API_URL}}` (see §13.2) and `{{CLIENT_URL}}` (`CLIENT_URL` in `api/.env`) are filled in when the container starts.
2. `make gateway-check` validates the file with Kong's own parser (`kong config parse`).
3. `make gateway-reload` restarts Kong to load it. A file Kong can't parse stops it from starting, and `docker compose logs kong` says why.

To add an endpoint that takes a file, add its path to the `uploads` route, or Kong refuses bodies over 1 MB. A new public path outside `/api/v1` needs its own route.

## 13.6 Not covered

- **TLS.** Kong listens on plain HTTP. In production, the session cookie is `SameSite=None; Secure`, so a deployment needs HTTPS in front of the API: TLS on Kong (`KONG_PROXY_LISTEN` with `ssl` and a certificate) or on a load balancer. See [10-configuration-and-deployment.md §10.3](10-configuration-and-deployment.md#103-deployment).
- **Load balancing** over several API processes, with health checks and sticky long-polling.
- **Authentication at the gateway.** The JWT sits inside the signed cookie-session cookie, so the API checks it.
- **Direct access.** In local development the API still answers on port 3013, without the gateway's limits. In production, only Kong should reach it.

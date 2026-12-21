# 9. Testing

[← Email & media](08-email-and-media.md) · [Index](README.md) · Next: [Configuration & deployment →](10-configuration-and-deployment.md)

## 9.1 What is tested

Only **controllers** have unit tests, with every dependency mocked; there are no unit tests for services, caches, workers or sockets. The whole backend, with real MongoDB, Redis, queues, Mailpit and Openinary, is covered by the end-to-end suite in [§9.6](#96-end-to-end-tests), which sends HTTP requests to every endpoint (Socket.IO events are not checked).

- Test location: `api/src/features/<feature>/controllers/test/*.test.ts`. Jest's `testMatch` is `<rootDir>/src/**/test/*.ts`.
- Shared fixtures: [`api/src/mocks/*.mock.ts`](../api/src/mocks), with one file per domain (`auth`, `user`, `post`, `reactions`, `followers`, `image`, `notification`, `chat`, `visibility`).
- Privacy and blocking: [`api/src/test/privacy-and-blocking.test.ts`](../api/src/test/privacy-and-blocking.test.ts) checks each enforcement point, and [`visibility.test.ts`](../api/src/shared/globals/helpers/test/visibility.test.ts) the rules module ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)).
- Config: [`jest.config.ts`](../api/jest.config.ts) (@swc/jest transform with legacy decorators, node env, path alias mapping, coverage on by default). SWC only strips types; `npm run typecheck` checks them.

The web app in `ui/` has its own unit tests (Vitest) and browser tests (Playwright): [14-ui-app.md §14.4](14-ui-app.md#144-tests).

## 9.2 Running

```bash
make test                                                             # all tests, coverage, 1 worker (= npm test in api/)
make test-file FILE=api/src/features/post/controllers/test/create-post.test.ts  # one file
make test-file FILE=api/src T="should send correct json response"                 # by test name
make test-file FILE=api/src/features/chat                                          # a folder
# Or from api/; npx needs the flag that lets Jest load ESM-only packages (jose):
cd api
npm test
npx cross-env NODE_OPTIONS=--experimental-vm-modules jest src/features/post/controllers/test/create-post.test.ts
```

No Redis or Mongo is needed, because everything is mocked.

## 9.3 Anatomy of a controller test

From [`create-post.test.ts`](../api/src/features/post/controllers/test/create-post.test.ts):

```ts
jest.useFakeTimers();
jest.mock('@service/queues/base.queue');            // 1. stop BullMQ from connecting to Redis
jest.mock('@service/redis/post.cache');             // 2. auto-mock the cache class
jest.mock('@global/helpers/media-upload');          // 3. no real uploads

new postServer.SocketIOPostHandler(new Server());  // 4. give the socket emitter a real (unconnected) Server

describe('Create', () => {
  beforeEach(() => jest.restoreAllMocks());
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers(); });

  it('should send correct json response', async () => {
    const req = postMockRequest(newPost, authUserPayload) as Request;  // 5. fake req/res from api/src/mocks
    const res = postMockResponse();
    jest.spyOn(postServer.socketIOPostObject, 'emit');
    const spy = jest.spyOn(PostCache.prototype, 'savePostToCache');
    jest.spyOn(postQueue, 'addPostJob');

    await Create.prototype.post(req, res);                              // 6. call the prototype method

    expect(postQueue.addPostJob).toHaveBeenCalledWith('addPostToDB', { key: req.currentUser?.userId, value: spy.mock.calls[0][0].createdPost });
    expect(res.status).toHaveBeenCalledWith(201);
  });
});
```

### Rules of thumb

| Need | How |
|---|---|
| Any controller that imports a queue | `jest.mock('@service/queues/base.queue')`. **Always do this**, or BullMQ tries to connect. |
| Cache calls | `jest.mock('@service/redis/<x>.cache')` + `jest.spyOn(XCache.prototype, 'method').mockResolvedValue(...)` |
| DB service reads | `jest.spyOn(xService, 'method').mockResolvedValue(...)` (or `jest.mock('@service/db/x.service')`) |
| Controllers that check privacy or blocks | `jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());`. The rules stay real; the lookups default to no blocks and a Public post by `POST_AUTHOR_ID`, and `withVisibleCounts` returns the posts unchanged. Set others with `jest.mocked(visibility.getViewer).mockResolvedValue(testViewer(id, { hidden: [...] }))` or `getPostAccess`. Without this the controller reaches Redis. |
| Socket emitter | `new module.SocketIOXHandler(new Server())` (image, notification: `new module.SocketIOXHandler().listen(new Server())`), then `jest.spyOn(module.socketIOXObject, 'emit')`. Don't overwrite the export: @swc/jest compiles exports as read-only getters, so `Object.defineProperty` on a module throws |
| Validation failures | `await expect(Ctl.prototype.m(req, res)).rejects.toMatchObject({ statusCode: 400 })`. Older tests use `expect.assertions(n)` and `await Ctl.prototype.m(req, res).catch((error: CustomError) => { … })`. |
| Fake request | `authMockRequest(sessionData, body, currentUser?, params?)` or `postMockRequest(body, currentUser, params)` |
| Fake response | `authMockResponse()` / `postMockResponse()`: `status` and `json` are `jest.fn()` returning `res` |
| Current user payload | `authUserPayload` from [`auth.mock.ts`](../api/src/mocks/auth.mock.ts) |
| User fixtures | `existingUser`, `mergedAuthAndUserData` from [`user.mock.ts`](../api/src/mocks/user.mock.ts) |

**Pitfall:** a `.catch(...)` that is not awaited, or has no `expect.assertions(n)`, lets the test pass when nothing is thrown, because the assertions never run. Prefer `rejects`.

## 9.4 Coverage

`collectCoverage: true` with thresholds at 1 %, so coverage never fails the run. Reports go to `api/coverage/` (`text-summary` + `lcov`).

## 9.5 Manual API testing

Use the [`api/endpoints/*.http`](../api/endpoints) files with the VS Code REST Client extension or the JetBrains HTTP client. `@baseUrl = http://localhost:5000`, `@urlPath = api/v1`. Run `auth.http` → signin first so the session cookie is stored.

To get realistic data, `npm run seeds:dev` creates 10 users through `POST {API_URL}/signup`. Set `API_URL` to include `/api/v1`, and keep the server running.

## 9.6 End-to-end tests

[`api/e2e`](../api/e2e) holds an end-to-end suite: TypeScript tests (Jest + @swc/jest, Node's `fetch`) that send real HTTP requests to a running backend, the Docker one by default, and check the responses and their effects (MongoDB writes by the queue jobs, emails in Mailpit, uploads to Openinary).

```bash
make e2e                                    # make up (rebuilds the api and worker images), then the suite
make e2e-run                                # the suite only, against the backend already running
make e2e-run FILE=api/e2e/tests/04 T="video"  # some files / tests (the endpoint check then only reports)
make e2e-check                              # routes vs api/endpoints/*.http (and the last run): no requests
# or in api/: npm run e2e, npm run e2e:check
```

- **Layout**: `tests/NN-<area>.e2e.ts`, one file per [`api/endpoints/NN-<area>.http`](../api/endpoints) and following the same steps, plus error cases (validation 400, ownership 403, missing 404, blocks). `lib/client.ts` is a client per user that keeps the session cookie; `lib/helpers.ts` creates users, posts and reads Mailpit; `fixtures/tiny.mp4` is the video the post tests upload.
- **Independent files**: every file signs up its own users with random 8-character names (`e…`), so files run alone or in any order and never depend on earlier data. Each run leaves those users and their posts in the database; `make docker-clean` deletes all data.
- **Asynchronous writes**: what a queue job writes (MongoDB, emails) is checked with `eventually(...)`, which retries for up to `E2E_EVENTUALLY_TIMEOUT_MS` (20 s).
- **Target**: `E2E_BASE_URL` (default `http://localhost:5000`, the `api` container of `make up`). The suite also works against `npm run dev`, or through Kong (`http://localhost:8000`) except for the ops routes, which Kong doesn't proxy, and the auth rate limit (10 a minute), which the suite exceeds. Other settings: `E2E_MAILPIT_URL`, `E2E_MAILPIT_AUTH`; the ops Basic auth comes from `OPS_USERNAME` / `OPS_PASSWORD` in `api/.env`.

### Gateway happy flow

`make e2e-gateway` (`npm run e2e:gateway` in `api/`) runs [`e2e/gateway/happy-flow.gw.ts`](../api/e2e/gateway/happy-flow.gw.ts) alone, against the stack already running: one quick happy flow through the Kong gateway (`E2E_GATEWAY_URL`, default `http://localhost:8000`, [13-api-gateway.md](13-api-gateway.md)). Two users sign up and sign in, the profile picture loads through `/media`, each user writes a post, and comments on and reacts to the other's post; then the comments, reactions and feed are read back. Every response must carry Kong's rate-limit headers (10 a minute on the auth route, `GATEWAY_API_RATE_LIMIT` on the rest, read from `api/.env`), so a request that bypassed the gateway fails. It sends 19 requests, 4 of them to the auth route, which Kong limits to 10 a minute and 60 an hour per IP: run it at most twice a minute, or Kong answers 429. It writes no request log and has no endpoint report.

### Endpoint report

After the run, a reporter ([`lib/endpoint-report.ts`](../api/e2e/lib/endpoint-report.ts)) prints one line per route of the API, also saved to `api/e2e/.results/endpoints.txt`:

```text
RESULT    METHOD  PATH                                   .http file          e2e requests (status codes)
PASS      POST    /api/v1/post/video/post                04-posts            1 (201)
```

`PASS`: every test that called the route passed and at least one got a 2xx; `FAIL`: a test that called it failed; `NO 2XX`: only error cases were tested; `UNTESTED`: no test called it. The routes are read from the source (`routes.ts`, the feature route files and `OPS_PATHS`), so a new endpoint shows up without any list to update. On a full run, the run fails when an endpoint is not `PASS`, has no request in a `.http` file, or a `.http` request matches no route. So **a new endpoint needs a `.http` request and an e2e test**.


# 9. Testing

[← Email & media](08-email-and-media.md) · [Index](README.md) · Next: [Configuration & deployment →](10-configuration-and-deployment.md)

## 9.1 What is tested

Only **controllers** have tests. They are unit tests and every dependency is mocked. There are no tests for services, caches, workers, sockets, or for integration against real Redis or Mongo.

- Test location: `api/src/features/<feature>/controllers/test/*.test.ts`. Jest's `testMatch` is `<rootDir>/src/**/test/*.ts`.
- Shared fixtures: [`api/src/mocks/*.mock.ts`](../api/src/mocks), with one file per domain (`auth`, `user`, `post`, `reactions`, `followers`, `image`, `notification`, `chat`, `visibility`).
- Privacy and blocking: [`api/src/test/privacy-and-blocking.test.ts`](../api/src/test/privacy-and-blocking.test.ts) checks each enforcement point, and [`visibility.test.ts`](../api/src/shared/globals/helpers/test/visibility.test.ts) the rules module ([12-privacy-and-blocking.md](12-privacy-and-blocking.md)).
- Config: [`jest.config.ts`](../api/jest.config.ts) (@swc/jest transform with legacy decorators, node env, path alias mapping, coverage on by default). SWC only strips types; `npm run typecheck` checks them.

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

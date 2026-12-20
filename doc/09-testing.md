# 9. Testing

[← Email & media](08-email-and-media.md) · [Index](README.md) · Next: [Configuration & deployment →](10-configuration-and-deployment.md)

## 9.1 What is tested

Only **controllers** have tests. They are unit tests and every dependency is mocked. There are no tests for services, caches, workers, sockets, or for integration against real Redis or Mongo.

- Test location: `src/features/<feature>/controllers/test/*.test.ts`. Jest's `testMatch` is `<rootDir>/src/**/test/*.ts`.
- Shared fixtures: [`src/mocks/*.mock.ts`](../src/mocks), with one file per domain (`auth`, `user`, `post`, `reactions`, `followers`, `image`, `notification`, `chat`).
- Config: [`jest.config.ts`](../jest.config.ts) (ts-jest preset, node env, path alias mapping, coverage on by default).

## 9.2 Running

```bash
npm test                                                          # all tests, coverage, 1 worker
make test-file FILE=src/features/post/controllers/test/create-post.test.ts  # one file
# npx needs the flag that lets Jest load ESM-only packages (jose):
npx cross-env NODE_OPTIONS=--experimental-vm-modules jest src/features/post/controllers/test/create-post.test.ts
make test-file FILE=src T="should send correct json response"                 # by test name
make test-file FILE=src/features/chat                                          # a folder
```

No Redis or Mongo is needed, because everything is mocked.

## 9.3 Anatomy of a controller test

From [`create-post.test.ts`](../src/features/post/controllers/test/create-post.test.ts):

```ts
jest.useFakeTimers();
jest.mock('@service/queues/base.queue');            // 1. stop BullMQ from connecting to Redis
jest.mock('@service/redis/post.cache');             // 2. auto-mock the cache class
jest.mock('@global/helpers/media-upload');          // 3. no real uploads

Object.defineProperties(postServer, {               // 4. give the socket emitter a real (unconnected) Server
  socketIOPostObject: { value: new Server(), writable: true }
});

describe('Create', () => {
  beforeEach(() => jest.restoreAllMocks());
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers(); });

  it('should send correct json response', async () => {
    const req = postMockRequest(newPost, authUserPayload) as Request;  // 5. fake req/res from src/mocks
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
| Socket emitter | `Object.defineProperties(module, { socketIOXObject: { value: new Server(), writable: true } })` then `jest.spyOn(..., 'emit')` |
| Validation failures | Call the handler and assert in `.catch((error: CustomError) => { expect(error.statusCode)…; expect(error.serializeErrors().message)… })` |
| Fake request | `authMockRequest(sessionData, body, currentUser?, params?)` or `postMockRequest(body, currentUser, params)` |
| Fake response | `authMockResponse()` / `postMockResponse()`: `status` and `json` are `jest.fn()` returning `res` |
| Current user payload | `authUserPayload` from [`auth.mock.ts`](../src/mocks/auth.mock.ts) |
| User fixtures | `existingUser`, `mergedAuthAndUserData` from [`user.mock.ts`](../src/mocks/user.mock.ts) |

**Pitfall:** many validation tests use `.catch(...)` without `await` or `return`. If the promise resolves, the assertions never run and the test passes anyway. In new tests, use `await expect(Ctl.prototype.m(req, res)).rejects.toMatchObject({ statusCode: 400 })`.

## 9.4 Coverage

`collectCoverage: true` with thresholds at 1 %, so coverage never fails the run. Reports go to `coverage/` (`text-summary` + `lcov`).

## 9.5 Manual API testing

Use the [`endpoints/*.http`](../endpoints) files with the VS Code REST Client extension or the JetBrains HTTP client. `@baseUrl = http://localhost:5000`, `@urlPath = api/v1`. Run `auth.http` → signin first so the session cookie is stored.

To get realistic data, `npm run seeds:dev` creates 10 users through `POST {API_URL}/signup`. Set `API_URL` to include `/api/v1`, and keep the server running.

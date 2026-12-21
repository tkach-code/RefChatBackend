# ui/CLAUDE.md

The web app: Vite, React 19, TypeScript, React Router, TanStack Query, socket.io-client and CSS Modules, no component library. Docs: `doc/14-ui-app.md`. Follow `ui/design.md` (design rules, screens, backend gaps) for any UI change, and record deviations there.

- Every request goes to Kong (`VITE_GATEWAY_URL` in `ui/.env`, default `http://localhost:3014`) through `src/api/client.ts` (`api`, or `upload` for files with progress), and media through `mediaUrl` in `src/config.ts`. The API on :3013 is for tests only. The app runs on :3010, the backend's `CLIENT_URL` (CORS).
- Endpoint wrappers live in `src/api/<area>.ts`, response types in `src/api/types.ts` taken from the backend's interfaces. A UI feature the API lacks needs a backend change first (with its docs, `.http` request and API e2e test), or stays out (design.md §13).
- Socket.IO is WebSocket-only, one connection in `src/realtime/RealtimeProvider.tsx`; each area's live component (`PostActivity`, `PeopleActivity`, `ChatActivity`, `ActivityLive`) updates query caches from events.
- A `.tsx` file exports only components (ESLint's react-refresh rule): hooks, keys and helpers go in `.ts` files.
- Accessible names: text in adjacent spans runs together, so put separating spaces outside spans as `{' '}`.

## Tests

- **Unit** (Vitest + React Testing Library), next to the code: `fakeApi` from `src/test/fetch.ts` answers requests keyed `"METHOD /path"` (an unfaked request fails); `renderRoutes` from `src/test/render.tsx` renders the real routes with a `FakeSocket`. TanStack notifies on a later tick: use `findBy`/`waitFor` after actions.
- **Playwright** (`e2e/`, projects `desktop`, `mobile` 390px, `narrow` 320px for `accessibility.spec.ts` only) creates users on the API at :3013 (Kong allows 10 sign-ins a minute) and checks pages through roles and names. A new screen gets a spot in `accessibility.spec.ts` (axe, no sideways scrolling). Sign-ups failing with 503 mean Openinary's per-key rate limit wasn't raised: run `make openinary-key`.

# RefChat UI: implementation plan and progress

The plan for building the React + TypeScript UI in `ui/` (design: [design.md](design.md)). Each section is approved before it starts, done on the branch `feature/ui-app` and committed on its own. A section is ticked when it is committed.

- [x] **S0. Tracking**: branch, this checklist, the design decisions in `design.md`.
- [x] **S1. Backend: `GET /post/:postId`**: controller with the visibility check (404 when hidden or missing), route, unit test, `.http` request, e2e test, API reference and post feature docs.
- [x] **S2. UI scaffold and developer experience**: `ui/` npm project (Vite, React 19, TypeScript 7 typecheck, ESLint, Prettier, Vitest + React Testing Library, Node 26), `ui/.env.development.example` with `VITE_GATEWAY_URL`, dev server on :3000, Makefile `ui-*` targets, `make setup`/`env`/`check` include the UI.
- [x] **S3. UI in Docker**: `ui/Dockerfile` (Vite build, nginx with SPA fallback), compose service `ui` on :3000 in profile `ui` (not `app`, so that `make app-up` keeps :3000 free for `make ui-dev`), started by `make up`; `ui-up`, `ui-down`, `ui-logs`.
- [x] **S4. Playwright infrastructure**: `ui/playwright.config.ts` and `ui/e2e` (Chromium desktop and 390px mobile), fixtures giving each test fresh users created on the API at `127.0.0.1:5000` with their sessions (`user`, `userPage`, `newUser`, `pageAs`), a global setup that checks the stack runs, Mailpit helper, `E2E_UI_URL`; `make ui-e2e`, `ui-e2e-run`, `ui-e2e-install`, `ui-e2e-report`.
- [x] **S5. Foundation**: tokens, fonts, primitives, responsive shell; gateway API client and error states, TanStack Query, Socket.IO provider, session.
- [x] **S6. Auth screens**: sign in, sign up with avatar, sign out, forgot and reset password (`/reset-password?token=`, the link the API emails); e2e including the Mailpit reset, the form flows in the desktop project only (Kong's auth limit: 5 of its 10 requests a minute per run).
- [x] **S7. Feed**: note component, Home/Photos/Videos with Load more, new-notes line, live post events; e2e. Only an empty page ends a feed (a page can come back short while posts are deleted). Videos have no e2e (no test video file); the feed rule is unit-tested. Openinary limits uploads per API key per minute, and every e2e user uploads an avatar: running the suite several times a minute gets 503s at sign-up.
- [ ] **S8. Writing and discussion**: composer, edit, delete, note detail, reactions, comments, live updates; e2e with two users.
- [ ] **S9. People and profiles**: profile with tabs, People, suggestions, search, follow and block, online presence; e2e.
- [ ] **S10. Chat**: conversations, messages with images, read state, reactions, deletion, block state; e2e with two users.
- [ ] **S11. Activity**: notifications, mark read, delete, live updates, open a note from a notification; e2e with two users.
- [ ] **S12. Settings**: profile info, social links, avatar and cover, password, email notifications, blocked people; e2e.
- [ ] **S13. Docs and final pass**: `doc/14-ui-app.md`, doc index, README, CLAUDE.md; accessibility, responsive and reduced-motion review; `make check` and `make ui-e2e`.

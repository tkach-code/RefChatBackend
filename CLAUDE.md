# CLAUDE.md

A real-time social network: the backend in `api/` (Node 26, TypeScript, Express 5, MongoDB/Mongoose, Redis, BullMQ, Socket.IO, Openinary for media) and its web app in `ui/` (React), which reaches the backend only through the Kong gateway. Each is its own npm project with its own `CLAUDE.md`. The root holds what both share: `docker-compose.yml`, the `Makefile`, `gateway/` (Kong), `monitoring/`, `tools/` (make helpers), `doc/` and the git-ignored `.data/`. Paths in these files are from the repository root.

## Commands

`make help` lists every target. The ones that matter:

- `make check`: lint, prettier, typecheck and tests for `api/` and `ui/`.
- `make up`: everything in Docker (services, Kong, api + worker containers, the web app). `make up-deps` starts only the services, for `make dev` / `make ui-dev` on the host. `make app-up` takes `127.0.0.1:3013`, so it can't run alongside `make dev`.
- `make test-file FILE=api/src/... T="name"`, `make ui-test FILE=src/... T="name"`, `make e2e-run FILE=api/e2e/tests/... T="name"`.

Ports: web app 3010, Grafana 3011, Openinary 3012, API 3013, Kong 3014 (admin 3015).

Local services all use the test login `admin` / `YH2xFchzgufv` (Openinary's dashboard: `admin@refchat.local`). Openinary prints its API key only on first start: `make openinary-key` (run by `make up`) keeps a working one in `api/.env`. Setup details: `doc/10-configuration-and-deployment.md`.

## Cross-platform scripts

npm scripts and Makefile recipes run under both `sh` and `cmd.exe` (npm on Windows always uses `cmd.exe`): use `cross-env` for env vars, double-quoted globs (`\"src/**/*.ts\"` in package.json), bare bin names (`bunyan`, not `./node_modules/.bin/bunyan`), and in the Makefile make functions or `node -e` instead of shell syntax (`[ ]`, `if`, `rm`).

## TypeScript

Both projects run two compilers side by side: `@typescript/native` (an alias of `typescript@7`) provides `tsc` for build and typecheck, while the `typescript` dependency is the alias `@typescript/typescript6`, because typescript-eslint needs the classic compiler API that TypeScript 7 no longer ships. Keep that alias: plain `typescript@7` breaks lint. tsx, @swc/jest and Vite only strip types, so `typecheck` is the only type check.

## Docs

`doc/README.md` indexes the developer docs. When you add or change endpoints, jobs, cache keys, socket events, env vars or gateway routes, update the matching `doc/` page in the same change.

No deployment is defined yet; `doc/10-configuration-and-deployment.md` §10.3 lists what one needs.

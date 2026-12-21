# RefChatBackend App Backend

RefChatBackend App backend server is an interesting real-time social network application. It is developed using [node.js](https://nodejs.org/en/), [typescript](https://www.typescriptlang.org/), [redis](https://redis.io/download/) and [mongodb](https://www.mongodb.com/docs/manual/administration/install-community/).

## Repository layout

- `api/`: the backend (Node.js/TypeScript npm project, its `Dockerfile`, `.env` and `endpoints/` request samples)
- `ui/`: the web app (React + TypeScript, Vite), which talks to the backend only through the Kong gateway: see [doc/14-ui-app.md](doc/14-ui-app.md)
- `docker-compose.yml`, `Makefile`, `gateway/`, `monitoring/`, `tools/`: local services and developer commands, run from the repository root
- `doc/`: developer documentation

## Web app

`ui/` is the RefChat web app: feeds, notes with photos and videos, reactions and comments, profiles, following and blocking, chat, activity and settings, with live updates. It runs on http://localhost:3010 and sends every request to Kong on :3014.

```bash
make setup     # once: installs api/ and ui/, Playwright's Chromium, creates the .env files, starts the services
make dev       # the backend on the host (in one terminal)
make ui-dev    # the web app with hot reload on :3010 (in another)
```

Or `make up` runs everything in Docker, the web app included. `make ui-check` runs its lint, typecheck and unit tests; `make ui-e2e` its Playwright tests (desktop, 390px and 320px) against the stack. See [doc/14-ui-app.md](doc/14-ui-app.md) and the design guide [ui/design.md](ui/design.md).

## Features

1. Signup and signin authentication
2. Forgot password and reset password
3. Change password when logged in
4. Create, read, update and delete posts
5. Post reactions
6. Comments
7. Followers, following, block and unblock
8. Private chat messaging with text, images, gifs, and reactions
9. Image upload
10. In-app notification and email notification

## Main tools

- Node.js
- Typescript
- MongoDB
- Mongoose
- Redis
- Express
- BullMQ
- PM2
- Nodemailer (with Mailpit)
- Openinary (self-hosted image and video storage)
- Jest
- Lodash
- Socket.io

## Requirements

- Node 26 or higher (see `api/.nvmrc`)
- Redis ([https://redis.io/download/](https://redis.io/download/))
- MongoDB ([https://www.mongodb.com/docs/manual/administration/install-community/](https://www.mongodb.com/docs/manual/administration/install-community/))
- Typescript
- Openinary for images and video [https://github.com/openinary/openinary](https://github.com/openinary/openinary) (started by `docker compose up -d`, with its web dashboard at http://localhost:3012, login `admin@refchat.local` / `YH2xFchzgufv`; `make openinary-key` puts its API key in `api/.env`)
- Mailpit for email [https://mailpit.axllent.org/](https://mailpit.axllent.org/) (started by `docker compose up -d`)

You'll need to copy the contents of `api/.env.development.example`, add to `api/.env` file and update with the necessary information (`make env` does the copy).

## Local Installation

- There are three different branches develop, staging and main. The develop branch is the default branch.

```bash
cd RefChatBackend/api
npm install
```
- To start the server after installation, run (in `api/`)
```bash
npm run dev
```
- With `NODE_ENV=development` (as in `api/.env.development.example`) the session cookie works over plain HTTP; nothing in `api/src/setupServer.ts` needs editing.

Make sure MongoDB and Redis are running: `docker compose up -d` (from the repository root) starts them (MongoDB 9, Redis 8) together with Mailpit and Openinary. Every local service uses the test login `admin` / `YH2xFchzgufv`; see the header of `docker-compose.yml`.

## Unit tests

- You can run the command `npm run test` (in `api/`, or `make test` from the root) to execute the unit tests added to the features controllers.

## End-to-end tests

- `make e2e` (from the root) rebuilds and starts everything in Docker (`make up`), then sends real HTTP requests to every endpoint of the backend (`api/e2e`, TypeScript + Jest) and prints one line per endpoint: whether its tests passed, and whether `api/endpoints/*.http` has a request for it.
- `make e2e-gateway` is a quick happy flow through the Kong gateway (`:3014`): two users, their posts, comments and reactions.
- `make e2e-run` runs the suite against the backend that is already running; `make e2e-check` only compares the routes with the `.http` files. See [doc/09-testing.md §9.6](doc/09-testing.md#96-end-to-end-tests).

## API Endpoints

- The actual endpoints for the application can be found inside the folder `api/endpoints`.
- The endpoint files all have a `.http` extension.
- Update the endpoints http files before using.
- The files inside the endpoints folder contains APIs for
  - Authentication
  - Chat
  - Comments
  - Followers, following, block and unblock
  - Health
  - Images
  - Notification
  - Posts
  - Reactions
  - User

## View Data

- `docker compose --profile tools up -d` (or `make up-tools`) also starts Redis Commander at http://localhost:8082 and Mongo Express at http://localhost:8081; log in with `admin` / `YH2xFchzgufv`.
- Download mongodb compass to view data. [https://www.mongodb.com/try/download/compass](https://www.mongodb.com/try/download/compass).

## Makefile commands

```bash
make install
make up-deps   # MongoDB, Redis, Mailpit, Openinary and Kong only
make dev       # the backend on the host, with tsx watch
make ui-dev    # the web app on the host, on :3010
```

Or run everything in Docker: `make up` starts the services, the backend as an `api` and a `worker` container, and the web app on :3010 (it builds the images; rerun it after code changes). It takes port 3013, so don't run `make dev` with it; `make app-down` removes the backend containers again.

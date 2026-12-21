# RefChatBackend developer commands. Run `make` or `make help` to list them.
# The backend (npm project) lives in api/, the web app (npm project) in ui/; the Docker services stay at the root.

# Works from bash/sh on Linux and macOS, and from PowerShell, cmd or Git Bash on Windows
# (make then runs recipes with sh.exe if it is on PATH, otherwise cmd.exe). So recipes are
# plain commands only: no shell syntax such as [ ], if/then, && chains or rm. Logic goes in
# make functions or in `node`, which every developer of this project has.
.DEFAULT_GOAL := help

# The backend's settings: api/.env (also read by compose for ${...} values such as GATEWAY_API_URL)
API_DIR := api
API_ENV := $(API_DIR)/.env
# and ui/.env (VITE_GATEWAY_URL for the ui image)
COMPOSE ?= docker compose $(if $(wildcard $(API_ENV)),--env-file $(API_ENV),) $(if $(wildcard $(UI_ENV)),--env-file $(UI_ENV),)
# npm scripts run in api/ (npm --prefix runs them there)
NPM     ?= npm --prefix $(API_DIR)
# The web app: its npm scripts run in ui/, its settings are ui/.env
UI_DIR  := ui
UI_ENV  := $(UI_DIR)/.env
UI_NPM  ?= npm --prefix $(UI_DIR)
# Every compose profile, so that down/ps/logs cover the optional services too
ALL_PROFILES := --profile tools --profile app --profile workers --profile ui --profile monitoring

# Single-test helpers: make test-file FILE=api/src/features/auth/controllers/test/signin.test.ts T="should throw"
FILE ?=
T    ?=

.PHONY: help
help: ## Show this help
	@node tools/make-help.js $(firstword $(MAKEFILE_LIST))

##@ Setup

.PHONY: install
install: ## Install the backend's npm dependencies (in api/)
	$(NPM) install

.PHONY: env
env: ## Create api/.env and ui/.env from their .env.development.example (keeps an existing .env)
	@node -e "const fs = require('fs'); if (fs.existsSync('$(API_ENV)')) { console.log('$(API_ENV) already exists, leaving it as is'); } else { fs.copyFileSync('$(API_DIR)/.env.development.example', '$(API_ENV)'); console.log('Created $(API_ENV)'); }"
	@node -e "const fs = require('fs'); if (fs.existsSync('$(UI_ENV)')) { console.log('$(UI_ENV) already exists, leaving it as is'); } else { fs.copyFileSync('$(UI_DIR)/.env.development.example', '$(UI_ENV)'); console.log('Created $(UI_ENV)'); }"

.PHONY: setup
setup: install ui-install ui-e2e-install env up-deps openinary-key ## Install deps (api/ and ui/), create the .env files, start MongoDB/Redis/Mailpit/Openinary/Kong

.PHONY: openinary-key
openinary-key: ## Keep a working Openinary API key in api/.env (from Openinary's log on fresh data)
	@node tools/openinary-key.js

.PHONY: openinary-key-renew
openinary-key-renew: ## Create a new Openinary API key (they expire after a year) and save it in api/.env
	@node tools/openinary-key.js --renew

##@ Run

.PHONY: dev
dev: ## Start the dev server with tsx watch (port 5000)
	$(NPM) run dev

.PHONY: dev-worker
dev-worker: ## Start the queue workers alone with tsx watch (run the API with RUN_WORKERS=false)
	$(NPM) run dev:worker

.PHONY: build
build: ## Compile TypeScript to api/build
	$(NPM) run build

.PHONY: start
start: build ## Build, then run production via pm2 (5 instances)
	$(NPM) start

.PHONY: start-worker
start-worker: build ## Build, then run the queue workers alone via pm2 (API needs RUN_WORKERS=false)
	$(NPM) run start:worker

.PHONY: stop
stop: ## Stop all pm2 processes
	$(NPM) run stop

.PHONY: pm2-delete
pm2-delete: ## Delete all pm2 processes
	$(NPM) run delete

.PHONY: seed
seed: ## Seed fake users (dev)
	$(NPM) run seeds:dev

##@ Quality

.PHONY: test
test: ## Run all tests with coverage
	$(NPM) test

.PHONY: test-file
test-file: ## Run one test file: make test-file FILE=path [T="test name"] (path from the root or from api/)
	$(if $(FILE),,$(error Usage: make test-file FILE=api/src/path/to/file.test.ts [T="test name"]))
	$(NPM) test -- $(FILE) $(if $(T),-t "$(T)",)

.PHONY: typecheck
typecheck: ## Type-check with TypeScript 7 (tests only transpile)
	$(NPM) run typecheck

.PHONY: lint
lint: ## Check lint
	$(NPM) run lint:check

.PHONY: lint-fix
lint-fix: ## Fix lint issues
	$(NPM) run lint:fix

.PHONY: format
format: ## Format code with prettier
	$(NPM) run prettier:fix

.PHONY: format-check
format-check: ## Check formatting with prettier
	$(NPM) run prettier:check

.PHONY: check
check: lint format-check typecheck test ui-check ## Lint, format check, type check and tests, for api/ and ui/

##@ Web app (ui/: React + TypeScript, talks to the backend through Kong at :8000)

.PHONY: ui-install
ui-install: ## Install the web app's npm dependencies (in ui/)
	$(UI_NPM) install

.PHONY: ui-dev
ui-dev: ## Start the web app's Vite dev server on :3010 (needs the backend: make dev or make up)
	$(UI_NPM) run dev

.PHONY: ui-build
ui-build: ## Type-check and build the web app to ui/dist
	$(UI_NPM) run build

.PHONY: ui-preview
ui-preview: ui-build ## Build, then serve ui/dist on :3010 as production would
	$(UI_NPM) run preview

.PHONY: ui-test
ui-test: ## Run the web app's unit and component tests (Vitest) [FILE=src/path T="name"]
	$(UI_NPM) test -- $(FILE) $(if $(T),-t "$(T)",)

.PHONY: ui-typecheck
ui-typecheck: ## Type-check the web app with TypeScript 7
	$(UI_NPM) run typecheck

.PHONY: ui-lint
ui-lint: ## Check the web app's lint
	$(UI_NPM) run lint:check

.PHONY: ui-lint-fix
ui-lint-fix: ## Fix the web app's lint issues
	$(UI_NPM) run lint:fix

.PHONY: ui-format
ui-format: ## Format the web app's code with prettier
	$(UI_NPM) run prettier:fix

.PHONY: ui-format-check
ui-format-check: ## Check the web app's formatting with prettier
	$(UI_NPM) run prettier:check

.PHONY: ui-check
ui-check: ui-lint ui-format-check ui-typecheck ui-test ## Lint, format check, type check and tests of the web app

##@ End-to-end tests (real HTTP requests against the backend in Docker, api/e2e)

.PHONY: e2e
e2e: up e2e-run ## Rebuild and start everything in Docker (make up), then run the e2e suite and its endpoint report

.PHONY: e2e-run
e2e-run: ## Run the e2e suite against the running backend (E2E_BASE_URL, default :5000) [FILE=api/e2e/tests/04 T="name"]
	$(NPM) run e2e -- $(FILE) $(if $(T),-t "$(T)",)

.PHONY: e2e-gateway
e2e-gateway: ## Quick happy flow through the Kong gateway (:8000): 2 users, posts, comments, reactions (max 2 runs a minute)
	$(NPM) run e2e:gateway

.PHONY: e2e-check
e2e-check: ## Check every API route against api/endpoints/*.http and the last e2e run (sends no requests)
	$(NPM) run e2e:check

##@ Docker services (MongoDB, Redis, Mailpit, Openinary, Kong)

.PHONY: up
up: up-deps openinary-key app-up-split ui-up ## Start everything in Docker: the services, Kong (:8000), the backend as api + worker containers, the web app (:3010)

.PHONY: up-deps
up-deps: ## Start only MongoDB, Redis, Mailpit, Openinary and Kong (:8000), for `make dev` on the host
	$(COMPOSE) up -d --wait

.PHONY: up-tools
up-tools: ## Start the services (not the backend) plus Mongo Express (:8081) and Redis Commander (:8082)
	$(COMPOSE) --profile tools up -d

.PHONY: gateway-check
gateway-check: ## Validate gateway/kong.yml with Kong (without starting it)
	$(COMPOSE) run --rm --no-deps kong check

.PHONY: gateway-reload
gateway-reload: ## Recreate Kong so it reads gateway/kong.yml and its api/.env settings again
	$(COMPOSE) up -d --force-recreate --no-deps --wait kong

.PHONY: down
down: ## Stop all services, the backend container included
	$(COMPOSE) $(ALL_PROFILES) down

.PHONY: ps
ps: ## Show service status
	$(COMPOSE) $(ALL_PROFILES) ps

.PHONY: logs
logs: ## Follow service logs
	$(COMPOSE) $(ALL_PROFILES) logs -f

.PHONY: docker-clean
docker-clean: ## Stop services and DELETE their data in ./.data
	$(COMPOSE) $(ALL_PROFILES) down -v
	@node -e "require('fs').rmSync('.data', { recursive: true, force: true }); console.log('Deleted ./.data')"

##@ Monitoring (Prometheus + Grafana: the gateway and API dashboard)

.PHONY: monitoring-up
monitoring-up: ## Start Prometheus (:9090) and Grafana (:3011, admin / YH2xFchzgufv) with the RefChat dashboard
	$(COMPOSE) --profile monitoring up -d --wait prometheus grafana

.PHONY: monitoring-down
monitoring-down: ## Remove the Prometheus and Grafana containers (their data stays in ./.data)
	$(COMPOSE) --profile monitoring rm --stop --force prometheus grafana

.PHONY: monitoring-logs
monitoring-logs: ## Follow Prometheus and Grafana logs
	$(COMPOSE) --profile monitoring logs -f prometheus grafana

##@ Backend in Docker (instead of npm run dev; both use port 5000; `make up` = app-up-split)

.PHONY: app-up
app-up: ## Build the backend image and start it with all services; Kong (:8000) then proxies to it
	$(COMPOSE) --profile app up -d --build
	$(COMPOSE) --profile workers rm --stop --force worker
	$(COMPOSE) restart kong

.PHONY: app-up-split
app-up-split: ## Like app-up, but the queue workers run in a worker container of their own
	$(NPM) exec -- cross-env API_RUN_WORKERS=false $(COMPOSE) --profile app --profile workers up -d --build
	$(COMPOSE) restart kong

.PHONY: app-build
app-build: ## Build the backend image only
	$(COMPOSE) --profile app build api

.PHONY: app-restart
app-restart: ## Recreate the backend container without rebuilding (rereads api/.env; in split mode, rerun app-up-split instead)
	$(COMPOSE) --profile app up -d --force-recreate --no-deps api

.PHONY: app-logs
app-logs: ## Follow the backend's logs (api, and worker after app-up-split)
	$(COMPOSE) --profile app --profile workers logs -f api worker

.PHONY: app-down
app-down: ## Remove the backend containers; Kong goes back to the API on the host (npm run dev)
	$(COMPOSE) --profile app --profile workers rm --stop --force api worker
	$(COMPOSE) restart kong

##@ Web app end-to-end tests (Playwright in a real browser, ui/e2e: the UI on :3010, through Kong)

.PHONY: ui-e2e
ui-e2e: up ui-e2e-run ## Rebuild and start everything in Docker (make up), then run the web app's e2e suite

.PHONY: ui-e2e-run
ui-e2e-run: ## Run the web app's e2e suite against what runs (E2E_UI_URL, default :3010) [FILE=e2e/tests/x.spec.ts T="name"]
	$(UI_NPM) run e2e -- $(FILE) $(if $(T),-g "$(T)",)

.PHONY: ui-e2e-install
ui-e2e-install: ## Download the Chromium build Playwright drives (once, and after a Playwright upgrade)
	$(UI_NPM) run e2e:install

.PHONY: ui-e2e-report
ui-e2e-report: ## Open the HTML report of the last e2e run (traces and screenshots of failures)
	$(UI_NPM) run e2e:report

##@ Web app in Docker (instead of make ui-dev; both use port 3010)

.PHONY: ui-up
ui-up: ## Build the web app image and start it on :3010 (nginx; gateway URL from ui/.env at build time)
	$(COMPOSE) --profile ui up -d --build --wait ui

.PHONY: ui-down
ui-down: ## Remove the web app container
	$(COMPOSE) --profile ui rm --stop --force ui

.PHONY: ui-logs
ui-logs: ## Follow the web app container's logs (nginx)
	$(COMPOSE) --profile ui logs -f ui

##@ Cleanup

.PHONY: clean
clean: ## Remove build output and coverage (api/build, api/coverage, ui/dist, ui/coverage)
	@node -e "for (const dir of ['$(API_DIR)/build', '$(API_DIR)/coverage', '$(UI_DIR)/dist', '$(UI_DIR)/coverage']) require('fs').rmSync(dir, { recursive: true, force: true })"

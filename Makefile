# RefChatBackend developer commands. Run `make` or `make help` to list them.
# The backend (npm project) lives in api/, a future UI app in ui/; the Docker services stay at the root.

# Works from bash/sh on Linux and macOS, and from PowerShell, cmd or Git Bash on Windows
# (make then runs recipes with sh.exe if it is on PATH, otherwise cmd.exe). So recipes are
# plain commands only: no shell syntax such as [ ], if/then, && chains or rm. Logic goes in
# make functions or in `node`, which every developer of this project has.
.DEFAULT_GOAL := help

# The backend's settings: api/.env (also read by compose for ${...} values such as GATEWAY_API_URL)
API_DIR := api
API_ENV := $(API_DIR)/.env
COMPOSE ?= docker compose $(if $(wildcard $(API_ENV)),--env-file $(API_ENV),)
# npm scripts run in api/ (npm --prefix runs them there)
NPM     ?= npm --prefix $(API_DIR)
# Every compose profile, so that down/ps/logs cover the optional services too
ALL_PROFILES := --profile tools --profile app --profile workers --profile monitoring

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
env: ## Create api/.env from api/.env.development.example (keeps an existing api/.env)
	@node -e "const fs = require('fs'); if (fs.existsSync('$(API_ENV)')) { console.log('$(API_ENV) already exists, leaving it as is'); } else { fs.copyFileSync('$(API_DIR)/.env.development.example', '$(API_ENV)'); console.log('Created $(API_ENV)'); }"

.PHONY: setup
setup: install env up-deps openinary-key ## Install deps, create api/.env, start MongoDB/Redis/Mailpit/Openinary/Kong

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
check: lint format-check typecheck test ## Lint, format check, type check and tests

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
up: up-deps openinary-key app-up-split ## Start everything in Docker: the services, Kong (:8000), and the backend as api + worker containers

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
gateway-reload: ## Restart Kong so it reads gateway/kong.yml again
	$(COMPOSE) restart kong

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
monitoring-up: ## Start Prometheus (:9090) and Grafana (:3001, admin / YH2xFchzgufv) with the RefChat dashboard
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

##@ Cleanup

.PHONY: clean
clean: ## Remove build output and coverage (api/build, api/coverage)
	@node -e "for (const dir of ['build', 'coverage']) require('fs').rmSync('$(API_DIR)/' + dir, { recursive: true, force: true })"

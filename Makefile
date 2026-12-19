# RefChatBackend developer commands. Run `make` or `make help` to list them.

SHELL := /bin/bash
.DEFAULT_GOAL := help

COMPOSE ?= docker compose
NPM     ?= npm

# Single-test helpers: make test-file FILE=src/features/auth/controllers/test/signin.test.ts T="should throw"
FILE ?=
T    ?=

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "Usage: make <target>\n\n"} /^[a-zA-Z0-9_-]+:.*##/ {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2} /^##@/ {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)}' $(MAKEFILE_LIST)

##@ Setup

.PHONY: install
install: ## Install npm dependencies
	$(NPM) install

.PHONY: env
env: ## Create .env from .env.development.example (keeps an existing .env)
	@if [ -f .env ]; then echo ".env already exists, leaving it as is"; else cp .env.development.example .env && echo "Created .env"; fi

.PHONY: setup
setup: install env up ## Install deps, create .env and start MongoDB/Redis/Mailpit

##@ Run

.PHONY: dev
dev: ## Start the dev server with nodemon (port 5000)
	$(NPM) run dev

.PHONY: build
build: ## Compile TypeScript to ./build
	$(NPM) run build

.PHONY: start
start: build ## Build, then run production via pm2 (5 instances)
	$(NPM) start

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
test-file: ## Run one test file: make test-file FILE=path [T="test name"]
	@if [ -z "$(FILE)" ]; then echo "Usage: make test-file FILE=path/to/file.test.ts [T=\"test name\"]"; exit 1; fi
	npx jest $(FILE) $(if $(T),-t "$(T)",)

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
check: lint format-check test ## Lint, format check and tests

##@ Docker (MongoDB, Redis, Mailpit)

.PHONY: up
up: ## Start MongoDB, Redis and Mailpit
	$(COMPOSE) up -d

.PHONY: up-tools
up-tools: ## Start services plus Mongo Express (:8081) and Redis Commander (:8082)
	$(COMPOSE) --profile tools up -d

.PHONY: down
down: ## Stop all services
	$(COMPOSE) --profile tools down

.PHONY: ps
ps: ## Show service status
	$(COMPOSE) --profile tools ps

.PHONY: logs
logs: ## Follow service logs
	$(COMPOSE) --profile tools logs -f

.PHONY: docker-clean
docker-clean: ## Stop services and DELETE their data volumes
	$(COMPOSE) --profile tools down -v

##@ Cleanup

.PHONY: clean
clean: ## Remove build output and coverage
	rm -rf build coverage

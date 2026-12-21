# RefChatBackend image: the compiled API, Socket.IO server and queue workers (node build/src/app.js).
# Built (context: api/) and run by the `api` service in the root docker-compose.yml: `make app-up`.

# --- Build: compile TypeScript (TypeScript 7 tsc + tsc-alias) and copy the email templates to ./build.
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: the build needs no install script, and the image's npm (11) ignores the
# `allowScripts` list in package.json. canvas, which needs one, is used only by the seeder.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY tools ./tools
COPY src ./src
RUN npm run build

# --- Runtime: production dependencies and the build output only.
FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/build ./build
USER node
EXPOSE 3013
# One process: Docker restarts it (the API exits on purpose when Redis loses the cache, so that its
# restart rebuilds it). Logs are bunyan JSON on stdout.
CMD ["node", "build/src/app.js"]

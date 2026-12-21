# RefChat web app image: the Vite build served by nginx on port 80.
# Built (context: ui/) and run by the `ui` service in the root docker-compose.yml: `make ui-up` (or `make up`).

# --- Build: type-check and bundle to ./dist. Vite reads VITE_* settings from the environment at build
# time, so the gateway URL is fixed in the image: rebuild it to change it.
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
ARG VITE_GATEWAY_URL=http://localhost:8000
ENV VITE_GATEWAY_URL=${VITE_GATEWAY_URL}
RUN npm run build

# --- Runtime: static files only.
FROM nginx:1.30-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=5s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

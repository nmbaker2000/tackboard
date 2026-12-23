# syntax=docker/dockerfile:1

# Build the web app (needs the dev dependencies).
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: better-sqlite3 ships its compiled library, but npm would still try to compile it, and this image has no compiler.
RUN npm ci --ignore-scripts
COPY tsconfig.json vite.config.ts ./
COPY shared ./shared
COPY custom ./custom
COPY web ./web
RUN npx vite build

# The server: runtime dependencies, the TypeScript sources (run with tsx) and the built web app.
FROM node:26-bookworm-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    DISABLE_AUTOUPDATER=1
# Claude Code, for recipe search and import. Each household signs in with its own account (docs/docker.md).
RUN npm install -g @anthropic-ai/claude-code@2 && npm cache clean --force
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY tsconfig.json ./
COPY shared ./shared
COPY custom ./custom
COPY server ./server
COPY --from=build /app/dist/web ./dist/web

# Which version this is, for /api/health: docker compose passes it on from the environment.
ARG APP_COMMIT=
ENV APP_COMMIT=$APP_COMMIT

# The database, its backups and an optional .env live here. Mount a volume on it.
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--import", "tsx", "server/index.ts"]

# syntax=docker/dockerfile:1

# Bun has no separate LTS channel; pin the stable version declared in
# package.json ("packageManager": "bun@1.5.0"). Alpine keeps the image small.
FROM oven/bun:1.5.0-alpine AS deps
WORKDIR /app

# Install only production dependencies from the lockfile.
# Bun runs the TypeScript source directly, so TypeScript/types are not needed.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.5.0-alpine AS runtime

ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app

# Application code is owned by root and only read at runtime.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src

# boards.db is created relative to the process working directory, so run from
# /data to keep the SQLite database on a mountable, writable volume.
RUN mkdir -p /data && chown bun:bun /data
WORKDIR /data

VOLUME ["/data"]
USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" > /dev/null || exit 1

CMD ["bun", "/app/src/index.ts"]

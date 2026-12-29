# syntax=docker/dockerfile:1
FROM oven/bun:1.5-alpine AS builder
WORKDIR /app/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY docs/api-contract.json /app/docs/api-contract.json
COPY web/ ./
RUN bun run build

FROM alpine:3.21
WORKDIR /app-dist
COPY --from=builder /app/web/dist /app-dist
CMD ["sh", "-c", "mkdir -p /srv/web && cp -rf /app-dist/. /srv/web/"]

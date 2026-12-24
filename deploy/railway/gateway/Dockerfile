# Build context: repo root (same as the backend service).
FROM node:22-alpine
WORKDIR /gw
# Every package is pinned by the lockfile; nothing is resolved at build time.
COPY deploy/hosted/gateway/package.json deploy/hosted/gateway/package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /gw/data
COPY deploy/hosted/gateway/config.template.json deploy/hosted/gateway/entrypoint.mjs deploy/hosted/gateway/auto-login.js ./
EXPOSE 3030
CMD ["node", "entrypoint.mjs"]

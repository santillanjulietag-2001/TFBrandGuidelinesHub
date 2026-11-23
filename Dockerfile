FROM node:22-bookworm-slim

RUN npm install -g pnpm@9.15.9

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN NODE_ENV=development pnpm install --frozen-lockfile

COPY . .

RUN pnpm --filter @tfhub/web build && pnpm --filter @tfhub/api build

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV WEB_ROOT=/app/apps/web/dist
ENV DATABASE_PATH=/data/hub.sqlite
ENV STORAGE_PATH=/data/storage
ENV SEED_FROM=/app/data

CMD ["node", "apps/api/dist/server.js"]

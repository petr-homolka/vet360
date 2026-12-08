# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared-domain/package.json ./packages/shared-domain/
COPY packages/module-sdk/package.json ./packages/module-sdk/
COPY packages/offline-sync/package.json ./packages/offline-sync/
COPY packages/ui/package.json ./packages/ui/
COPY packages/module-m01/package.json ./packages/module-m01/
COPY packages/module-m02/package.json ./packages/module-m02/
COPY packages/module-m03/package.json ./packages/module-m03/
COPY packages/module-m04/package.json ./packages/module-m04/
COPY packages/module-m11/package.json ./packages/module-m11/
COPY apps/api/package.json ./apps/api/
COPY apps/desktop/package.json ./apps/desktop/
COPY apps/mobile/package.json ./apps/mobile/
COPY apps/tablet/package.json ./apps/tablet/
COPY apps/portal/package.json ./apps/portal/

RUN npm ci

COPY packages ./packages
COPY apps ./apps

RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    VET360_DB_PATH=/data/vet360.sqlite

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared-domain/package.json ./packages/shared-domain/
COPY packages/module-sdk/package.json ./packages/module-sdk/
COPY packages/offline-sync/package.json ./packages/offline-sync/
COPY packages/ui/package.json ./packages/ui/
COPY packages/module-m01/package.json ./packages/module-m01/
COPY packages/module-m02/package.json ./packages/module-m02/
COPY packages/module-m03/package.json ./packages/module-m03/
COPY packages/module-m04/package.json ./packages/module-m04/
COPY packages/module-m11/package.json ./packages/module-m11/
COPY apps/api/package.json ./apps/api/
COPY apps/desktop/package.json ./apps/desktop/
COPY apps/mobile/package.json ./apps/mobile/
COPY apps/tablet/package.json ./apps/tablet/
COPY apps/portal/package.json ./apps/portal/

RUN npm ci --omit=dev && mkdir -p /data

COPY packages ./packages
COPY apps/api ./apps/api
COPY data ./data

COPY --from=builder /app/apps/desktop/dist ./apps/desktop/dist
COPY --from=builder /app/apps/mobile/dist ./apps/mobile/dist
COPY --from=builder /app/apps/tablet/dist ./apps/tablet/dist
COPY --from=builder /app/apps/portal/dist ./apps/portal/dist

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "--workspace=@vet360/api", "run", "start"]

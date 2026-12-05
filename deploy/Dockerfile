# Multi-stage Dockerfile for Youxian Penghu (Commercial Server & Web Client)
FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/server/package.json ./packages/server/package.json
COPY packages/client/package.json ./packages/client/package.json

RUN npm install

COPY packages/shared ./packages/shared
COPY packages/server ./packages/server
COPY packages/client ./packages/client

RUN npm run build --workspace=@youxian/shared \
 && npm run build --workspace=@youxian/server \
 && npm run build --workspace=@youxian/client

# Production API & WebSocket Server
FROM node:24-alpine AS server
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3100
ENV DB_PATH=/app/data/youxian-penghu.sqlite

RUN addgroup -S youxian && adduser -S youxian -G youxian \
 && mkdir -p /app/data && chown -R youxian:youxian /app/data

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/package.json ./packages/server/package.json
COPY --from=builder /app/packages/server/dist ./packages/server/dist

USER youxian
EXPOSE 3100

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3100/health || exit 1

CMD ["node", "packages/server/dist/index.js"]

# Production Web Client + Reverse Proxy
FROM nginx:1.27-alpine AS client
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/packages/client/dist /usr/share/nginx/html
EXPOSE 80
